import {
  sendNotification,
  sendNotificationToWardMonitors,
} from "../modules/notification/notification.service.js";

// ── CITIZEN NOTIFICATIONS ─────────────────────────────────

export const notifyComplaintSubmitted = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_SUBMITTED", data });

export const notifyComplaintAiApproved = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_AI_APPROVED", data });

export const notifyComplaintAiRejected = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_AI_REJECTED", data });

export const notifyComplaintAssigned = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_ASSIGNED", data });

export const notifyComplaintInProgress = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_IN_PROGRESS", data });

export const notifyComplaintResolved = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_RESOLVED", data });

export const notifyPointsEarned = (userId, data) =>
  sendNotification({ userId, type: "POINTS_EARNED", data });

export const notifyPointsRedeemed = (userId, data) =>
  sendNotification({ userId, type: "POINTS_REDEEMED", data });

export const notifyLevelUp = (userId, data) =>
  sendNotification({ userId, type: "LEVEL_UP", data });

export const notifyTruckNearby = (userId, data) =>
  sendNotification({ userId, type: "TRUCK_NEARBY", data });

// ── DRIVER NOTIFICATIONS ──────────────────────────────────

export const notifyRouteAssigned = (userId, data) =>
  sendNotification({ userId, type: "ROUTE_ASSIGNED", data });

export const notifyComplaintTaskAssigned = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_TASK_ASSIGNED", data });

export const notifyShiftReminder = (userId, data) =>
  sendNotification({ userId, type: "SHIFT_REMINDER", data });

export const notifyRouteUpdated = (userId, data) =>
  sendNotification({ userId, type: "ROUTE_UPDATED", data });

// ── CONTRACTOR NOTIFICATIONS ──────────────────────────────

export const notifyNewComplaintAssigned = (userId, data) =>
  sendNotification({ userId, type: "COMPLAINT_NEW_ASSIGNED", data });

export const notifyScoreUpdated = (userId, data) =>
  sendNotification({ userId, type: "SCORE_UPDATED", data });

export const notifyPaymentProcessed = (userId, data) =>
  sendNotification({ userId, type: "PAYMENT_PROCESSED", data });

export const notifyLowScoreWarning = (userId, data) =>
  sendNotification({ userId, type: "LOW_SCORE_WARNING", data });

// ── MONITOR NOTIFICATIONS ─────────────────────────────────

export const notifyTruckDeviation = (wardId, data) =>
  sendNotificationToWardMonitors({ wardId, type: "TRUCK_DEVIATION", data });

export const notifyBinOverflowing = (wardId, data) =>
  sendNotificationToWardMonitors({ wardId, type: "BIN_OVERFLOWING", data });

export const notifyComplaintEscalated = (wardId, data) =>
  sendNotificationToWardMonitors({ wardId, type: "COMPLAINT_ESCALATED", data });

export const notifyDriverInactive = (wardId, data) =>
  sendNotificationToWardMonitors({ wardId, type: "DRIVER_INACTIVE", data });

export const notifyDailyReportReady = (wardId, data) =>
  sendNotificationToWardMonitors({ wardId, type: "DAILY_REPORT_READY", data });
