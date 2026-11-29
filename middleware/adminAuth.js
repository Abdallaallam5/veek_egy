// middleware/adminAuth.js
// Pages redirect to the login screen; API calls (fetch / non-GET) get a 401 JSON.
module.exports = function (req, res, next) {
  if (req.session && req.session.admin) {
    res.locals.adminEmail = req.session.adminEmail || "";
    return next();
  }

  const wantsJson = req.method !== "GET" || req.xhr || (req.get("accept") || "").includes("application/json");
  if (wantsJson) return res.status(401).json({ success: false, error: "Not signed in" });

  return res.redirect("/admin/login");
};
