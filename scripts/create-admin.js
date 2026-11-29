// Add (or reset the password of) an admin account.
// Public sign-up is closed once an admin exists, so this is how new admins are added.
//
//   node --env-file=.env scripts/create-admin.js you@example.com "a-long-password"
//
// It connects to the database in MONGO_URI / MONGODB_URI.
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Admin = require("../models/Admin");

(async () => {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.log('Usage: node --env-file=.env scripts/create-admin.js <email> "<password>"');
    process.exit(1);
  }
  if (password.length < 8) {
    console.log("Password must be at least 8 characters.");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const clean = email.trim().toLowerCase();
  const hash = await bcrypt.hash(password, 10);
  const existing = await Admin.findOne({ email: clean });

  if (existing) {
    existing.password = hash;
    await existing.save();
    console.log("Password updated for", clean);
  } else {
    await Admin.create({ email: clean, password: hash });
    console.log("Admin created:", clean);
  }
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
