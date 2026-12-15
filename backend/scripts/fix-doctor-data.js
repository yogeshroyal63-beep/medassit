/**
 * One-time DB fix. Run against production with:
 *   MONGO_URI="<atlas uri>" node scripts/fix-doctor-data.js
 *
 * 1. Drops the old non-sparse unique index on doctors.licenseNumber
 *    (it makes the 2nd pending-doctor signup fail with E11000).
 * 2. Creates the new partial unique index.
 * 3. Backfills a pending Doctor document for doctor users that have none.
 */
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../src/modules/auth/auth.model");
const Doctor = require("../src/modules/doctors/doctor.model");

(async () => {
  await mongoose.connect(process.env.MONGO_URI);

  try {
    await Doctor.collection.dropIndex("licenseNumber_1");
    console.log("Dropped old licenseNumber_1 index");
  } catch (e) {
    console.log("licenseNumber_1 not dropped:", e.message);
  }

  // Empty-string licenses would collide under the unique index; unset them.
  await Doctor.collection.updateMany({ licenseNumber: { $in: ["", null] } }, { $unset: { licenseNumber: "" } });

  await Doctor.syncIndexes();
  console.log("Indexes synced");

  const doctors = await User.find({ role: "doctor" }).select("_id");
  let created = 0;
  for (const u of doctors) {
    const exists = await Doctor.exists({ userId: u._id });
    if (!exists) {
      await Doctor.create({ userId: u._id, isApproved: false, isRejected: false });
      created++;
    }
  }
  console.log(`Backfilled ${created} missing Doctor profile(s)`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
