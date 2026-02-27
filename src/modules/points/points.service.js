import { randomUUID } from "crypto";
import prisma from "../../config/db.js";
import {
  notifyPointsEarned,
  notifyPointsRedeemed,
  notifyLevelUp,
} from "../../helpers/notify.js";

// ============================================================
// CONSTANTS
// ============================================================

const CITIZEN_LEVELS = [
  { level: "NEWCOMER", min: 0 },
  { level: "REPORTER", min: 200 },
  { level: "ACTIVIST", min: 500 },
  { level: "CHAMPION", min: 1000 },
  { level: "LEGEND", min: 2000 },
];

const MONTHLY_BONUS_THRESHOLD = 5;
const MONTHLY_BONUS_POINTS = 100;

// ============================================================
// HELPERS
// ============================================================

const computeLevel = (totalPoints) =>
  [...CITIZEN_LEVELS].reverse().find((l) => totalPoints >= l.min)?.level ??
  "NEWCOMER";

const generateCouponCode = () => {
  const p1 = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  const p2 = randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  return `WT-${p1}-${p2}`;
};

// ============================================================
// AWARD POINTS
// ============================================================

export const awardPoints = async ({
  citizenId,
  points,
  reason,
  complaintId,
  description,
  skipNotification = false,
}) => {
  const [, updatedCitizen] = await prisma.$transaction([
    prisma.pointLog.create({
      data: {
        citizenId,
        points,
        reason,
        description: description ?? null,
        complaintId: complaintId ?? null,
      },
    }),
    prisma.citizen.update({
      where: { id: citizenId },
      data: { totalPoints: { increment: points } },
    }),
  ]);

  // Check + update level
  const newLevel = computeLevel(updatedCitizen.totalPoints);
  const citizen = await prisma.citizen.findUnique({
    where: { id: citizenId },
    select: { level: true, userId: true },
  });

  if (citizen.level !== newLevel) {
    await prisma.citizen.update({
      where: { id: citizenId },
      data: { level: newLevel },
    });
    if (!skipNotification) {
      await notifyLevelUp(citizen.userId, { newLevel });
    }
  }

  return updatedCitizen;
};

// ============================================================
// PENALIZE POINTS
// ============================================================

export const penalizePoints = async ({
  citizenId,
  points,
  reason,
  complaintId,
  description,
}) => {
  const citizen = await prisma.citizen.findUnique({ where: { id: citizenId } });
  const deduction = Math.min(points, citizen.totalPoints);

  const [, updatedCitizen] = await prisma.$transaction([
    prisma.pointLog.create({
      data: {
        citizenId,
        points: -deduction,
        reason,
        description: description ?? null,
        complaintId: complaintId ?? null,
      },
    }),
    prisma.citizen.update({
      where: { id: citizenId },
      data: { totalPoints: { decrement: deduction } },
    }),
  ]);

  return updatedCitizen;
};

// ============================================================
// GET MY POINTS SUMMARY
// ============================================================

export const getMyPoints = async (citizenUserId) => {
  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
    include: {
      _count: { select: { complaints: true, redemptions: true } },
    },
  });

  if (!citizen)
    throw Object.assign(new Error("Citizen not found"), { statusCode: 404 });

  const currentLevelIndex = CITIZEN_LEVELS.findIndex(
    (l) => l.level === citizen.level,
  );
  const nextLevel = CITIZEN_LEVELS[currentLevelIndex + 1] ?? null;
  const startOfMonth = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1,
  );

  const [monthlyEarned, monthlyReports, totalEarned, totalPenalties] =
    await Promise.all([
      prisma.pointLog.aggregate({
        where: {
          citizenId: citizen.id,
          points: { gt: 0 },
          createdAt: { gte: startOfMonth },
        },
        _sum: { points: true },
      }),
      prisma.complaint.count({
        where: {
          citizenId: citizen.id,
          status: { notIn: ["AI_REJECTED", "PENDING_AI"] },
          createdAt: { gte: startOfMonth },
        },
      }),
      prisma.pointLog.aggregate({
        where: { citizenId: citizen.id, points: { gt: 0 } },
        _sum: { points: true },
      }),
      prisma.pointLog.aggregate({
        where: { citizenId: citizen.id, points: { lt: 0 } },
        _sum: { points: true },
      }),
    ]);

  return {
    totalPoints: citizen.totalPoints,
    level: citizen.level,
    nextLevel: nextLevel?.level ?? null,
    pointsToNextLevel: nextLevel ? nextLevel.min - citizen.totalPoints : null,
    totalComplaints: citizen._count.complaints,
    totalRedemptions: citizen._count.redemptions,
    monthly: {
      pointsEarned: monthlyEarned._sum.points ?? 0,
      validReports: monthlyReports,
      bonusEligible: monthlyReports >= MONTHLY_BONUS_THRESHOLD,
      reportsUntilBonus: Math.max(0, MONTHLY_BONUS_THRESHOLD - monthlyReports),
    },
    allTime: {
      totalEarned: totalEarned._sum.points ?? 0,
      totalPenalties: Math.abs(totalPenalties._sum.points ?? 0),
    },
  };
};

// ============================================================
// GET POINT HISTORY
// ============================================================

export const getPointHistory = async (citizenUserId, { page, limit }) => {
  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
  });
  if (!citizen)
    throw Object.assign(new Error("Citizen not found"), { statusCode: 404 });

  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    prisma.pointLog.findMany({
      where: { citizenId: citizen.id },
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        complaint: {
          select: { ticketNo: true, issueType: true, status: true },
        },
      },
    }),
    prisma.pointLog.count({ where: { citizenId: citizen.id } }),
  ]);

  return {
    currentPoints: citizen.totalPoints,
    level: citizen.level,
    logs,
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
// GET LEADERBOARD
// ============================================================

export const getLeaderboard = async ({ wardId, limit }) => {
  let citizenIdFilter = {};

  if (wardId) {
    const wardCitizenIds = await prisma.complaint.findMany({
      where: { bin: { wardId }, status: { notIn: ["AI_REJECTED"] } },
      select: { citizenId: true },
      distinct: ["citizenId"],
    });
    citizenIdFilter = { id: { in: wardCitizenIds.map((c) => c.citizenId) } };
  }

  const topCitizens = await prisma.citizen.findMany({
    where: citizenIdFilter,
    orderBy: { totalPoints: "desc" },
    take: limit,
    include: {
      user: { select: { name: true, avatar: true } },
      _count: { select: { complaints: true, redemptions: true } },
    },
  });

  return topCitizens.map((c, index) => ({
    rank: index + 1,
    citizenId: c.id,
    name: c.user.name,
    avatar: c.user.avatar,
    totalPoints: c.totalPoints,
    level: c.level,
    totalReports: c._count.complaints,
    totalRedeemed: c._count.redemptions,
  }));
};

// ============================================================
// GET REWARDS CATALOG
// ============================================================

export const getRewards = async ({ category, page, limit }, citizenUserId) => {
  const skip = (page - 1) * limit;
  const now = new Date();

  const where = {
    isActive: true,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
  if (category) where.category = category;

  const [rewards, total, citizen] = await Promise.all([
    prisma.reward.findMany({
      where,
      skip,
      take: limit,
      orderBy: { pointsCost: "asc" },
    }),
    prisma.reward.count({ where }),
    prisma.citizen.findUnique({
      where: { userId: citizenUserId },
      select: { totalPoints: true },
    }),
  ]);

  return {
    rewards: rewards.map((r) => ({
      ...r,
      canRedeem: (citizen?.totalPoints ?? 0) >= r.pointsCost,
      outOfStock: r.totalStock !== null && r.usedStock >= r.totalStock,
      stockLeft: r.totalStock !== null ? r.totalStock - r.usedStock : null,
    })),
    citizenPoints: citizen?.totalPoints ?? 0,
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
// REDEEM REWARD
// ============================================================

export const redeemReward = async (citizenUserId, rewardId) => {
  const [citizen, reward] = await Promise.all([
    prisma.citizen.findUnique({ where: { userId: citizenUserId } }),
    prisma.reward.findUnique({ where: { id: rewardId } }),
  ]);

  if (!citizen)
    throw Object.assign(new Error("Citizen not found"), { statusCode: 404 });
  if (!reward)
    throw Object.assign(new Error("Reward not found"), { statusCode: 404 });
  if (!reward.isActive)
    throw Object.assign(new Error("Reward not available"), { statusCode: 400 });

  if (reward.expiresAt && new Date(reward.expiresAt) < new Date()) {
    throw Object.assign(new Error("This reward has expired"), {
      statusCode: 400,
    });
  }

  if (reward.totalStock !== null && reward.usedStock >= reward.totalStock) {
    throw Object.assign(new Error("This reward is out of stock"), {
      statusCode: 400,
    });
  }

  if (citizen.totalPoints < reward.pointsCost) {
    throw Object.assign(
      new Error(
        `Insufficient points. Need ${reward.pointsCost}, have ${citizen.totalPoints}.`,
      ),
      { statusCode: 400 },
    );
  }

  const couponCode = generateCouponCode();
  const couponExpiresAt = new Date();
  couponExpiresAt.setDate(couponExpiresAt.getDate() + 30);

  const [redemption] = await prisma.$transaction([
    prisma.redemption.create({
      data: {
        citizenId: citizen.id,
        rewardId,
        pointsUsed: reward.pointsCost,
        status: "AVAILABLE",
        couponCode,
        expiresAt: couponExpiresAt,
      },
    }),
    prisma.citizen.update({
      where: { id: citizen.id },
      data: { totalPoints: { decrement: reward.pointsCost } },
    }),
    prisma.pointLog.create({
      data: {
        citizenId: citizen.id,
        points: -reward.pointsCost,
        reason: "DUPLICATE_PENALTY",
        description: `Redeemed: ${reward.title}`,
      },
    }),
    prisma.reward.update({
      where: { id: rewardId },
      data: { usedStock: { increment: 1 } },
    }),
  ]);

  await notifyPointsRedeemed(citizenUserId, {
    pointsUsed: reward.pointsCost,
    rewardTitle: reward.title,
    couponCode,
  });

  return {
    redemption: { ...redemption, reward },
    pointsUsed: reward.pointsCost,
    remainingPoints: citizen.totalPoints - reward.pointsCost,
    couponCode,
    couponExpiresAt,
    message: `Redeemed "${reward.title}"! Coupon: ${couponCode}`,
  };
};

// ============================================================
// GET MY REDEMPTIONS
// ============================================================

export const getMyRedemptions = async (citizenUserId, { page, limit }) => {
  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
  });
  if (!citizen)
    throw Object.assign(new Error("Citizen not found"), { statusCode: 404 });

  const skip = (page - 1) * limit;

  const [redemptions, total] = await Promise.all([
    prisma.redemption.findMany({
      where: { citizenId: citizen.id },
      skip,
      take: limit,
      orderBy: { redeemedAt: "desc" },
      include: {
        reward: {
          select: {
            title: true,
            description: true,
            category: true,
            imageUrl: true,
          },
        },
      },
    }),
    prisma.redemption.count({ where: { citizenId: citizen.id } }),
  ]);

  return {
    redemptions,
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
// GET REDEMPTION BY ID
// ============================================================

export const getRedemptionById = async (id, citizenUserId) => {
  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
  });
  const redemption = await prisma.redemption.findUnique({
    where: { id },
    include: { reward: true },
  });

  if (!redemption)
    throw Object.assign(new Error("Redemption not found"), { statusCode: 404 });
  if (redemption.citizenId !== citizen.id)
    throw Object.assign(new Error("Forbidden"), { statusCode: 403 });

  // Auto expire if past date
  if (
    redemption.expiresAt &&
    new Date(redemption.expiresAt) < new Date() &&
    redemption.status === "AVAILABLE"
  ) {
    await prisma.redemption.update({
      where: { id },
      data: { status: "EXPIRED" },
    });
    redemption.status = "EXPIRED";
  }

  return redemption;
};

// ============================================================
// CHECK MONTHLY BONUS (run via cron job at end of month)
// ============================================================

export const checkMonthlyBonus = async () => {
  const startOfMonth = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1,
  );

  const eligible = await prisma.complaint.groupBy({
    by: ["citizenId"],
    where: {
      status: { notIn: ["AI_REJECTED", "PENDING_AI"] },
      createdAt: { gte: startOfMonth },
    },
    having: { citizenId: { _count: { gte: MONTHLY_BONUS_THRESHOLD } } },
    _count: { citizenId: true },
  });

  let awarded = 0;

  for (const { citizenId } of eligible) {
    const alreadyAwarded = await prisma.pointLog.findFirst({
      where: {
        citizenId,
        reason: "MONTHLY_BONUS",
        createdAt: { gte: startOfMonth },
      },
    });

    if (!alreadyAwarded) {
      const citizen = await prisma.citizen.findUnique({
        where: { id: citizenId },
        include: { user: { select: { id: true } } },
      });

      await awardPoints({
        citizenId,
        points: MONTHLY_BONUS_POINTS,
        reason: "MONTHLY_BONUS",
        description: `Monthly bonus: ${MONTHLY_BONUS_THRESHOLD}+ valid reports`,
      });

      await notifyPointsEarned(citizen.userId, {
        points: MONTHLY_BONUS_POINTS,
        totalPoints: citizen.totalPoints + MONTHLY_BONUS_POINTS,
        reason: `Monthly bonus for ${MONTHLY_BONUS_THRESHOLD}+ valid reports`,
      });

      awarded++;
    }
  }

  return { bonusAwarded: awarded };
};

// ============================================================
// CREATE / UPDATE / DEACTIVATE REWARD (Monitor)
// ============================================================

export const createReward = async (data) =>
  prisma.reward.create({ data: { ...data, usedStock: 0, isActive: true } });

export const updateReward = async (id, data) => {
  const reward = await prisma.reward.findUnique({ where: { id } });
  if (!reward)
    throw Object.assign(new Error("Reward not found"), { statusCode: 404 });
  return prisma.reward.update({ where: { id }, data });
};

export const deactivateReward = async (id) => {
  const reward = await prisma.reward.findUnique({ where: { id } });
  if (!reward)
    throw Object.assign(new Error("Reward not found"), { statusCode: 404 });
  if (!reward.isActive)
    throw Object.assign(new Error("Reward already inactive"), {
      statusCode: 400,
    });
  await prisma.reward.update({ where: { id }, data: { isActive: false } });
};
