const Category = require("../models/Category");
const connectDB = require("../config/db");

// Gives every page `isNew(product)`: true while the product is in the New Arrivals
// category, so the NEW mark follows the category ticked in the admin.
let ids = [];
let readAt = 0;

module.exports = async (req, res, next) => {
  try {
    if (Date.now() - readAt > 60 * 1000) {
      await connectDB();
      const found = await Category.find({ name: /new arrival/i }, "_id").lean();
      ids = found.map((c) => String(c._id));
      readAt = Date.now();
    }
  } catch (err) {
    console.error("New arrivals lookup failed:", err.message); // pages still work, without the mark
  }
  res.locals.isNew = (product) => (product.categories || []).some((c) => ids.includes(String(c._id || c)));
  next();
};
