const mongoose = require("mongoose");

const couponSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true },
  discountType: { type: String, enum: ["percentage", "fixed", "offer"], required: true },
  discountValue: { type: Number, required: true }, // 0 for "offer"
  // "offer": each piece drops from its regular price to a set price
  offerPrices: [{ _id: false, price: Number, offer: Number }],
  maxUses: { type: Number, default: 1 },
  usedCount: { type: Number, default: 0 },
  expiresAt: Date,
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model("Coupon", couponSchema);