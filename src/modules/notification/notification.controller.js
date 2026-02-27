import { z } from "zod";
import * as NotificationService from "./notification.service.js";

// ── Query schema ───────────────────────────────────────────
const listQuerySchema = z.object({
  status: z.enum(["UNREAD", "READ", "DISMISSED"]).optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("20"),
});

// ── Manual send schema ─────────────────────────────────────
const manualSendSchema = z
  .object({
    type: z.enum(
      [
        "COMPLAINT_SUBMITTED",
        "COMPLAINT_AI_APPROVED",
        "COMPLAINT_AI_REJECTED",
        "COMPLAINT_ASSIGNED",
        "COMPLAINT_IN_PROGRESS",
        "COMPLAINT_RESOLVED",
        "POINTS_EARNED",
        "POINTS_REDEEMED",
        "LEVEL_UP",
        "TRUCK_NEARBY",
        "ROUTE_ASSIGNED",
        "COMPLAINT_TASK_ASSIGNED",
        "SHIFT_REMINDER",
        "ROUTE_UPDATED",
        "COMPLAINT_NEW_ASSIGNED",
        "SCORE_UPDATED",
        "PAYMENT_PROCESSED",
        "LOW_SCORE_WARNING",
        "TRUCK_DEVIATION",
        "BIN_OVERFLOWING",
        "COMPLAINT_ESCALATED",
        "DRIVER_INACTIVE",
        "DAILY_REPORT_READY",
      ],
      { required_error: "Notification type is required" },
    ),

    // Target — one of these must be provided
    userIds: z.array(z.string().uuid()).min(1).optional(),
    role: z.enum(["CITIZEN", "DRIVER", "MONITOR", "CONTRACTOR"]).optional(),
    wardId: z.string().uuid().optional(),

    // Dynamic data passed into notification templates
    data: z.record(z.any()).default({}),
  })
  .refine((d) => d.userIds || d.role || d.wardId, {
    message: "At least one of userIds, role, or wardId is required",
    path: ["target"],
  });

// ── GET MY NOTIFICATIONS ──────────────────────────────────

export const getMyNotifications = async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await NotificationService.getMyNotifications(
      req.user.id,
      query,
    );

    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET UNREAD COUNT ──────────────────────────────────────

export const getUnreadCount = async (req, res, next) => {
  try {
    const data = await NotificationService.getUnreadCount(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── MARK SINGLE AS READ ───────────────────────────────────

export const markAsRead = async (req, res, next) => {
  try {
    const notification = await NotificationService.markAsRead(
      req.params.id,
      req.user.id,
    );
    res.status(200).json({
      success: true,
      message: "Notification marked as read",
      data: { notification },
    });
  } catch (err) {
    next(err);
  }
};

// ── MARK ALL AS READ ──────────────────────────────────────

export const markAllAsRead = async (req, res, next) => {
  try {
    const data = await NotificationService.markAllAsRead(req.user.id);
    res.status(200).json({
      success: true,
      message: `${data.markedRead} notifications marked as read`,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── DELETE SINGLE ─────────────────────────────────────────

export const deleteNotification = async (req, res, next) => {
  try {
    await NotificationService.deleteNotification(req.params.id, req.user.id);
    res.status(200).json({ success: true, message: "Notification deleted" });
  } catch (err) {
    next(err);
  }
};

// ── CLEAR ALL ─────────────────────────────────────────────

export const clearAll = async (req, res, next) => {
  try {
    const data = await NotificationService.clearAll(req.user.id);
    res.status(200).json({
      success: true,
      message: `${data.deleted} notifications cleared`,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── SEND MANUAL NOTIFICATION [MONITOR] ────────────────────

export const sendManualNotification = async (req, res, next) => {
  try {
    const result = manualSendSchema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.errors.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      }));
      return res
        .status(400)
        .json({ success: false, message: "Validation failed", errors });
    }

    const data = await NotificationService.sendManualNotification(result.data);

    res.status(200).json({
      success: true,
      message: `Notification sent to ${data.succeeded}/${data.total} users`,
      data,
    });
  } catch (err) {
    next(err);
  }
};
