const mongoose = require("mongoose");

const doctorSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    licenseNumber: { type: String },
    specialization: { type: String, default: "" },
    experience: { type: Number, default: 0 },
    hospital: { type: String, default: "" },
    bio: { type: String, default: "" },
    isApproved: { type: Boolean, default: false },
    isRejected: { type: Boolean, default: false },
    rejectionReason: { type: String, default: "" },
    licenseFileUrl: { type: String, default: "" },
    idFileUrl: { type: String, default: "" },
    availableDays: [{ type: String }],
    availableHours: { start: { type: String, default: "" }, end: { type: String, default: "" } },
    rating: { type: Number, default: 0 },
    totalReviews: { type: Number, default: 0 },
    consultationFee: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Unique only when a license number has actually been submitted, so many
// pending doctors (no license yet) can coexist.
doctorSchema.index(
  { licenseNumber: 1 },
  { unique: true, partialFilterExpression: { licenseNumber: { $type: "string" } } }
);

module.exports = mongoose.model("Doctor", doctorSchema);
