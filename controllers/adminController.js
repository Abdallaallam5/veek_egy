const Admin = require("../models/Admin");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const Coupon = require("../models/Coupon");
const connectDB = require("../config/db");
const bcrypt = require("bcryptjs"); // pure JS, same hash format as bcrypt — no native build on Vercel

// ================= UPLOADS =================
// With Cloudinary configured, multer gives each file a hosted URL in file.path.
// Locally (no Cloudinary) files go to public/images/uploads and are served from there.
const UPLOAD_ERROR = "Image upload isn't set up: add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in Vercel → Settings → Environment Variables.";

function uploadedPaths(files) {
  return (files || [])
    .map((f) => {
      if (!f.path) return null;
      if (/^https?:\/\//.test(f.path)) return f.path;           // Cloudinary URL
      const rel = f.path.replace(/\\/g, "/").split("/public/").pop();
      return rel.startsWith("/") ? rel : "/" + rel.replace(/^public\//, "");
    })
    .filter(Boolean);
}

// ================= AUTH =================

// Sign-up is only open for the very first admin. Once one exists it is closed —
// more admins are added from the command line (scripts/create-admin.js).
async function signupOpen() {
  await connectDB();
  return (await Admin.countDocuments()) === 0;
}

exports.signuppage = async (req, res) => {
  if (!(await signupOpen())) return res.status(404).render("404");
  res.render("admin/signup");
};

exports.signup = async (req, res) => {
  if (!(await signupOpen())) return res.status(403).json({ success: false, message: "Sign-up is closed" });

  const { email, password } = req.body;

  if (!email || !password) {
    return res.json({ success: false, message: "Email and password are required" });
  }
  if (String(password).length < 8) {
    return res.json({ success: false, message: "Password must be at least 8 characters" });
  }

  const existingAdmin = await Admin.findOne({ email });

  if (existingAdmin) {
    return res.json({ success: false, message: "Admin already exists" });
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const created = await Admin.create({ email, password: hashedPassword });

  req.session.admin = String(created._id);
  req.session.adminEmail = created.email;
  res.json({ success: true });
};

exports.loginPage = async (req, res) => {
  if (req.session && req.session.admin) return res.redirect("/admin/dashboard");
  let firstSetup = false;
  try { firstSetup = await signupOpen(); } catch (e) { /* DB down: just show login */ }
  res.render("admin/login", { firstSetup });
};

exports.login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.json({ success: false, message: "Email and password are required" });
  }

  await connectDB();
  const admin = await Admin.findOne({ email: String(email).trim().toLowerCase() }) || await Admin.findOne({ email });

  // same message either way, so the form doesn't reveal which emails are admins
  if (!admin || !(await bcrypt.compare(password, admin.password))) {
    return res.json({ success: false, message: "Wrong email or password" });
  }

  req.session.admin = String(admin._id);
  req.session.adminEmail = admin.email;
  res.json({ success: true });
};

exports.logout = (req, res) => {
  req.session = null;
  res.redirect("/admin/login");
};

// ================= DASHBOARD =================

const DAY = 24 * 60 * 60 * 1000;
const orderValue = (o) => Number(o.finalPrice) || Number(o.totalPrice) || 0;

exports.dashboard = async (req, res) => {
  try {
    await connectDB();

    const [orders, products, categoriesCount, coupons] = await Promise.all([
      Order.find().sort({ createdAt: -1 }).populate("products.product", "name images").lean(),
      Product.find({}, "name images stock price salePrice").lean(),
      Category.countDocuments(),
      Coupon.find({}, "isActive usedCount expiresAt").lean()
    ]);

    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const counted = orders.filter((o) => o.status !== "cancelled");

    // headline numbers
    const revenue = counted.reduce((s, o) => s + orderValue(o), 0);
    const monthOrders = counted.filter((o) => new Date(o.createdAt) >= startMonth);
    const monthRevenue = monthOrders.reduce((s, o) => s + orderValue(o), 0);
    const todayOrders = orders.filter((o) => new Date(o.createdAt) >= startToday).length;
    const itemsSold = counted.reduce((s, o) => s + (o.products || []).reduce((a, p) => a + (Number(p.quantity) || 0), 0), 0);

    // status breakdown
    const statusOrder = ["pending", "completed", "cancelled"];
    const byStatus = statusOrder.map((key) => ({ key, count: orders.filter((o) => (o.status || "pending") === key).length }));
    const otherCount = orders.length - byStatus.reduce((s, x) => s + x.count, 0);
    if (otherCount > 0) byStatus.push({ key: "other", count: otherCount });

    // last 30 days, one bar per day
    const days = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(startToday.getTime() - i * DAY);
      days.push({ date: d, revenue: 0, orders: 0 });
    }
    counted.forEach((o) => {
      const t = new Date(o.createdAt).getTime();
      const idx = 29 - Math.floor((startToday.getTime() + DAY - 1 - t) / DAY);
      if (idx >= 0 && idx < 30) { days[idx].revenue += orderValue(o); days[idx].orders += 1; }
    });
    const last30Revenue = days.reduce((s, d) => s + d.revenue, 0);
    const prev30Revenue = counted
      .filter((o) => { const t = new Date(o.createdAt).getTime(); return t < days[0].date.getTime() && t >= days[0].date.getTime() - 30 * DAY; })
      .reduce((s, o) => s + orderValue(o), 0);

    // best sellers by quantity
    const sold = new Map();
    counted.forEach((o) => (o.products || []).forEach((p) => {
      if (!p.product) return;
      const id = String(p.product._id);
      const row = sold.get(id) || { name: p.product.name, image: (p.product.images || [])[0], qty: 0, revenue: 0 };
      row.qty += Number(p.quantity) || 0;
      row.revenue += (Number(p.price) || 0) * (Number(p.quantity) || 0);
      sold.set(id, row);
    }));
    const topProducts = [...sold.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);

    // stock
    const lowStock = products
      .filter((p) => Number(p.stock) <= 5)
      .sort((a, b) => Number(a.stock) - Number(b.stock))
      .slice(0, 6);
    const outOfStock = products.filter((p) => Number(p.stock) <= 0).length;

    const activeCoupons = coupons.filter((c) => c.isActive !== false && (!c.expiresAt || new Date(c.expiresAt) > now)).length;

    res.render("admin/dashboard", {
      page: "dashboard",
      adminEmail: req.session.adminEmail || "",
      stats: {
        revenue, monthRevenue, monthOrders: monthOrders.length, todayOrders,
        orders: orders.length, avgOrder: counted.length ? revenue / counted.length : 0,
        itemsSold, products: products.length, outOfStock, categories: categoriesCount,
        activeCoupons, last30Revenue, prev30Revenue
      },
      byStatus,
      days: days.map((d) => ({ label: d.date.toISOString().slice(0, 10), revenue: Math.round(d.revenue), orders: d.orders })),
      recentOrders: orders.slice(0, 7).map((o) => ({
        id: String(o._id),
        customer: o.customerName || o.customerEmail || "—",
        governorate: o.governorate || "",
        items: (o.products || []).reduce((a, p) => a + (Number(p.quantity) || 0), 0),
        total: orderValue(o),
        status: o.status || "pending",
        createdAt: o.createdAt
      })),
      topProducts,
      lowStock
    });
  } catch (err) {
    console.error(err);
    res.status(500).send("Server Error");
  }
};

// ================= PRODUCTS =================

exports.productsPage = (req, res) => {
  res.render("admin/products");
};

exports.getProducts = async (req, res) => {
  const products = await Product.find()
    .sort({ createdAt: -1 })
    .populate("categories", "name");

  res.json(products);
};

exports.add_productsPage = async (req, res) => {
  try {
    const categories = await Category.find().sort({ createdAt: -1 });
    res.render("admin/add-product", { categories });
  } catch (err) {
    console.error(err);
    res.render("admin/add-product", { categories: [] });
  }
};

// ================= ADD PRODUCT (CLOUDINARY FIXED) =================

exports.addProduct = async (req, res) => {
  try {
    let {
      name,
      description,
      price,
      salePrice,
      sizes,
      colors,
      stock,
      sku,
      weight,
      country,
    } = req.body;

    price = Number(price);

    const images = uploadedPaths(req.files);
    if (req.files && req.files.length && !images.length) {
      return res.json({ success: false, error: UPLOAD_ERROR });
    }
    const mainImage = images[0] || null;

    sizes = sizes ? sizes.split(",") : [];
    colors = colors ? colors.split(",") : [];

    let categories = req.body.category || [];
    if (!Array.isArray(categories)) categories = [categories];

    await Product.create({
      name,
      description,
      price,
      salePrice: salePrice || null,
      categories,
      sizes,
      colors,
      stock,
      sku,
      weight,
      country,
      images,
      mainImage,
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.json({ success: false });
  }
};

// ================= DELETE PRODUCT =================

exports.deleteProduct = async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ success: true });
};

// ================= SINGLE PRODUCT =================

exports.getSingleProduct = async (req, res) => {
  const product = await Product.findById(req.params.id);
  res.render("admin/view_product", { product });
};

// ================= EDIT PRODUCT =================

exports.getEditProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    const categories = await Category.find().sort({ createdAt: -1 });

    if (!product) return res.redirect("/admin/products");

    res.render("admin/edit-product", { product, categories });
  } catch (err) {
    console.error(err);
    res.redirect("/admin/products");
  }
};

exports.postEditProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.json({ success: false });

    product.name = req.body.name;
    product.description = req.body.description;
    product.price = Number(req.body.price) || 0;
    product.salePrice = req.body.salePrice || null;
    product.stock = req.body.stock || 0;

    let categories = req.body["category[]"] || req.body.category || [];
    if (typeof categories === "string") categories = [categories];
    product.categories = categories;

    product.sizes = req.body.sizes ? req.body.sizes.split(",") : [];
    product.colors = req.body.colors ? req.body.colors.split(",") : [];

    if (req.files && req.files.length > 0) {
      const images = uploadedPaths(req.files);
      if (!images.length) return res.json({ success: false, error: UPLOAD_ERROR });
      product.images = images;
      product.mainImage = images[0];
    } else {
      // photos ticked "Remove" on the edit page
      const remove = [].concat(req.body.removeImages || []);
      const keep = product.images.filter((src) => !remove.includes(src));
      if (remove.length && !keep.length) return res.json({ success: false, error: "Keep at least one photo." });
      // the order they were put in on the edit page (photos it doesn't name stay last)
      const order = [].concat(req.body.imageOrder || []);
      const place = (src) => (order.includes(src) ? order.indexOf(src) : order.length);
      keep.sort((a, b) => place(a) - place(b));
      if (keep.length) {
        product.images = keep;
        // the photo picked as "Main" is the one shown on the cards; it doesn't move
        const main = [req.body.mainPhoto, product.mainImage].find((src) => keep.includes(src));
        product.mainImage = main || keep[0];
      }
    }

    await product.save();
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.json({ success: false });
  }
};

// ================= CATEGORIES =================

exports.getCategories = async (req, res) => {
  const categories = await Category.find().sort({ createdAt: -1 });
  res.render("admin/categories", { categories });
};

exports.postAddCategory = async (req, res) => {
  try {
    const { name, description } = req.body;

    let image = null;
    if (req.file) {
      image = uploadedPaths([req.file])[0];
      if (!image) return res.json({ success: false, error: UPLOAD_ERROR });
    }

    const category = new Category({
      name,
      description,
      image,
    });

    await category.save();
    res.json({ success: true, category });
  } catch (err) {
    console.error(err);
    res.json({ success: false });
  }
};

exports.postEditCategory = async (req, res) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) return res.json({ success: false });

    category.name = req.body.name;
    category.description = req.body.description;

    if (req.file) {
      const image = uploadedPaths([req.file])[0];
      if (!image) return res.json({ success: false, error: UPLOAD_ERROR });
      category.image = image;
    }

    await category.save();
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.json({ success: false });
  }
};

// ================= DELETE CATEGORY (FIXED) =================

exports.deleteCategory = async (req, res) => {
  try {
    const id = req.params.id;

    const category = await Category.findById(id);
    if (!category) return res.status(404).send("Category not found");

    // Keep the products — just take this category off them.
    await Product.updateMany({ categories: category._id }, { $pull: { categories: category._id } });

    await Category.findByIdAndDelete(id);

    res.json({ success: true });
  } catch (err) {
    console.log(err);
    res.status(500).send("Server Error");
  }
};
