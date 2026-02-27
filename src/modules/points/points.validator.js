import { z } from "zod";

const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    const result = schema.safeParse(source === "query" ? req.query : req.body);
    if (!result.success) {
      const errors = result.error.errors.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      }));
      return res
        .status(400)
        .json({ success: false, message: "Validation failed", errors });
    }
    if (source === "query") req.query = result.data;
    else req.body = result.data;
    next();
  };

// ── Schemas ────────────────────────────────────────────────

export const createRewardSchema = z.object({
  title: z
    .string({ required_error: "Title is required" })
    .min(3, "Title too short")
    .max(100),

  description: z
    .string({ required_error: "Description is required" })
    .min(10, "Description too short")
    .max(500),

  pointsCost: z
    .number({ required_error: "Points cost is required" })
    .int()
    .min(1, "Points cost must be at least 1"),

  category: z.enum(
    ["transport", "shopping", "certificate", "food", "entertainment", "other"],
    { required_error: "Category is required" },
  ),

  imageUrl: z.string().url("Invalid image URL").optional(),

  totalStock: z
    .number()
    .int()
    .min(1, "Stock must be at least 1")
    .nullable()
    .optional(),

  expiresAt: z
    .string()
    .datetime("Invalid expiry date — use ISO 8601")
    .nullable()
    .optional(),
});

export const updateRewardSchema = z
  .object({
    title: z.string().min(3).max(100).optional(),
    description: z.string().min(10).max(500).optional(),
    pointsCost: z.number().int().min(1).optional(),
    category: z
      .enum([
        "transport",
        "shopping",
        "certificate",
        "food",
        "entertainment",
        "other",
      ])
      .optional(),
    imageUrl: z.string().url().optional(),
    totalStock: z.number().int().min(1).nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const leaderboardQuerySchema = z.object({
  wardId: z.string().uuid().optional(),
  limit: z.string().transform(Number).default("10"),
});

export const historyQuerySchema = z.object({
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

export const rewardsQuerySchema = z.object({
  category: z
    .enum([
      "transport",
      "shopping",
      "certificate",
      "food",
      "entertainment",
      "other",
    ])
    .optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

// ── Middleware exports ─────────────────────────────────────
export const validateCreateReward = validate(createRewardSchema);
export const validateUpdateReward = validate(updateRewardSchema);
export const validateLeaderboard = validate(leaderboardQuerySchema, "query");
export const validateHistory = validate(historyQuerySchema, "query");
export const validateRewardsQuery = validate(rewardsQuerySchema, "query");
