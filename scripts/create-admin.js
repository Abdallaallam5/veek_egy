// Add (or reset the password of) an admin account.
// Public sign-up is closed once an admin exists, so this is how new admins are added.
//
//   node --env-file=.env scripts/create-admin.js you@example.com "a-long-password"
//
// It connects to the database in MONGO_URI / MONGODB_URI. taken from .env when it is there. Anything missing is asked
// for, so plain `node scripts/create-admin.js` works too: the connection string and
// password are hidden while typing and nothing is saved on this computer.
//
//   node scripts/create-admin.js --list     shows the admin accounts (emails only)
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Admin = require("../models/Admin");

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) console.log();
      resolve(answer.trim());
    });
    if (hidden) rl._writeToOutput = () => {};
  });
}

// The paste is invisible, so forgive the usual slips: quotes, spaces or line breaks,
// the variable name in front, pasting twice, or stray text after retryWrites=true.
function cleanUri(text) {
  const uri = text.replace(/[\s"'<>]+/g, "").replace(/^MONGO(DB)?_URI=/, "");
  const second = uri.search(/(?!^)mongodb(\+srv)?:\/\//);
  return (second > 0 ? uri.slice(0, second) : uri)
    .replace(/retryWrites=(?!(true|false)(&|$))[^&]*/i, (m) => "retryWrites=" + (/=false/i.test(m) ? "false" : "true"));
}

(async () => {
  const list = process.argv.includes("--list");
  let [email, password] = process.argv.slice(2);
  const envFile = path.join(__dirname, "..", ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  let uri = cleanUri(process.env.MONGO_URI || process.env.MONGODB_URI || "");
  if (uri) console.log("Using the connection string from .env");
  if (!uri) uri = cleanUri(await ask("Paste MONGO_URI from Vercel (hidden), then Enter: ", true));
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    console.log("That is not a MongoDB connection string (it starts with mongodb:// or mongodb+srv://).");
    process.exit(1);
  }
  if (list) {
    await mongoose.connect(uri);
    const admins = await Admin.find({}, "email").sort({ _id: 1 }).lean();
    console.log(`Admin accounts: ${admins.length}`);
    admins.forEach((a, i) => console.log(`${i + 1}. ${a.email}   (added ${a._id.getTimestamp().toISOString().slice(0, 10)})`));
    await mongoose.disconnect();
    process.exit(0);
  }
  if (!email) email = await ask("Admin email: ");
  if (!email.includes("@")) {
    console.log("Please enter a valid email.");
    process.exit(1);
  }
  if (!password) {
    password = await ask("New password, 8+ characters (hidden): ", true);
    if (password !== (await ask("Same password again (hidden): ", true))) {
      console.log("The two passwords do not match.");
      process.exit(1);
    }
  }
  if (password.length < 8) {
    console.log("Password must be at least 8 characters.");
    process.exit(1);
  }

  await mongoose.connect(uri);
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
  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
