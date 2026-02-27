import express from "express";
import { auth } from "../../middleware/auth.js";
import { validateRegister, validateLogin } from "./auth.validator.js";
import {
  register,
  login,
  getMe,
  logout,
  refreshToken,
  updateFcmTokenController,
} from "./auth.controller.js";

const router = express.Router();

// Public routes
router.post("/register", validateRegister, register);
router.post("/login", validateLogin, login);
router.post("/refresh", refreshToken);

// Protected routes
router.get("/me", auth, getMe);
router.post("/logout", auth, logout);
router.patch("/fcm-token", auth, updateFcmTokenController);

export default router;
