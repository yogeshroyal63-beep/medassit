const crypto = require("crypto");
const Appointment = require("../appointments/appointment.model");
const Doctor = require("../doctors/doctor.model");

/**
 * Get (or create once) the video room for an appointment.
 * Patient and doctor both call this and always receive the SAME roomId.
 */
async function createRoom(user, appointmentId) {
  if (!appointmentId) {
    const err = new Error("appointmentId required");
    err.status = 400;
    throw err;
  }

  let query;
  if (user.role === "doctor") {
    const doc = await Doctor.findOne({ userId: user.id }).select("_id").lean();
    query = { _id: appointmentId, doctorId: doc?._id };
  } else {
    query = { _id: appointmentId, patientId: user.id };
  }

  const appt = await Appointment.findOne(query).select("roomId").lean();
  if (!appt) {
    const err = new Error("Appointment not found or you are not a participant");
    err.status = 404;
    throw err;
  }
  if (appt.roomId) return { roomId: appt.roomId };

  // Atomic: only set roomId if nobody else set it in the meantime
  const updated = await Appointment.findOneAndUpdate(
    { _id: appointmentId, roomId: null },
    { roomId: crypto.randomUUID() },
    { new: true }
  ).select("roomId").lean();

  if (updated) return { roomId: updated.roomId };

  // Lost the race: the other user created it first, so read theirs
  const existing = await Appointment.findById(appointmentId).select("roomId").lean();
  return { roomId: existing.roomId };
}

function joinRoom(roomId) {
  if (!roomId) {
    const err = new Error("roomId required");
    err.status = 400;
    throw err;
  }
  return { roomId };
}

module.exports = { createRoom, joinRoom };
