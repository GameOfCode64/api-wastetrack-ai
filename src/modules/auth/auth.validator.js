import { z } from "zod";

export const registerSchema = z.object({
  name: z
    .string({ required_error: "Name is required" })
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name too long"),

  email: z
    .string({ required_error: "Email is required" })
    .email("Invalid email address")
    .toLowerCase(),

  phone: z
    .string({ required_error: "Phone is required" })
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),

  password: z
    .string({ required_error: "Password is required" })
    .min(6, "Password must be at least 6 characters")
    .max(100, "Password too long"),

  role: z.enum(["CITIZEN", "DRIVER", "MONITOR", "CONTRACTOR"], {
    required_error: "Role is required",
    invalid_type_error: "Role must be CITIZEN, DRIVER, MONITOR, or CONTRACTOR",
  }),

  // Optional — only needed if role is DRIVER
  licenseNo: z.string().optional(),
});

const loginSchema = z.object({
  email: z
    .string({ required_error: "Email is required" })
    .email("Invalid email address")
    .toLowerCase(),

  password: z.string({ required_error: "Password is required" }),
});

// ── Middleware ─────────────────────────────────────────────

export const validateRegister = (req, res, next) => {
  const result = registerSchema.safeParse(req.body);

  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));

    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  req.body = result.data; // sanitized + transformed data
  next();
};

export const validateLogin = (req, res, next) => {
  const result = loginSchema.safeParse(req.body);

  if (!result.success) {
    const errors = result.error.errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));

    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors,
    });
  }

  req.body = result.data;
  next();
};
