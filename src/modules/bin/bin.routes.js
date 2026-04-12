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
  simpleSensorUpdate,
  updateBin,
  deactivateBin,
  getNearbyBins,
  sensorFillUpdate,
  getBinHistory,
  getBinQrCode,
  getBinsByWard,
  getAllBinsPublic,
} from "./bin.controller.js";

const router = Router();

// ── IoT Sensor routes (no auth) ───────────────────────────
router.post(
  "/sensor/simple",
  (req, res, next) => {
    console.log("🔍 HIT /sensor/simple");
    next();
  },
  simpleSensorUpdate,
);
router.get("/all", getAllBinsPublic);
router.post("/sensor/update", validateSensorUpdate, sensorFillUpdate);

// ── Driver: QR Scan + Collection flow ─────────────────────
router.post("/qr/verify", auth, roleCheck("DRIVER"), validateQrScan);
// router.post(
//   "/:id/collect",
//   auth,
//   roleCheck("DRIVER"),
//   upload.single("photo"),
//   scanAndCollect,
// );

// ── Monitor only ───────────────────────────────────────────
router.post("/", auth, roleCheck("MONITOR"), validateCreateBin, createBin);
router.patch("/:id", auth, validateUpdateBin, updateBin);
router.delete("/:id", auth, roleCheck("MONITOR"), deactivateBin);

// ── Public / any authenticated user ───────────────────────
router.get("/nearby", auth, validateNearbyQuery, getNearbyBins);
router.get("/ward/:wardId", auth, getBinsByWard);
router.get("/", auth, getAllBins);
router.get("/:id/history", auth, getBinHistory);
router.get("/:id/qrcode", auth, getBinQrCode);
router.get("/:id", auth, getBinById);

export default router;
