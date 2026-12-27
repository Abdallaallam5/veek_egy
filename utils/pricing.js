const mongoose = require("mongoose");
const Product = require("../models/Product");
const Coupon = require("../models/Coupon");
const Shipping = require("../models/Shipping");

const DAY = 24 * 60 * 60 * 1000;
const FREE_SHIPPING_FROM = 1499;

// Regular price → price with the coupon. Shown ready-filled in the admin for a new
// "Offer prices" coupon; each coupon keeps its own copy, editable there.
const DEFAULT_OFFER_PRICES = [
  { price: 725, offer: 574 },
  { price: 750, offer: 649 },
  { price: 775, offer: 624 },
  { price: 825, offer: 674 },
  { price: 850, offer: 699 },
  { price: 925, offer: 724 },
  { price: 1025, offer: 774 },
  { price: 1125, offer: 824 }
];

// "1025 = 774", one per line. Throws on a line that can't be a discount.
function parseOfferPrices(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)$/);
    if (!m || Number(m[2]) <= 0 || Number(m[2]) >= Number(m[1])) {
      throw new Error(`Check this line: "${line}". Write it as: 1025 = 774 (the offer must be lower).`);
    }
    return { price: Number(m[1]), offer: Number(m[2]) };
  });
}

// An active coupon that hasn't expired (it works through its last day) or run out.
async function findCoupon(code) {
  if (!code) return null;
  const coupon = await Coupon.findOne({ code: String(code).trim().toUpperCase(), isActive: true });
  if (!coupon) return null;
  if (coupon.expiresAt && Date.now() >= coupon.expiresAt.getTime() + DAY) return null;
  if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) return null;
  return coupon;
}

function discountFor(coupon, lines, subtotal) {
  let discount;
  if (coupon.discountType === "offer") {
    discount = lines.reduce((sum, { product, unit, quantity }) => {
      const row = coupon.offerPrices.find((r) => r.price === product.price);
      return sum + (row ? Math.max(0, unit - row.offer) * quantity : 0);
    }, 0);
  } else if (coupon.discountType === "percentage") {
    discount = subtotal * (coupon.discountValue / 100);
  } else {
    discount = coupon.discountValue;
  }
  return Math.round(Math.min(discount, subtotal) * 100) / 100;
}

// The bill, from the prices in the database. items: [{ product: id, quantity }]
async function priceOrder({ items, governorate, code }) {
  const valid = items.filter((i) => mongoose.Types.ObjectId.isValid(i.product) && Number.isInteger(i.quantity) && i.quantity > 0);
  const products = await Product.find({ _id: { $in: valid.map((i) => i.product) } }).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const lines = valid.filter((i) => byId.has(String(i.product))).map((i) => {
    const product = byId.get(String(i.product));
    return { product, quantity: i.quantity, unit: product.salePrice || product.price };
  });
  const subtotal = lines.reduce((sum, l) => sum + l.unit * l.quantity, 0);

  let shipping = 0;
  if (subtotal < FREE_SHIPPING_FROM) {
    const ship = await Shipping.findOne({ governorate });
    shipping = ship ? ship.price : 50;
  }

  const coupon = await findCoupon(code);
  const discount = coupon ? discountFor(coupon, lines, subtotal) : 0;
  return { lines, subtotal, shipping, coupon, discount, total: subtotal + shipping - discount };
}

module.exports = { DEFAULT_OFFER_PRICES, parseOfferPrices, priceOrder };
