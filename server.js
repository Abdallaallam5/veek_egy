const express = require("express");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const cookieSession = require("cookie-session");
const path = require("path");

require("dotenv").config();

const app = express();
app.use(express.static("public"));

// Session lives in a signed cookie, not in server memory: on Vercel every request
// can hit a different instance, so a memory session would drop the cart / admin login.
const isProd = !!process.env.VERCEL || process.env.NODE_ENV === "production";
app.set("trust proxy", 1);
app.use(cookieSession({
  name: "veek_session",
  keys: [process.env.SESSION_SECRET || process.env.JWT_SECRET || "veek_dev_secret"],
  maxAge: 1000 * 60 * 60 * 24 * 7,
  httpOnly: true,
  sameSite: "lax",
  secure: isProd
}));

// View Engine (مهم لـ Render)
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Middleware
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

// Cart middleware
const cartCountMiddleware = require('./middleware/cartCount');
app.use(cartCountMiddleware);

// MongoDB


mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected successfully"))
  .catch(err => console.log("MongoDB connection error:", err));

// Routes
app.use(require("./middleware/hasSale"));
app.use("/user", require("./routes/userRoutes"));
app.use("/admin", require("./routes/adminRoutes"));
app.use("/", require("./middleware/newArrivals"), require("./routes/productRoutes"));
app.use("/checkout", require("./routes/checkoutRoutes"));
app.use("/cart", require("./routes/cartRoutes"));

const cartRoutes = require("./routes/cartRoutes");
app.use("/", cartRoutes);

// uploads
app.use("/uploads", express.static(path.join(__dirname, "public/uploads")));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// 404
app.use((req, res) => {
  res.status(404).render("404");
});

// Server
const PORT = process.env.PORT || 10000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
module.exports = app;
