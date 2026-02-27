import { z } from "zod";

// ── Schemas ────────────────────────────────────────────────

const updateProfileSchema = z
  .object({
    name: z
      .string()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name too long")
      .optional(),

    phone: z
      .string()
      .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number")
      .optional(),

    // Driver-specific
    licenseNo: z.string().min(1, "License number cannot be empty").optional(),

    // Monitor-specific
    wardId: z.string().uuid("Invalid ward ID").optional(),
  })
  .strict(); // No extra fields allowed

const changePasswordSchema = z
  .object({
    currentPassword: z.string({
      required_error: "Current password is required",
    }),

    newPassword: z
      .string({ required_error: "New password is required" })
      .min(6, "Password must be at least 6 characters")
      .max(100, "Password too long"),

    confirmPassword: z.string({
      required_error: "Please confirm your new password",
    }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
  });

const getUsersQuerySchema = z.object({
  role: z.enum(["CITIZEN", "DRIVER", "MONITOR", "CONTRACTOR"]).optional(),
  isActive: z
    .string()
    .transform((val) => val === "true")
    .optional(),
  search: z.string().optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

// ── Middleware ─────────────────────────────────────────────

export const validateUpdateProfile = (req, res, next) => {
  const result = updateProfileSchema.safeParse(req.body);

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

export const validateChangePassword = (req, res, next) => {
  const result = changePasswordSchema.safeParse(req.body);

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

export const validateGetUsersQuery = (req, res, next) => {
  const result = getUsersQuerySchema.safeParse(req.query);

  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));
    return res
      .status(400)
      .json({ success: false, message: "Validation failed", errors });
  }

  req.query = result.data;
  next();
};
