const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Where admin uploads go:
//  - Cloudinary, when its three env vars are set (required on Vercel: the server's
//    disk there is read-only and wiped between requests)
//  - otherwise on Vercel: kept in memory only, and the controller answers with a
//    clear "set up Cloudinary" message instead of crashing
//  - otherwise (local dev): public/images/uploads
const hasCloudinary =
  process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET;

let storage;

if (hasCloudinary) {
  const cloudinary = require("../config/cloudinary");
  const { CloudinaryStorage } = require("multer-storage-cloudinary");
  storage = new CloudinaryStorage({
    cloudinary,
    params: {
      folder: "veek",
      allowed_formats: ["jpg", "jpeg", "png", "webp", "avif"],
      transformation: [{ width: 1600, height: 1600, crop: "limit", quality: "auto", fetch_format: "auto" }]
    }
  });
} else if (process.env.VERCEL) {
  storage = multer.memoryStorage();
} else {
  storage = multer.diskStorage({
    destination: function (req, file, cb) {
      const dir = path.join(__dirname, "..", "public", "images", "uploads");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: function (req, file, cb) {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + ext);
    }
  });
}

module.exports = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype))
});
