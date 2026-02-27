import prisma from "../../config/db.js";
import {
  notifyScoreUpdated,
  notifyLowScoreWarning,
} from "../../helpers/notify.js";

// ============================================================
// HELPERS
// ============================================================

// Score threshold → payment multiplier
const getPaymentMultiplier = (score) => {
  if (score >= 90) return 1.0;
  if (score >= 75) return 0.9;
  if (score >= 60) return 0.75;
  return 0; // Below 60 — payment held
};

// Lightweight contractor select for list views
const contractorListSelect = {
  id: true,
  companyName: true,
  contactPerson: true,
  phone: true,
  email: true,
  registrationNo: true,
  score: true,
  isActive: true,
  createdAt: true,
  _count: {
    select: {
      trucks: true,
      complaints: true,
      wards: true,
    },
  },
};

// ============================================================
// CREATE CONTRACTOR
// ============================================================

export const createContractor = async (data) => {
  // Check duplicate registration number
  const existing = await prisma.contractor.findFirst({
    where: {
      OR: [{ registrationNo: data.registrationNo }, { email: data.email }],
    },
  });

  if (existing) {
    const field =
      existing.email === data.email ? "email" : "registration number";
    throw Object.assign(
      new Error(`A contractor with this ${field} already exists`),
      { statusCode: 409 },
    );
  }

  const contractor = await prisma.contractor.create({
    data: { ...data, score: 100 }, // Start with perfect score
  });

  return contractor;
};

// ============================================================
// GET ALL CONTRACTORS
// ============================================================

export const getAllContractors = async ({
  isActive,
  wardId,
  search,
  page,
  limit,
}) => {
  const skip = (page - 1) * limit;
  const where = {};

  if (isActive !== undefined) where.isActive = isActive;

  if (wardId) {
    where.wards = { some: { wardId } };
  }

  if (search) {
    where.OR = [
      { companyName: { contains: search, mode: "insensitive" } },
      { contactPerson: { contains: search, mode: "insensitive" } },
      { registrationNo: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  const [contractors, total] = await Promise.all([
    prisma.contractor.findMany({
      where,
      skip,
      take: limit,
      orderBy: { score: "desc" },
      select: contractorListSelect,
    }),
    prisma.contractor.count({ where }),
  ]);

  return {
    contractors,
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
// GET CONTRACTOR BY ID
// ============================================================

export const getContractorById = async (id) => {
  const contractor = await prisma.contractor.findUnique({
    where: { id },
    include: {
      wards: {
        include: { ward: { select: { id: true, name: true, city: true } } },
      },
      trucks: {
        select: {
          id: true,
          vehicleNo: true,
          isActive: true,
          driver: { include: { user: { select: { name: true } } } },
        },
      },
      users: {
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
        },
      },
      scores: {
        orderBy: { year: "desc" },
        take: 6, // Last 6 months
      },
      _count: {
        select: { complaints: true, trucks: true, wards: true },
      },
    },
  });

  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });
  return contractor;
};

// ============================================================
// UPDATE CONTRACTOR
// ============================================================

export const updateContractor = async (id, data) => {
  const contractor = await prisma.contractor.findUnique({ where: { id } });
  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });

  // Check email uniqueness if changing
  if (data.email && data.email !== contractor.email) {
    const emailExists = await prisma.contractor.findFirst({
      where: { email: data.email, NOT: { id } },
    });
    if (emailExists)
      throw Object.assign(new Error("Email already in use"), {
        statusCode: 409,
      });
  }

  return prisma.contractor.update({ where: { id }, data });
};

// ============================================================
// DEACTIVATE CONTRACTOR
// ============================================================

export const deactivateContractor = async (id) => {
  const contractor = await prisma.contractor.findUnique({
    where: { id },
    include: { _count: { select: { complaints: true } } },
  });

  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });
  if (!contractor.isActive)
    throw Object.assign(new Error("Already inactive"), { statusCode: 400 });

  // Block if contractor has open/assigned complaints
  const openComplaints = await prisma.complaint.count({
    where: { contractorId: id, status: { in: ["ASSIGNED", "IN_PROGRESS"] } },
  });

  if (openComplaints > 0) {
    throw Object.assign(
      new Error(
        `Cannot deactivate — contractor has ${openComplaints} open complaint(s). Reassign them first.`,
      ),
      { statusCode: 400 },
    );
  }

  await prisma.contractor.update({ where: { id }, data: { isActive: false } });
};

// ============================================================
// GET CONTRACTOR COMPLAINTS
// ============================================================

export const getContractorComplaints = async (
  contractorId,
  { status, page, limit },
) => {
  const skip = (page - 1) * limit;
  const where = { contractorId };
  if (status) where.status = status;

  const [complaints, total] = await Promise.all([
    prisma.complaint.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      include: {
        citizen: { include: { user: { select: { name: true, phone: true } } } },
        bin: {
          select: { id: true, address: true, latitude: true, longitude: true },
        },
      },
    }),
    prisma.complaint.count({ where }),
  ]);

  return {
    complaints,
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
// GET CONTRACTOR STATS
// ============================================================

export const getContractorStats = async (contractorId) => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfToday = new Date(now.setHours(0, 0, 0, 0));

  const [
    complaintsByStatus,
    todayResolved,
    monthlyResolved,
    monthlyAssigned,
    avgRating,
    activeDrivers,
    activeTrucks,
    totalBins,
  ] = await Promise.all([
    // Complaints grouped by status
    prisma.complaint.groupBy({
      by: ["status"],
      where: { contractorId },
      _count: { status: true },
    }),

    // Complaints resolved today
    prisma.complaint.count({
      where: {
        contractorId,
        status: "CLOSED",
        resolvedAt: { gte: startOfToday },
      },
    }),

    // Resolved this month
    prisma.complaint.count({
      where: {
        contractorId,
        status: "CLOSED",
        resolvedAt: { gte: startOfMonth },
      },
    }),

    // Assigned this month
    prisma.complaint.count({
      where: {
        contractorId,
        assignedAt: { gte: startOfMonth },
      },
    }),

    // Average citizen rating
    prisma.complaint.aggregate({
      where: { contractorId, rating: { not: null } },
      _avg: { rating: true },
      _count: { rating: true },
    }),

    // Active drivers on duty
    prisma.driver.count({
      where: {
        isOnDuty: true,
        truck: { contractorId },
      },
    }),

    // Active trucks
    prisma.truck.count({
      where: { contractorId, isActive: true },
    }),

    // Total bins in contractor wards
    prisma.bin.count({
      where: {
        ward: {
          contractors: { some: { contractorId } },
        },
      },
    }),
  ]);

  const statusMap = complaintsByStatus.reduce(
    (acc, s) => ({ ...acc, [s.status]: s._count.status }),
    {},
  );
  const monthResolutionRate =
    monthlyAssigned > 0
      ? ((monthlyResolved / monthlyAssigned) * 100).toFixed(1) + "%"
      : "0%";

  return {
    complaints: {
      byStatus: statusMap,
      todayResolved,
      monthlyResolved,
      monthlyAssigned,
      monthResolutionRate,
    },
    rating: {
      average: avgRating._avg.rating
        ? parseFloat(avgRating._avg.rating.toFixed(1))
        : null,
      totalRatings: avgRating._count.rating,
    },
    operations: {
      activeDrivers,
      activeTrucks,
      totalBins,
    },
  };
};

// ============================================================
// GET CONTRACTOR SCORE HISTORY
// ============================================================

export const getContractorScore = async (contractorId) => {
  const [contractor, scores] = await Promise.all([
    prisma.contractor.findUnique({
      where: { id: contractorId },
      select: { id: true, companyName: true, score: true },
    }),
    prisma.contractorScore.findMany({
      where: { contractorId },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      take: 12, // Last 12 months
    }),
  ]);

  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });

  return {
    currentScore: contractor.score,
    paymentMultiplier: getPaymentMultiplier(contractor.score),
    paymentStatus:
      contractor.score >= 60
        ? `${getPaymentMultiplier(contractor.score) * 100}% payment`
        : "Payment held — score below 60",
    history: scores,
  };
};

// ============================================================
// CALCULATE MONTHLY SCORE (called by cron at month end)
// Weights: coverage 30%, timeliness 25%, complaints 25%, compliance 20%
// ============================================================

export const calculateMonthlyScore = async (contractorId, month, year) => {
  const startDate = new Date(year, month - 1, 1);
  const endDate = new Date(year, month, 0, 23, 59, 59);

  // ── Coverage Score (30%) ──────────────────────────────────
  // QR-scanned bins / total bins assigned via routes
  const [totalBinStops, scannedBins] = await Promise.all([
    prisma.routeStop.count({
      where: {
        route: {
          shift: {
            driver: { truck: { contractorId } },
            startedAt: { gte: startDate, lte: endDate },
          },
        },
      },
    }),
    prisma.routeStop.count({
      where: {
        isCollected: true,
        route: {
          shift: {
            driver: { truck: { contractorId } },
            startedAt: { gte: startDate, lte: endDate },
          },
        },
      },
    }),
  ]);
  const coverageScore =
    totalBinStops > 0 ? Math.round((scannedBins / totalBinStops) * 100) : 0;

  // ── Timeliness Score (25%) ────────────────────────────────
  // Complaints resolved before deadline / total assigned
  const [totalAssigned, resolvedOnTime] = await Promise.all([
    prisma.complaint.count({
      where: {
        contractorId,
        assignedAt: { gte: startDate, lte: endDate },
      },
    }),
    prisma.complaint.count({
      where: {
        contractorId,
        status: "CLOSED",
        resolvedAt: { lte: prisma.complaint.fields.deadline },
        assignedAt: { gte: startDate, lte: endDate },
      },
    }),
  ]);
  const timelinessScore =
    totalAssigned > 0
      ? Math.round((resolvedOnTime / totalAssigned) * 100)
      : 100;

  // ── Complaint Score (25%) ─────────────────────────────────
  // Resolved rate + avg citizen rating (normalised to 0–100)
  const [resolved, avgRating] = await Promise.all([
    prisma.complaint.count({
      where: {
        contractorId,
        status: "CLOSED",
        resolvedAt: { gte: startDate, lte: endDate },
      },
    }),
    prisma.complaint.aggregate({
      where: {
        contractorId,
        rating: { not: null },
        ratedAt: { gte: startDate, lte: endDate },
      },
      _avg: { rating: true },
    }),
  ]);
  const resolvedRate =
    totalAssigned > 0 ? (resolved / totalAssigned) * 100 : 100;
  const ratingNormalised = avgRating._avg.rating
    ? ((avgRating._avg.rating - 1) / 4) * 100 // Map 1–5 to 0–100
    : 80; // Default 80 if no ratings yet
  const complaintScore = Math.round(
    resolvedRate * 0.6 + ratingNormalised * 0.4,
  );

  // ── Compliance Score (20%) ────────────────────────────────
  // Collections with photo + GPS / total collections
  const [totalCollections, verifiedCollections] = await Promise.all([
    prisma.collectionLog.count({
      where: {
        truck: { contractorId },
        collectedAt: { gte: startDate, lte: endDate },
      },
    }),
    prisma.collectionLog.count({
      where: {
        isVerified: true,
        truck: { contractorId },
        collectedAt: { gte: startDate, lte: endDate },
      },
    }),
  ]);
  const complianceScore =
    totalCollections > 0
      ? Math.round((verifiedCollections / totalCollections) * 100)
      : 0;

  // ── Weighted Final Score ──────────────────────────────────
  const finalScore = Math.round(
    coverageScore * 0.3 +
      timelinessScore * 0.25 +
      complaintScore * 0.25 +
      complianceScore * 0.2,
  );

  // Save score record
  const scoreRecord = await prisma.contractorScore.upsert({
    where: { contractorId_month_year: { contractorId, month, year } },
    update: {
      coverageScore,
      timelinessScore,
      complaintScore,
      complianceScore,
      finalScore,
      calculatedAt: new Date(),
    },
    create: {
      contractorId,
      month,
      year,
      coverageScore,
      timelinessScore,
      complaintScore,
      complianceScore,
      finalScore,
      calculatedAt: new Date(),
    },
  });

  // Update the contractor's current score
  await prisma.contractor.update({
    where: { id: contractorId },
    data: { score: finalScore },
  });

  // Notify contractor users
  const contractorUsers = await prisma.contractorUser.findMany({
    where: { contractorId },
    include: { user: { select: { id: true } } },
  });

  const monthName = new Date(year, month - 1).toLocaleString("default", {
    month: "long",
  });

  await Promise.all(
    contractorUsers.map((cu) =>
      notifyScoreUpdated(cu.user.id, {
        score: finalScore,
        month: monthName,
        year,
        paymentStatus:
          finalScore >= 60
            ? `${getPaymentMultiplier(finalScore) * 100}% payment approved`
            : "Payment held",
      }),
    ),
  );

  // Warn if score is low
  if (finalScore < 60) {
    await Promise.all(
      contractorUsers.map((cu) =>
        notifyLowScoreWarning(cu.user.id, { score: finalScore }),
      ),
    );
  }

  return {
    contractorId,
    month,
    year,
    scores: {
      coverage: coverageScore,
      timeliness: timelinessScore,
      complaints: complaintScore,
      compliance: complianceScore,
      final: finalScore,
    },
    payment: {
      multiplier: getPaymentMultiplier(finalScore),
      percentagePaid: `${getPaymentMultiplier(finalScore) * 100}%`,
      status: finalScore >= 60 ? "APPROVED" : "HELD",
    },
    scoreRecord,
  };
};

// ============================================================
// ADD CONTRACTOR USER (link existing user to contractor)
// ============================================================

export const addContractorUser = async (contractorId, userId) => {
  const [contractor, user] = await Promise.all([
    prisma.contractor.findUnique({ where: { id: contractorId } }),
    prisma.user.findUnique({ where: { id: userId } }),
  ]);

  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });
  if (!user)
    throw Object.assign(new Error("User not found"), { statusCode: 404 });

  if (user.role !== "CONTRACTOR") {
    throw Object.assign(
      new Error("User must have CONTRACTOR role to be added to a contractor"),
      { statusCode: 400 },
    );
  }

  // Check if already linked
  const existing = await prisma.contractorUser.findUnique({
    where: { userId },
  });

  if (existing) {
    throw Object.assign(
      new Error("This user is already linked to a contractor"),
      { statusCode: 409 },
    );
  }

  return prisma.contractorUser.create({
    data: { contractorId, userId },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
  });
};

// ============================================================
// REMOVE CONTRACTOR USER
// ============================================================

export const removeContractorUser = async (contractorId, userId) => {
  const cu = await prisma.contractorUser.findFirst({
    where: { contractorId, userId },
  });

  if (!cu)
    throw Object.assign(new Error("User is not linked to this contractor"), {
      statusCode: 404,
    });

  await prisma.contractorUser.delete({ where: { id: cu.id } });
};

// ============================================================
// GET CONTRACTOR USERS
// ============================================================

export const getContractorUsers = async (contractorId) => {
  const contractor = await prisma.contractor.findUnique({
    where: { id: contractorId },
  });
  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });

  return prisma.contractorUser.findMany({
    where: { contractorId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          avatar: true,
          isActive: true,
        },
      },
    },
  });
};

// ============================================================
// GET MY CONTRACTOR (Contractor user — their own company)
// ============================================================

export const getMyContractor = async (userId) => {
  const cu = await prisma.contractorUser.findUnique({
    where: { userId },
    include: { contractor: true },
  });

  if (!cu)
    throw Object.assign(
      new Error("You are not linked to any contractor company"),
      { statusCode: 404 },
    );

  return cu.contractor;
};
