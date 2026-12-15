const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");

const User = require("./auth.model");
const Doctor = require("../doctors/doctor.model");
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require("../../utils/jwt");
const blacklist = require("../../utils/tokenBlacklist");
const { adminEmail, adminPassword } = require("../../config/env");

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function createHttpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Build the public user object returned in every auth response. */
function publicUser(user) {
  return {
    id: user._id ? user._id.toString() : user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isApproved: user.isApproved,
  };
}

/** Issue a matched access + refresh token pair. */
function issueTokens(payload) {
  const jti = uuidv4();
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken({ ...payload, jti });
  return { accessToken, refreshToken };
}

/** ADMIN_PASSWORD may be a bcrypt hash (documented) or, for legacy setups, plain text. */
async function adminPasswordMatches(password) {
  if (adminPassword.startsWith("$2")) {
    return bcrypt.compare(password, adminPassword);
  }
  return password === adminPassword;
}

async function register({ name, email, password, role, phone }) {
  const normalizedEmail = normalizeEmail(email);
  if (!name || !normalizedEmail || !password) {
    throw createHttpError("Name, email, and password are required", 400);
  }

  const normalizedRole = role || "patient";
  const exists = await User.findOne({ email: normalizedEmail });
  if (exists) {
    throw createHttpError("Email already in use", 409);
  }

  const isDoctor = normalizedRole === "doctor";
  const user = await User.create({
    name: typeof name === "string" ? name.trim() : name,
    email: normalizedEmail,
    password,
    role: normalizedRole,
    phone: phone || "",
    isApproved: isDoctor ? false : true,
  });

  if (isDoctor) {
    try {
      await Doctor.create({
        userId: user._id,
        isApproved: false,
        isRejected: false,
      });
    } catch (err) {
      await User.findByIdAndDelete(user._id).catch(() => {});
      throw err;
    }
  }

  const payload = { id: user._id.toString(), role: user.role, email: user.email };
  const { accessToken, refreshToken } = issueTokens(payload);

  return { accessToken, refreshToken, token: accessToken, user: publicUser(user) };
}

async function login({ email, password }) {
  const lower = normalizeEmail(email);
  if (!lower || typeof password !== "string" || !password) {
    throw createHttpError("Email and password are required", 400);
  }

  // Admin fast-path (guarded against missing env config)
  if (
    typeof adminEmail === "string" &&
    adminEmail.trim() !== "" &&
    typeof adminPassword === "string" &&
    adminPassword !== "" &&
    lower === adminEmail.trim().toLowerCase() &&
    (await adminPasswordMatches(password))
  ) {
    const cleanAdminEmail = adminEmail.trim();
    const payload = { id: "admin", role: "admin", email: cleanAdminEmail };
    const { accessToken, refreshToken } = issueTokens(payload);
    return {
      accessToken,
      refreshToken,
      token: accessToken,
      user: {
        id: "admin",
        name: "Admin",
        email: cleanAdminEmail,
        role: "admin",
        isApproved: true,
      },
    };
  }

  const user = await User.findOne({ email: lower }).select("+password");
  if (!user || !user.password) {
    throw createHttpError("Invalid email or password", 401);
  }

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) {
    throw createHttpError("Invalid email or password", 401);
  }

  // Block unapproved doctors from logging in
  if (user.role === "doctor" && !user.isApproved) {
    throw createHttpError(
      "Your account is pending admin approval. You will be notified once approved.",
      403
    );
  }

  const payload = { id: user._id.toString(), role: user.role, email: user.email };
  const { accessToken, refreshToken } = issueTokens(payload);

  return { accessToken, refreshToken, token: accessToken, user: publicUser(user) };
}

async function refresh(refreshToken) {
  if (!refreshToken) {
    throw createHttpError("Refresh token required", 400);
  }
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw createHttpError("Invalid or expired refresh token", 401);
  }

  if (await blacklist.has(payload.jti)) {
    throw createHttpError("Refresh token has been revoked", 401);
  }

  // Blacklist the old refresh token (rotation - one-time use)
  await blacklist.add(payload.jti);

  const { jti: _jti, iat: _iat, exp: _exp, ...clean } = payload;
  const { accessToken, refreshToken: newRefreshToken } = issueTokens(clean);
  return { accessToken, refreshToken: newRefreshToken, token: accessToken };
}

async function logout(refreshToken) {
  if (!refreshToken) return;
  try {
    const payload = verifyRefreshToken(refreshToken);
    if (payload.jti) await blacklist.add(payload.jti);
  } catch {
    // Token already expired - nothing to do
  }
}

async function me(userId) {
  if (userId === "admin") {
    return { id: "admin", name: "Admin", email: adminEmail, role: "admin", isApproved: true };
  }
  const user = await User.findById(userId);
  if (!user) {
    throw createHttpError("User not found", 404);
  }
  return publicUser(user);
}

module.exports = { register, login, refresh, logout, me };
