require("../config/env");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
// const http = require("http");
// const { Server } = require("socket.io");

const { connectDB } = require("../config/db");
const productRoutes = require("../routes/productRoutes");
const customerRoutes = require("../routes/customerRoutes");
const adminRoutes = require("../routes/adminRoutes");
const orderRoutes = require("../routes/orderRoutes");
const customerOrderRoutes = require("../routes/customerOrderRoutes");
const categoryRoutes = require("../routes/categoryRoutes");
const brandRoutes = require("../routes/brandRoutes");
const couponRoutes = require("../routes/couponRoutes");
const attributeRoutes = require("../routes/attributeRoutes");
const settingRoutes = require("../routes/settingRoutes");
const currencyRoutes = require("../routes/currencyRoutes");
const languageRoutes = require("../routes/languageRoutes");
const notificationRoutes = require("../routes/notificationRoutes");
const shiprocketRoutes = require("../routes/shiprocketRoutes");
const taxRoutes = require("../routes/taxRoutes");
const reviewRoutes = require("../routes/reviewRoutes");
const faqRoutes = require("../routes/faqRoutes");
const testimonialRoutes = require("../routes/testimonialRoutes");
const locationRoutes = require("../routes/locationRoutes");
const refundRoutes = require("../routes/refundRoutes");
const pushNotificationRoutes = require("../routes/pushNotificationRoutes");
const customerNotificationRoutes = require("../routes/customerNotificationRoutes");
const webhookRoutes = require("../routes/webhookRoutes");
const reelRoutes = require("../routes/reelRoutes");
const mediaRoutes = require("../routes/mediaRoutes");
const { startMediaWorker } = require("../lib/media/worker");
const responseCache = require("../lib/responseCache");
const mongoose = require("mongoose");

const { isAuth, isAdmin } = require("../config/auth");
// const {
//   getGlobalSetting,
//   getStoreCustomizationSetting,
// } = require("../lib/notification/setting");

connectDB().catch((err) => {
  console.error("⚠️  MongoDB connection failed — server will still start but DB operations will fail.", err.message);
});
const app = express();


// We are using this for the express-rate-limit middleware
// See: https://github.com/nfriedly/express-rate-limit
// app.enable('trust proxy');
app.set("trust proxy", 1);

// CORS configuration - allow frontend domain, admin domain + localhost for dev
const allowedOrigins = [
  process.env.FRONTEND_URL,
  process.env.ADMIN_URL,
  process.env.STORE_URL,
  process.env.NEXT_PUBLIC_STORE_DOMAIN,
  "https://manchandafabric.in",
  "https://www.manchandafabric.in",
  "https://admin.manchandafabric.in",
  "https://api.manchandafabric.in",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:4100",
  "http://127.0.0.1:4100",
  "http://localhost:5055",
  "http://127.0.0.1:5055",
  "exp://192.168.1.6:8081",
  "exp://192.168.1.6:8082",
].filter(Boolean);

const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (allowedOrigins.includes("*")) return true;
  if (allowedOrigins.some((o) => origin === o || origin.startsWith(o))) return true;
  try {
    const { hostname } = new URL(origin);
    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "manchandafabric.in" ||
      hostname.endsWith(".manchandafabric.in")
    ) {
      return true;
    }
  } catch (e) {
    // Ignore invalid URL parse
  }
  return false;
};

const corsOptions = {
  origin: function (origin, callback) {
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
};

app.options("*", cors(corsOptions)); // include before other routes
app.use(cors(corsOptions));

app.use(express.json({ limit: "200mb" }));
app.use(express.urlencoded({ limit: "200mb", extended: true }));
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginEmbedderPolicy: false,
}));
app.use(responseCache.middleware);

//root route
app.get("/", (req, res) => {
  res.send("App works properly!");
});

// Short redirect for QR codes (keeps QR content small)
// Example: https://manchandafabric.in/o/69819e2bff190a2118afe968  ->  https://manchandafabric.in/order/69819e2bff190a2118afe968

app.get("/o/:id", (req, res) => {
  const frontendBaseUrl = (process.env.NEXT_PUBLIC_STORE_DOMAIN || process.env.FRONTEND_URL || process.env.STORE_URL || "https://manchandafabric.in").split(',')[0].trim().replace(/\/+$/, "");
  return res.redirect(302, `${frontendBaseUrl}/order/${req.params.id}`);
});

//this for route will need for store front, also for admin dashboard
app.use("/api/products", productRoutes);
app.use("/api/category", categoryRoutes);
app.use("/api/coupon", couponRoutes);
app.use("/api/tax", taxRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/order", customerOrderRoutes);
app.use("/api/attributes", attributeRoutes);
app.use("/api/setting", settingRoutes);
app.use("/api/currency", currencyRoutes);
app.use("/api/language", languageRoutes);
app.use("/api/notification", notificationRoutes);
app.use("/api/shiprocket", shiprocketRoutes);
app.use("/api/brand", brandRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/faqs", faqRoutes);
app.use("/api/testimonials", testimonialRoutes);
app.use("/api/location", locationRoutes);
app.use("/api/refund", refundRoutes);
app.use("/api/push-notification", pushNotificationRoutes);
app.use("/api/customer-notifications", customerNotificationRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/api/reels", reelRoutes);
app.use("/api/media", mediaRoutes);
//if you not use admin dashboard then these two route will not needed.
app.use("/api/admin", adminRoutes);
app.use("/api/orders", orderRoutes);

// Use express's default error handling middleware
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(400).json({ message: err.message });
});

// Serve static files from the "public" directory
app.use("/static", (req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(path.join(__dirname, "../public")));

// Serve uploaded files (static uploads)
app.use("/uploads", (req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(path.join(__dirname, "../uploads")));

// 404 Handler for undefined routes
app.use((req, res) => {
  console.log(`404 - Route Not Found: ${req.method} ${req.originalUrl}`);
  res.status(404).json({
    message: `Route ${req.originalUrl} not found`,
  });
});

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`server running on port ${PORT}`);
  startMediaWorker();
  responseCache.setPort(PORT);
  const warmStorefront = () =>
    responseCache.warm([
      "/api/setting/store/customization/all",
      "/api/setting/global/all",
      "/api/setting/store-setting/all",
      "/api/category/show",
      "/api/products/store",
      "/api/products/store?slim=1",
      "/api/products/show",
    ]);
  if (mongoose.connection.readyState === 1) warmStorefront();
  else mongoose.connection.once("open", warmStorefront);
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\nPort ${PORT} is already in use. Stop the other backend process first:\n` +
        `  netstat -ano | findstr :${PORT}\n` +
        `  taskkill /PID <pid> /F\n` +
        `Then run: npm run dev\n`
    );
    process.exit(1);
  }
  console.error("Server error:", err);
  process.exit(1);
});

