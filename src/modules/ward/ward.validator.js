import { z } from "zod";

// ── Schemas ────────────────────────────────────────────────

// GeoJSON polygon validator
const geoJsonPolygonSchema = z
  .object({
    type: z.literal("Polygon"),
    coordinates: z
      .array(
        z.array(
          z.tuple([z.number(), z.number()]), // [longitude, latitude]
        ),
      )
      .min(1, "Polygon must have at least one ring"),
  })
  .optional();

const createWardSchema = z.object({
  name: z
    .string({ required_error: "Ward name is required" })
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name too long"),

  city: z
    .string({ required_error: "City is required" })
    .min(2, "City must be at least 2 characters")
    .max(100, "City name too long"),

  state: z
    .string({ required_error: "State is required" })
    .min(2, "State must be at least 2 characters")
    .max(100, "State name too long"),

  boundaries: geoJsonPolygonSchema,
});

const updateWardSchema = z
  .object({
    name: z.string().min(2).max(100).optional(),
    city: z.string().min(2).max(100).optional(),
    state: z.string().min(2).max(100).optional(),
    boundaries: geoJsonPolygonSchema,
    isActive: z.boolean().optional(),
  })
  .strict();

const assignContractorSchema = z.object({
  contractorId: z
    .string({ required_error: "Contractor ID is required" })
    .uuid("Invalid contractor ID format"),
});

// ── Middleware ─────────────────────────────────────────────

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

export const validateCreateWard = validate(createWardSchema);
export const validateUpdateWard = validate(updateWardSchema);
export const validateAssignContractor = validate(assignContractorSchema);
