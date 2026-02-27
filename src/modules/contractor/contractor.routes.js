import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import upload from "../../middleware/upload.js";
import {
  validateCreateContractor,
  validateUpdateContractor,
  validateAddContractorUser,
} from "./contractor.validator.js";
import {
  createContractor,
  getAllContractors,
  getContractorById,
  updateContractor,
  deactivateContractor,
  getContractorComplaints,
  getContractorStats,
  getContractorScore,
  addContractorUser,
  removeContractorUser,
  getContractorUsers,
  getMyContractor,
} from "./contractor.controller.js";

const router = Router();

// ── Contractor user — their own data ──────────────────────
router.get("/me", auth, roleCheck("CONTRACTOR"), getMyContractor);
router.get(
  "/me/complaints",
  auth,
  roleCheck("CONTRACTOR"),
  getContractorComplaints,
);
router.get("/me/stats", auth, roleCheck("CONTRACTOR"), getContractorStats);
router.get("/me/score", auth, roleCheck("CONTRACTOR"), getContractorScore);

// ── Monitor — all contractors ─────────────────────────────
router.get("/", auth, roleCheck("MONITOR"), getAllContractors);
router.get("/:id", auth, roleCheck("MONITOR"), getContractorById);
router.get(
  "/:id/complaints",
  auth,
  roleCheck("MONITOR"),
  getContractorComplaints,
);
router.get("/:id/stats", auth, roleCheck("MONITOR"), getContractorStats);
router.get("/:id/score", auth, roleCheck("MONITOR"), getContractorScore);
router.get("/:id/users", auth, roleCheck("MONITOR"), getContractorUsers);

router.post(
  "/",
  auth,
  roleCheck("MONITOR"),
  validateCreateContractor,
  createContractor,
);
router.patch(
  "/:id",
  auth,
  roleCheck("MONITOR"),
  validateUpdateContractor,
  updateContractor,
);
router.delete("/:id", auth, roleCheck("MONITOR"), deactivateContractor);
router.post(
  "/:id/users",
  auth,
  roleCheck("MONITOR"),
  validateAddContractorUser,
  addContractorUser,
);
router.delete(
  "/:id/users/:userId",
  auth,
  roleCheck("MONITOR"),
  removeContractorUser,
);

export default router;
