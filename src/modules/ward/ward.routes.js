import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import { validateCreateWard, validateUpdateWard } from "./ward.validator.js";
import {
  createWard,
  getAllWards,
  getWardById,
  updateWard,
  deleteWard,
  assignContractor,
  removeContractor,
  getWardContractors,
  getWardStats,
} from "./ward.controller.js";

const router = Router();

// ── Public (authenticated) ─────────────────────────────────
router.get("/", auth, getAllWards);
router.get("/:id", auth, getWardById);
router.get("/:id/stats", auth, getWardStats);
router.get("/:id/contractors", auth, getWardContractors);

// ── Monitor only ───────────────────────────────────────────
router.post("/", auth, roleCheck("MONITOR"), validateCreateWard, createWard);
router.patch(
  "/:id",
  auth,
  roleCheck("MONITOR"),
  validateUpdateWard,
  updateWard,
);
router.delete("/:id", auth, roleCheck("MONITOR"), deleteWard);
router.post("/:id/contractors", auth, roleCheck("MONITOR"), assignContractor);
router.delete(
  "/:id/contractors/:contractorId",
  auth,
  roleCheck("MONITOR"),
  removeContractor,
);

export default router;
