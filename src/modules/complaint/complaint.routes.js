import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import upload from "../../middleware/upload.js";
import {
  validateCreateComplaint,
  validateAssignComplaint,
  validateResolveComplaint,
  validateRateComplaint,
} from "./complaint.validator.js";
import {
  submitComplaint,
  getMyComplaints,
  getAllComplaints,
  getComplaintById,
  assignComplaint,
  resolveComplaint,
  closeComplaint,
  rateComplaint,
  getComplaintStats,
} from "./complaint.controller.js";

const router = Router();

// ── Citizen ────────────────────────────────────────────────
router.post(
  "/",
  auth,
  roleCheck("CITIZEN"),
  upload.single("photo"),
  validateCreateComplaint,
  submitComplaint,
);
router.get("/my", auth, roleCheck("CITIZEN"), getMyComplaints);
router.post(
  "/:id/rate",
  auth,
  roleCheck("CITIZEN"),
  validateRateComplaint,
  rateComplaint,
);

// ── All authenticated ──────────────────────────────────────
router.get("/stats", auth, getComplaintStats);
router.get("/:id", auth, getComplaintById);

// ── Monitor ────────────────────────────────────────────────
router.get("/", auth, roleCheck("MONITOR"), getAllComplaints);
router.patch(
  "/:id/assign",
  auth,
  roleCheck("MONITOR"),
  validateAssignComplaint,
  assignComplaint,
);
router.patch("/:id/close", auth, roleCheck("MONITOR"), closeComplaint);

// ── Contractor ─────────────────────────────────────────────
router.patch(
  "/:id/resolve",
  auth,
  roleCheck("CONTRACTOR"),
  upload.fields([
    { name: "beforePhoto", maxCount: 1 },
    { name: "afterPhoto", maxCount: 1 },
  ]),
  validateResolveComplaint,
  resolveComplaint,
);

export default router;
