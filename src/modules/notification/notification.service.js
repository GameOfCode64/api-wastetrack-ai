import prisma from "../../config/db.js";
import admin from "../../config/firebase.js";

// ============================================================
// NOTIFICATION TITLES & BODIES
// Auto-generates readable text for every notification type
// ============================================================

const notificationContent = {
  // ── Citizen ───────────────────────────────────────────────
  COMPLAINT_SUBMITTED: (data) => ({
    title: "🗑️ Complaint Received",
    body: `Your complaint #${data.ticketNo} has been received. AI is verifying your photo...`,
  }),
  COMPLAINT_AI_APPROVED: (data) => ({
    title: "✅ Complaint Verified",
    body: `Your complaint #${data.ticketNo} has been verified and is now on the dashboard.`,
  }),
  COMPLAINT_AI_REJECTED: (data) => ({
    title: "❌ Complaint Rejected",
    body: `Your complaint #${data.ticketNo} could not be verified. Reason: ${data.reason}. No penalty if this was a mistake.`,
  }),
  COMPLAINT_ASSIGNED: (data) => ({
    title: "👷 Contractor Assigned",
    body: `A contractor has been assigned to your complaint #${data.ticketNo}. They will fix it soon.`,
  }),
  COMPLAINT_IN_PROGRESS: (data) => ({
    title: "🚛 On The Way",
    body: `The contractor is on the way to fix your complaint #${data.ticketNo}.`,
  }),
  COMPLAINT_RESOLVED: (data) => ({
    title: "🎉 Issue Fixed!",
    body: `Your complaint #${data.ticketNo} has been resolved. Please rate the service.`,
  }),
  POINTS_EARNED: (data) => ({
    title: `🪙 +${data.points} WastePoints Earned!`,
    body: `${data.reason}. Your total: ${data.totalPoints} points.`,
  }),
  POINTS_REDEEMED: (data) => ({
    title: "🎁 Points Redeemed",
    body: `You redeemed ${data.pointsUsed} points for "${data.rewardTitle}". Coupon: ${data.couponCode}`,
  }),
  LEVEL_UP: (data) => ({
    title: `🏆 Level Up — ${data.newLevel}!`,
    body: `Congratulations! You are now a ${data.newLevel}. Keep reporting to unlock more rewards.`,
  }),
  TRUCK_NEARBY: (data) => ({
    title: "🚛 Truck is Nearby!",
    body: `The garbage truck is about ${data.minutesAway} minutes away from your street.`,
  }),

  // ── Driver ────────────────────────────────────────────────
  ROUTE_ASSIGNED: (data) => ({
    title: "🗺️ Route Assigned",
    body: `Your collection route for today has been assigned. ${data.totalBins} bins to collect.`,
  }),
  COMPLAINT_TASK_ASSIGNED: (data) => ({
    title: "🚨 New Task Assigned",
    body: `New complaint task at ${data.address}. Priority: ${data.priority}. Please resolve within ${data.deadline}.`,
  }),
  SHIFT_REMINDER: (data) => ({
    title: "⏰ Shift Starting Soon",
    body: `Your shift starts in ${data.minutesBefore} minutes. Please be ready.`,
  }),
  ROUTE_UPDATED: (data) => ({
    title: "📍 Route Updated",
    body: `Your route has been updated. ${data.newBins} urgent bin(s) added. Check the app.`,
  }),

  // ── Contractor ────────────────────────────────────────────
  COMPLAINT_NEW_ASSIGNED: (data) => ({
    title: "🚨 New Complaint Assigned",
    body: `Complaint #${data.ticketNo} at ${data.address} has been assigned to your company.`,
  }),
  SCORE_UPDATED: (data) => ({
    title: "📊 Monthly Score Updated",
    body: `Your performance score for ${data.month}/${data.year} is ${data.score}/100. Payment: ${data.paymentStatus}.`,
  }),
  PAYMENT_PROCESSED: (data) => ({
    title: "💰 Payment Update",
    body: `Payment of ₹${data.amount} for ${data.month}/${data.year} is ${data.status}.`,
  }),
  LOW_SCORE_WARNING: (data) => ({
    title: "⚠️ Low Performance Warning",
    body: `Your score has dropped to ${data.score}/100. Payment may be affected. Please improve coverage.`,
  }),

  // ── Monitor ───────────────────────────────────────────────
  TRUCK_DEVIATION: (data) => ({
    title: "🚨 Truck Off Route!",
    body: `Truck ${data.vehicleNo} (Driver: ${data.driverName}) has deviated from route in ${data.area}.`,
  }),
  BIN_OVERFLOWING: (data) => ({
    title: "🗑️ Bin Overflowing!",
    body: `Bin at ${data.address} (Ward: ${data.wardName}) is ${data.fillLevel}% full and needs urgent collection.`,
  }),
  COMPLAINT_ESCALATED: (data) => ({
    title: "⚠️ Complaint Escalated",
    body: `Complaint #${data.ticketNo} has been unresolved for ${data.hoursOpen} hours. Immediate action needed.`,
  }),
  DRIVER_INACTIVE: (data) => ({
    title: "📍 Driver Not Updating",
    body: `Driver ${data.driverName} (Truck: ${data.vehicleNo}) hasn't updated location in ${data.minutesInactive} minutes.`,
  }),
  DAILY_REPORT_READY: (data) => ({
    title: "📈 Daily Report Ready",
    body: `Today's collection report is ready. ${data.collected} bins collected, ${data.pending} complaints pending.`,
  }),
};

// ============================================================
// SEND SINGLE NOTIFICATION (Core function)
// Saves to DB + sends FCM push
// ============================================================

export const sendNotification = async ({
  userId,
  type,
  data = {},
  saveToDb = true,
}) => {
  // Generate title and body from type
  const contentFn = notificationContent[type];
  if (!contentFn) throw new Error(`Unknown notification type: ${type}`);

  const { title, body } = contentFn(data);

  let notification = null;

  // ── Save to DB ───────────────────────────────────────────
  if (saveToDb) {
    notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        body,
        data,
        status: "UNREAD",
        isDelivered: false,
      },
    });
  }

  // ── Send FCM Push ────────────────────────────────────────
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fcmToken: true },
  });

  if (user?.fcmToken && admin.apps.length > 0) {
    try {
      await admin.messaging().send({
        token: user.fcmToken,
        notification: { title, body },
        data: {
          type,
          notificationId: notification?.id ?? "",
          // FCM only allows string values in data
          payload: JSON.stringify(data),
        },
        android: {
          priority: "high",
          notification: { sound: "default", channelId: "wastetrack_default" },
        },
        apns: {
          payload: { aps: { sound: "default", badge: 1 } },
        },
      });

      // Mark as delivered in DB
      if (notification) {
        await prisma.notification.update({
          where: { id: notification.id },
          data: { isDelivered: true, deliveredAt: new Date() },
        });
      }
    } catch (fcmErr) {
      // FCM failure should NOT crash the main flow
      console.error(`FCM send failed for user ${userId}:`, fcmErr.message);

      // If token is invalid/expired, clear it from DB
      if (
        fcmErr.code === "messaging/invalid-registration-token" ||
        fcmErr.code === "messaging/registration-token-not-registered"
      ) {
        await prisma.user.update({
          where: { id: userId },
          data: { fcmToken: null },
        });
      }
    }
  }

  return notification;
};

// ============================================================
// SEND TO MULTIPLE USERS (bulk)
// ============================================================

export const sendBulkNotification = async ({ userIds, type, data = {} }) => {
  // Send all in parallel — don't await one before starting next
  const results = await Promise.allSettled(
    userIds.map((userId) => sendNotification({ userId, type, data })),
  );

  const succeeded = results.filter((r) => r.status === "fulfilled").length;
  const failed = results.filter((r) => r.status === "rejected").length;

  return { succeeded, failed, total: userIds.length };
};

// ============================================================
// SEND TO ALL USERS OF A ROLE
// ============================================================

export const sendNotificationToRole = async ({ role, type, data = {} }) => {
  const users = await prisma.user.findMany({
    where: { role, isActive: true },
    select: { id: true },
  });

  const userIds = users.map((u) => u.id);
  return sendBulkNotification({ userIds, type, data });
};

// ============================================================
// SEND TO ALL MONITORS OF A WARD
// ============================================================

export const sendNotificationToWardMonitors = async ({
  wardId,
  type,
  data = {},
}) => {
  const monitors = await prisma.monitor.findMany({
    where: { wardId },
    include: { user: { select: { id: true } } },
  });

  const userIds = monitors.map((m) => m.user.id);
  if (userIds.length === 0) return { succeeded: 0, failed: 0, total: 0 };

  return sendBulkNotification({ userIds, type, data });
};

// ============================================================
// GET MY NOTIFICATIONS
// ============================================================

export const getMyNotifications = async (userId, { status, page, limit }) => {
  const skip = (page - 1) * limit;
  const where = { userId };
  if (status) where.status = status;

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, status: "UNREAD" } }),
  ]);

  return {
    notifications,
    unreadCount,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page < Math.ceil(total / limit),
      hasPrevPage: page > 1,
    },
  };
};

// ============================================================
// GET UNREAD COUNT
// ============================================================

export const getUnreadCount = async (userId) => {
  const count = await prisma.notification.count({
    where: { userId, status: "UNREAD" },
  });
  return { unreadCount: count };
};

// ============================================================
// MARK SINGLE NOTIFICATION AS READ
// ============================================================

export const markAsRead = async (id, userId) => {
  const notification = await prisma.notification.findUnique({ where: { id } });

  if (!notification) {
    throw Object.assign(new Error("Notification not found"), {
      statusCode: 404,
    });
  }

  // Users can only mark their own notifications
  if (notification.userId !== userId) {
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
  }

  if (notification.status === "READ") return notification;

  return prisma.notification.update({
    where: { id },
    data: { status: "READ", readAt: new Date() },
  });
};

// ============================================================
// MARK ALL AS READ
// ============================================================

export const markAllAsRead = async (userId) => {
  const { count } = await prisma.notification.updateMany({
    where: { userId, status: "UNREAD" },
    data: { status: "READ", readAt: new Date() },
  });
  return { markedRead: count };
};

// ============================================================
// DELETE SINGLE NOTIFICATION
// ============================================================

export const deleteNotification = async (id, userId) => {
  const notification = await prisma.notification.findUnique({ where: { id } });

  if (!notification) {
    throw Object.assign(new Error("Notification not found"), {
      statusCode: 404,
    });
  }

  if (notification.userId !== userId) {
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });
  }

  await prisma.notification.delete({ where: { id } });
};

// ============================================================
// CLEAR ALL NOTIFICATIONS
// ============================================================

export const clearAll = async (userId) => {
  const { count } = await prisma.notification.deleteMany({ where: { userId } });
  return { deleted: count };
};

// ============================================================
// SEND MANUAL NOTIFICATION (Monitor only)
// ============================================================

export const sendManualNotification = async ({
  userIds,
  role,
  wardId,
  type,
  data,
}) => {
  // Send to specific users
  if (userIds?.length > 0) {
    return sendBulkNotification({ userIds, type, data });
  }

  // Send to all users of a role
  if (role) {
    return sendNotificationToRole({ role, type, data });
  }

  // Send to all monitors of a ward
  if (wardId) {
    return sendNotificationToWardMonitors({ wardId, type, data });
  }

  throw Object.assign(new Error("Provide userIds, role, or wardId as target"), {
    statusCode: 400,
  });
};
