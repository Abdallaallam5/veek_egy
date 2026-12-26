const Product = require("../models/Product");
const connectDB = require("../config/db");

// Tells the header and footer whether anything is reduced right now, so the Sale
// links hide themselves when there is no sale and come back with the next one.
let hasSale = false;
let readAt = 0;

module.exports = async (req, res, next) => {
  try {
    if (Date.now() - readAt > 60 * 1000) {
      await connectDB();
      hasSale = !!(await Product.exists({ salePrice: { $gt: 0 }, $expr: { $lt: ["$salePrice", "$price"] } }));
      readAt = Date.now();
    }
  } catch (err) {
    console.error("Sale lookup failed:", err.message); // pages still work, without the link
  }
  res.locals.hasSale = hasSale;
  next();
};
