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

const createContractorSchema = z.object({
  companyName: z
    .string({ required_error: "Company name is required" })
    .min(2, "Company name too short")
    .max(150),

  contactPerson: z
    .string({ required_error: "Contact person is required" })
    .min(2)
    .max(100),

  phone: z
    .string({ required_error: "Phone is required" })
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),

  email: z
    .string({ required_error: "Email is required" })
    .email("Invalid email address")
    .toLowerCase(),

  address: z.string({ required_error: "Address is required" }).min(5).max(300),

  registrationNo: z
    .string({ required_error: "Registration number is required" })
    .min(3)
    .max(50),
});

const updateContractorSchema = z
  .object({
    companyName: z.string().min(2).max(150).optional(),
    contactPerson: z.string().min(2).max(100).optional(),
    phone: z
      .string()
      .regex(/^[6-9]\d{9}$/)
      .optional(),
    email: z.string().email().toLowerCase().optional(),
    address: z.string().min(5).max(300).optional(),
    registrationNo: z.string().min(3).max(50).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

// Link an existing user account to a contractor as staff
const addContractorUserSchema = z.object({
  userId: z
    .string({ required_error: "User ID is required" })
    .uuid("Invalid user ID"),
});

export const validateCreateContractor = validate(createContractorSchema);
export const validateUpdateContractor = validate(updateContractorSchema);
export const validateAddContractorUser = validate(addContractorUserSchema);
