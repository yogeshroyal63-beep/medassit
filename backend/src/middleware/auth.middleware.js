const { verifyToken } = require("../utils/jwt");
const User = require("../modules/auth/auth.model");

// Routes an unapproved doctor may still use: auth endpoints (me/refresh/logout),
// their own profile status, and submitting verification documents.
const UNAPPROVED_DOCTOR_ALLOWED = [/\/auth\//, /\/doctors\/me\/?$/, /\/doctors\/register\/?$/];

module.exports = async function authMiddleware(req, _res, next) {
  const header = req.headers.authorization || "";
  const [, token] = header.split(" ");
  if (!token) {
    const err = new Error("Unauthorized");
    err.status = 401;
    return next(err);
  }
  try {
    const payload = verifyToken(token);
    req.user = payload;

    // Check if the token was issued before the user changed their password.
    // If so, reject the token so all old sessions are invalidated immediately.
    if (payload.id && payload.id !== "admin") {
      const dbUser = await User.findById(payload.id).select("passwordChangedAt role isApproved").lean();

      // Doctors must be approved by an admin before using the app.
      if (dbUser && dbUser.role === "doctor" && dbUser.isApproved === false) {
        const url = (req.originalUrl || "").split("?")[0];
        if (!UNAPPROVED_DOCTOR_ALLOWED.some((re) => re.test(url))) {
          const err = new Error("Your doctor account is pending admin approval");
          err.status = 403;
          return next(err);
        }
      }

      if (
        payload.iat &&
        dbUser &&
        dbUser.passwordChangedAt &&
        payload.iat * 1000 < new Date(dbUser.passwordChangedAt).getTime()
      ) {
        const err = new Error("Token invalidated — please log in again");
        err.status = 401;
        return next(err);
      }
    }

    return next();
  } catch (e) {
    const err = new Error("Unauthorized");
    err.status = 401;
    return next(err);
  }
};
