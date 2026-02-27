import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import {
  getMyNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearAll,
  getUnreadCount,
  sendManualNotification,
} from "./notification.controller.js";

const router = Router();

// ── Current user notifications ─────────────────────────────
router.get("/", auth, getMyNotifications);
router.get("/unread-count", auth, getUnreadCount);
router.patch("/read-all", auth, markAllAsRead);
router.delete("/clear-all", auth, clearAll);
router.patch("/:id/read", auth, markAsRead);
router.delete("/:id", auth, deleteNotification);

// ── Monitor only — send manual push notification ───────────
router.post("/send", auth, roleCheck("MONITOR"), sendManualNotification);

export default router;
