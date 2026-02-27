import { z } from "zod";
import * as BinService from "./bin.service.js";

// ── Reusable query schemas ─────────────────────────────────

const listQuerySchema = z.object({
  wardId: z.string().uuid().optional(),
  status: z
    .enum(["EMPTY", "HALF_FULL", "FULL", "OVERFLOWING", "DAMAGED"])
    .optional(),
  isActive: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("20"),
});

const historyQuerySchema = z.object({
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

const wardBinsQuerySchema = z.object({
  status: z
    .enum(["EMPTY", "HALF_FULL", "FULL", "OVERFLOWING", "DAMAGED"])
    .optional(),
  isActive: z
    .string()
    .transform((v) => v === "true")
    .optional(),
});

// ── Sensor key middleware ──────────────────────────────────
const verifySensorKey = (req, res, next) => {
  const key = req.headers["x-sensor-key"];
  if (!key || key !== process.env.SENSOR_SECRET) {
    return res.status(401).json({
      success: false,
      message: "Invalid sensor API key",
    });
  }
  next();
};

// ── CREATE BIN ────────────────────────────────────────────

export const createBin = async (req, res, next) => {
  try {
    const bin = await BinService.createBin(req.body);
    res
      .status(201)
      .json({
        success: true,
        message: "Bin created successfully",
        data: { bin },
      });
  } catch (err) {
    next(err);
  }
};

// ── GET ALL BINS ──────────────────────────────────────────

export const getAllBins = async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await BinService.getAllBins(query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET BIN BY ID ─────────────────────────────────────────

export const getBinById = async (req, res, next) => {
  try {
    const bin = await BinService.getBinById(req.params.id);
    res.status(200).json({ success: true, data: { bin } });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE BIN ────────────────────────────────────────────

export const updateBin = async (req, res, next) => {
  try {
    const bin = await BinService.updateBin(req.params.id, req.body);
    res
      .status(200)
      .json({ success: true, message: "Bin updated", data: { bin } });
  } catch (err) {
    next(err);
  }
};

// ── DEACTIVATE BIN ────────────────────────────────────────

export const deactivateBin = async (req, res, next) => {
  try {
    await BinService.deactivateBin(req.params.id);
    res.status(200).json({ success: true, message: "Bin deactivated" });
  } catch (err) {
    next(err);
  }
};

// ── GET NEARBY BINS ───────────────────────────────────────

export const getNearbyBins = async (req, res, next) => {
  try {
    const bins = await BinService.getNearbyBins(req.query);
    res.status(200).json({
      success: true,
      data: {
        bins,
        count: bins.length,
        center: {
          latitude: req.query.latitude,
          longitude: req.query.longitude,
        },
        radius: req.query.radius,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ── IOT SENSOR: FILL LEVEL UPDATE ────────────────────────

export const sensorFillUpdate = [
  verifySensorKey,
  async (req, res, next) => {
    try {
      const result = await BinService.sensorFillUpdate(req.body);
      res.status(200).json({
        success: true,
        message: result.isAlert
          ? `⚠️ Alert — bin is ${result.status}`
          : "Fill level updated",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  },
];

// ── STEP 1: VERIFY QR CODE ────────────────────────────────

export const verifyQrCode = async (req, res, next) => {
  try {
    // req.body already validated by validateQrScan middleware
    const result = await BinService.verifyQrCode(req.body);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    // Return GPS mismatch with extra info for the app
    if (err.code === "GPS_MISMATCH") {
      return res.status(400).json({
        success: false,
        message: err.message,
        data: { distanceMeters: err.distanceMeters, code: "GPS_MISMATCH" },
      });
    }
    next(err);
  }
};

// ── STEP 2: SCAN + COLLECT ────────────────────────────────
// multipart/form-data: photo (file) + latitude + longitude + gpsAccuracy

export const scanAndCollect = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message:
          "Photo is required. Please take a photo of the bin after emptying.",
      });
    }

    const latitude = parseFloat(req.body.latitude);
    const longitude = parseFloat(req.body.longitude);
    const gpsAccuracy = req.body.gpsAccuracy
      ? parseFloat(req.body.gpsAccuracy)
      : null;

    if (isNaN(latitude) || isNaN(longitude)) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude are required",
      });
    }

    // Get driver profile from the logged in user
    const driver = await import("../../config/db.js").then((m) =>
      m.default.driver.findUnique({ where: { userId: req.user.id } }),
    );

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver profile not found",
      });
    }

    const result = await BinService.scanAndCollect({
      binId: req.params.id,
      driverId: driver.id,
      truckId: driver.truckId,
      latitude,
      longitude,
      gpsAccuracy,
      photoBuffer: req.file.buffer,
    });

    // Emit socket event to monitor dashboard
    req.app
      .get("io")
      .to("monitors")
      .emit("bin:collected", result.collectionLog);

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    if (err.code === "GPS_MISMATCH") {
      return res.status(400).json({
        success: false,
        message: err.message,
        data: { distanceMeters: err.distanceMeters, code: "GPS_MISMATCH" },
      });
    }
    next(err);
  }
};

// ── GET BIN HISTORY ───────────────────────────────────────

export const getBinHistory = async (req, res, next) => {
  try {
    const query = historyQuerySchema.parse(req.query);
    const data = await BinService.getBinHistory(req.params.id, query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET BIN QR CODE ───────────────────────────────────────

export const getBinQrCode = async (req, res, next) => {
  try {
    const data = await BinService.getBinQrCode(req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET BINS BY WARD ──────────────────────────────────────

export const getBinsByWard = async (req, res, next) => {
  try {
    const query = wardBinsQuerySchema.parse(req.query);
    const data = await BinService.getBinsByWard(req.params.wardId, query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
