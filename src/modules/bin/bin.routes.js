import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import upload from "../../middleware/upload.js";
import {
  validateCreateBin,
  validateUpdateBin,
  validateSensorUpdate,
  validateNearbyQuery,
  validateQrScan,
} from "./bin.validator.js";
import {
  createBin,
  getAllBins,
  getBinById,
  updateBin,
  deactivateBin,
  getNearbyBins,
  sensorFillUpdate,
  getBinHistory,
  getBinQrCode,
  getBinsByWard,
  scanAndCollect,
  verifyQrCode,
} from "./bin.controller.js";

const router = Router();

// ── Any authenticated user ─────────────────────────────────
router.get("/nearby", auth, validateNearbyQuery, getNearbyBins);
router.get("/", auth, getAllBins);
router.get("/:id", auth, getBinById);
router.get("/:id/history", auth, getBinHistory);
router.get("/:id/qrcode", auth, getBinQrCode);
router.get("/ward/:wardId", auth, getBinsByWard);

// ── IoT Sensor route ───────────────────────────────────────
// Not JWT protected — hardware sensors use a secret API key
// Header: x-sensor-key: <SENSOR_SECRET from .env>
router.post("/sensor/update", validateSensorUpdate, sensorFillUpdate);

// ── Driver: QR Scan + Collection flow ─────────────────────
// Step 1 — Driver scans QR, app verifies it's a valid bin
router.post(
  "/qr/verify",
  auth,
  roleCheck("DRIVER"),
  validateQrScan,
  verifyQrCode,
);

// Step 2 — Driver submits photo + GPS → marks bin collected
router.post(
  "/:id/collect",
  auth,
  roleCheck("DRIVER"),
  upload.single("photo"),
  scanAndCollect,
);

// ── Monitor only ───────────────────────────────────────────
router.post("/", auth, roleCheck("MONITOR"), validateCreateBin, createBin);
router.patch("/:id", auth, roleCheck("MONITOR"), validateUpdateBin, updateBin);
router.delete("/:id", auth, roleCheck("MONITOR"), deactivateBin);

export default router;
