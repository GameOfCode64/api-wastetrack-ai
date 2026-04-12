import { z } from "zod";

// ── Reusable validate helper ───────────────────────────────

const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    const result = schema.safeParse(source === "query" ? req.query : req.body);

    if (!result.success) {
      const errors =
        result.error?.issues?.map((e) => ({
          // ← issues not errors
          field: e.path.join("."),
          message: e.message,
        })) ?? [];

      return res
        .status(400)
        .json({ success: false, message: "Validation failed", errors });
    }

    if (source === "query") req.query = result.data;
    else req.body = result.data;

    next();
  };

// ── Schemas ────────────────────────────────────────────────

export const createBinSchema = z.object({
  wardId: z
    .string({ required_error: "Ward ID is required" })
    .uuid("Invalid ward ID"),

  latitude: z
    .number({ required_error: "Latitude is required" })
    .min(-90, "Latitude must be >= -90")
    .max(90, "Latitude must be <= 90"),

  longitude: z
    .number({ required_error: "Longitude is required" })
    .min(-180, "Longitude must be >= -180")
    .max(180, "Longitude must be <= 180"),

  address: z
    .string({ required_error: "Address is required" })
    .min(5, "Address too short")
    .max(300, "Address too long"),

  capacity: z
    .number()
    .int("Capacity must be a whole number")
    .min(10, "Minimum capacity is 10 litres")
    .max(10000, "Maximum capacity is 10,000 litres")
    .default(100),
});

export const updateBinSchema = z
  .object({
    address: z.string().min(5).max(300).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    capacity: z.number().int().min(10).max(10000).optional(),
    wardId: z.string().uuid().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

// Sent by ultrasonic sensor hardware every N minutes
export const sensorUpdateSchema = z.object({
  qrCode: z
    .string({ required_error: "QR code is required" })
    .startsWith("WASTETRACK:BIN:", "Invalid QR code format"),

  fillLevel: z
    .number({ required_error: "Fill level is required" })
    .int("Fill level must be a whole number")
    .min(0, "Fill level cannot be negative")
    .max(100, "Fill level cannot exceed 100"),

  // Optional — if sensor has GPS module
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),

  batteryLevel: z.number().int().min(0).max(100).optional(),

  sensorId: z.string().optional(),
});

// Sent by driver app when QR code is first scanned
export const qrScanSchema = z.object({
  qrCode: z
    .string({ required_error: "QR code is required" })
    .startsWith("WASTETRACK:BIN:", "Invalid QR code format"),

  latitude: z
    .number({ required_error: "Your GPS latitude is required" })
    .min(-90)
    .max(90),

  longitude: z
    .number({ required_error: "Your GPS longitude is required" })
    .min(-180)
    .max(180),
});

export const nearbyQuerySchema = z.object({
  latitude: z
    .string({ required_error: "Latitude is required" })
    .transform(Number)
    .refine((v) => !isNaN(v) && v >= -90 && v <= 90, "Invalid latitude"),

  longitude: z
    .string({ required_error: "Longitude is required" })
    .transform(Number)
    .refine((v) => !isNaN(v) && v >= -180 && v <= 180, "Invalid longitude"),

  radius: z
    .string()
    .default("2")
    .transform(Number)
    .refine((v) => !isNaN(v) && v > 0 && v <= 20, "Radius must be 0–20 km"),

  status: z
    .enum(["EMPTY", "HALF_FULL", "FULL", "OVERFLOWING", "DAMAGED"])
    .optional(),
});

// ── Middleware exports ─────────────────────────────────────

export const validateCreateBin = validate(createBinSchema);
export const validateUpdateBin = validate(updateBinSchema);
export const validateSensorUpdate = validate(sensorUpdateSchema);
export const validateQrScan = validate(qrScanSchema);
export const validateNearbyQuery = validate(nearbyQuerySchema, "query");
