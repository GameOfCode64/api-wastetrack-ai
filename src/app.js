import "dotenv/config";
import cors from "cors";
import helmet from "helmet";
import cron from "node-cron";
import express from "express";
import { Server } from "socket.io";
import { createServer } from "http";
import rateLimit from "express-rate-limit";

import binRoutes from "./modules/bin/bin.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import userRoutes from "./modules/user/user.routes.js";
import wardRoutes from "./modules/ward/ward.routes.js";
import pointsRoutes from "./modules/points/points.routes.js";
import complaintRoutes from "./modules/complaint/complaint.routes.js";
import contractorRoutes from "./modules/contractor/contractor.routes.js";
import notificationRoutes from "./modules/notification/notification.routes.js";

import { calculateMonthlyScore } from "./modules/contractor/Contractor.service.js";

import { errorHandler } from "./middleware/errorHandler.js";
import { initSocket } from "./socket/socket.js";
import prisma from "./config/db.js";

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

// Make io accessible inside route handlers via req.app.get('io')
app.set("io", io);
initSocket(io);

// ── Global Middleware ──────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Rate Limiting ──────────────────────────────────────────
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});
app.use("/api/", limiter);

// ── Routes ─────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/bins", binRoutes);
app.use("/api/wards", wardRoutes);
app.use("/api/users", userRoutes);
app.use("/api/points", pointsRoutes);
app.use("/api/points", pointsRoutes);
app.use("/api/contractors", contractorRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/complaints", complaintRoutes);

// More routes added here as we build each module

// jobs

cron.schedule("0 0 28-31 * *", async () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (tomorrow.getDate() === 1) {
    const result = await checkMonthlyBonus();
    console.log(`Monthly bonus awarded to ${result.bonusAwarded} citizens`);
  }
});

const contractors = await prisma.contractor.findMany({
  where: { isActive: true },
});
for (const c of contractors) {
  await calculateMonthlyScore(c.id, currentMonth, currentYear);
}

// ── Health Check ───────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "OK", message: "🚯 WasteTrack API is running" });
});

// ── 404 Handler ────────────────────────────────────────────
app.use((req, res) => {
  res
    .status(404)
    .json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// ── Global Error Handler ───────────────────────────────────
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
httpServer.listen(PORT, () => {
  console.log(`🚀 WasteTrack API running on ${PORT}`);
});
