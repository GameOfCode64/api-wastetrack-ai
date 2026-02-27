import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import upload from "../../middleware/upload.js";
import {
  getProfile,
  updateProfile,
  uploadAvatar,
  deleteAvatar,
  getUserById,
  getAllUsers,
  deactivateUser,
  activateUser,
  changePassword,
} from "./user.controller.js";

const router = Router();

// ── Current user routes (any authenticated user) ───────────
router.get("/profile", auth, getProfile);
router.patch("/profile", auth, updateProfile);
router.post("/profile/avatar", auth, upload.single("avatar"), uploadAvatar);
router.delete("/profile/avatar", auth, deleteAvatar);
router.patch("/profile/change-password", auth, changePassword);

// ── Admin/Monitor only routes ──────────────────────────────
router.get("/", auth, roleCheck("MONITOR"), getAllUsers);
router.get("/:id", auth, roleCheck("MONITOR"), getUserById);
router.patch("/:id/deactivate", auth, roleCheck("MONITOR"), deactivateUser);
router.patch("/:id/activate", auth, roleCheck("MONITOR"), activateUser);

export default router;
