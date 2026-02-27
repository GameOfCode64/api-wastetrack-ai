import { z } from "zod";

const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));
    return res
      .status(400)
      .json({ success: false, message: "Validation failed", errors });
  }
  req.body = result.data;
  next();
};

// ── Schemas ────────────────────────────────────────────────

// Photo comes via multer — body has text fields only
const createComplaintSchema = z.object({
  issueType: z.enum(
    [
      "OVERFLOWING_BIN",
      "DAMAGED_BIN",
      "GARBAGE_ON_ROAD",
      "MISSING_BIN",
      "OTHER",
    ],
    { required_error: "Issue type is required" },
  ),

  latitude: z
    .string({ required_error: "Latitude is required" })
    .transform(Number)
    .refine((v) => v >= -90 && v <= 90, "Invalid latitude"),

  longitude: z
    .string({ required_error: "Longitude is required" })
    .transform(Number)
    .refine((v) => v >= -180 && v <= 180, "Invalid longitude"),

  address: z
    .string({ required_error: "Address is required" })
    .min(5, "Address too short")
    .max(300),

  description: z.string().max(500, "Description too long").optional(),

  binId: z.string().uuid("Invalid bin ID").optional(),
});

const assignComplaintSchema = z.object({
  contractorId: z
    .string({ required_error: "Contractor ID is required" })
    .uuid("Invalid contractor ID"),

  deadline: z
    .string({ required_error: "Deadline is required" })
    .datetime("Invalid deadline format — use ISO 8601"),

  priority: z.number().int().min(1).max(3).default(1),
});

const resolveComplaintSchema = z.object({
  resolutionNote: z
    .string({ required_error: "Resolution note is required" })
    .min(10, "Please provide more detail about how the issue was resolved")
    .max(500),
});

const rateComplaintSchema = z.object({
  rating: z
    .number({ required_error: "Rating is required" })
    .int()
    .min(1, "Rating must be at least 1")
    .max(5, "Rating cannot exceed 5"),

  ratingNote: z.string().max(300).optional(),
});

// ── Exports ────────────────────────────────────────────────
export const validateCreateComplaint = validate(createComplaintSchema);
export const validateAssignComplaint = validate(assignComplaintSchema);
export const validateResolveComplaint = validate(resolveComplaintSchema);
export const validateRateComplaint = validate(rateComplaintSchema);
