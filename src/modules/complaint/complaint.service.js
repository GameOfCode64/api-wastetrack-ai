import crypto from "crypto";
import prisma from "../../config/db.js";
import cloudinary from "../../config/cloudinary.js";
import {
  notifyComplaintSubmitted,
  notifyComplaintAiApproved,
  notifyComplaintAiRejected,
  notifyComplaintAssigned,
  notifyComplaintResolved,
  notifyPointsEarned,
  notifyLevelUp,
  notifyNewComplaintAssigned,
} from "../../helpers/notify.js";
import { verifyComplaintPhoto } from "../ai/ai.service.js";
import { awardPoints, penalizePoints } from "../points/points.service.js";

// ============================================================
// CONSTANTS
// ============================================================

const POINTS = {
  AI_VERIFIED: 10,
  COMPLAINT_RESOLVED: 50,
  FIRST_IN_AREA: 25,
  FAST_RESOLUTION: 20,
  FAKE_REPORT: -20,
  DUPLICATE: -10,
};

const CITIZEN_LEVELS = [
  { level: "NEWCOMER", min: 0 },
  { level: "REPORTER", min: 200 },
  { level: "ACTIVIST", min: 500 },
  { level: "CHAMPION", min: 1000 },
  { level: "LEGEND", min: 2000 },
];

// ============================================================
// HELPERS
// ============================================================

const generateTicketNo = async () => {
  const year = new Date().getFullYear();
  const count = await prisma.complaint.count();
  const seq = String(count + 1).padStart(5, "0");
  return `WA-${year}-${seq}`;
};

const hashPhoto = (buffer) =>
  crypto.createHash("md5").update(buffer).digest("hex");

const uploadPhoto = (buffer, folder, publicId) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        overwrite: true,
        transformation: [{ quality: "auto", fetch_format: "auto" }],
      },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buffer);
  });

const computeLevel = (totalPoints) =>
  [...CITIZEN_LEVELS].reverse().find((l) => totalPoints >= l.min)?.level ??
  "NEWCOMER";

const checkAndUpdateLevel = async (citizenId, totalPoints) => {
  const newLevel = computeLevel(totalPoints);
  const citizen = await prisma.citizen.findUnique({ where: { id: citizenId } });
  if (citizen.level !== newLevel) {
    await prisma.citizen.update({
      where: { id: citizenId },
      data: { level: newLevel },
    });
    await notifyLevelUp(citizen.userId, { newLevel });
    return newLevel;
  }
  return citizen.level;
};

const isDuplicateComplaint = async (
  citizenId,
  latitude,
  longitude,
  issueType,
) => {
  const R = 0.0005;
  const existing = await prisma.complaint.findFirst({
    where: {
      citizenId,
      issueType,
      status: { notIn: ["CLOSED", "AI_REJECTED"] },
      latitude: { gte: latitude - R, lte: latitude + R },
      longitude: { gte: longitude - R, lte: longitude + R },
    },
  });
  return !!existing;
};

const isFirstInArea = async (latitude, longitude, issueType) => {
  const R = 0.0005;
  const existing = await prisma.complaint.findFirst({
    where: {
      issueType,
      status: { notIn: ["AI_REJECTED"] },
      latitude: { gte: latitude - R, lte: latitude + R },
      longitude: { gte: longitude - R, lte: longitude + R },
    },
  });
  return !existing;
};

// ============================================================
// SUBMIT COMPLAINT
// ============================================================

export const submitComplaint = async ({
  citizenUserId,
  photoBuffer,
  issueType,
  latitude,
  longitude,
  address,
  description,
  binId,
}) => {
  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
  });

  if (!citizen)
    throw Object.assign(new Error("Citizen profile not found"), {
      statusCode: 404,
    });

  if (!photoBuffer)
    throw Object.assign(
      new Error("A photo is required to submit a complaint"),
      { statusCode: 400 },
    );

  // ── Duplicate photo check ─────────────────────────────────
  const photoHash = hashPhoto(photoBuffer);
  const duplicatePhoto = await prisma.complaint.findFirst({
    where: { photoHash },
  });

  if (duplicatePhoto) {
    await penalizePoints({
      citizenId: citizen.id,
      points: Math.abs(POINTS.DUPLICATE),
      reason: "DUPLICATE_PENALTY",
      description: "Duplicate photo submitted",
    });
    throw Object.assign(
      new Error(
        "This photo has already been submitted. Duplicate reports are penalized.",
      ),
      { statusCode: 409 },
    );
  }

  // ── Duplicate location check ──────────────────────────────
  const isDuplicate = await isDuplicateComplaint(
    citizen.id,
    latitude,
    longitude,
    issueType,
  );

  if (isDuplicate) {
    await penalizePoints({
      citizenId: citizen.id,
      points: Math.abs(POINTS.DUPLICATE),
      reason: "DUPLICATE_PENALTY",
      description: "Duplicate complaint for same location and issue",
    });
    throw Object.assign(
      new Error(
        "You already have an open complaint for this issue at this location.",
      ),
      { statusCode: 409 },
    );
  }

  // ── Upload photo to Cloudinary ────────────────────────────
  const photoResult = await uploadPhoto(
    photoBuffer,
    "wastetrack/complaints",
    `complaint_${citizen.id}_${Date.now()}`,
  );

  const ticketNo = await generateTicketNo();

  // ── Create complaint ──────────────────────────────────────
  const complaint = await prisma.complaint.create({
    data: {
      ticketNo,
      citizenId: citizen.id,
      binId: binId ?? null,
      issueType,
      description: description ?? null,
      photoUrl: photoResult.secure_url,
      photoHash,
      latitude,
      longitude,
      address,
      status: "PENDING_AI",
    },
  });

  await notifyComplaintSubmitted(citizenUserId, { ticketNo });

  // ── FIX 1: Pass description so AI gets full context ───────
  setImmediate(() =>
    runAiVerification(complaint.id, citizenUserId, citizen.id, photoBuffer, {
      latitude,
      longitude,
      issueType,
      description: description ?? "",
    }).catch((err) => console.error("AI background error:", err)),
  );

  return {
    complaint,
    message: "Complaint submitted. AI is verifying your photo...",
  };
};

// ============================================================
// AI VERIFICATION — background task
// ============================================================

const runAiVerification = async (
  complaintId,
  citizenUserId,
  citizenId,
  photoBuffer,
  { latitude, longitude, issueType, description },
) => {
  let aiScore = 0;
  let aiVerified = false;
  let aiReason = null;
  let aiLabels = null;
  let newStatus = "AI_REJECTED";

  try {
    // ── FIX 2: Pass OBJECT — ai.service.js destructures { photoBuffer, issueType, ... }
    // Before this fix: verifyComplaintPhoto(photoBuffer) → whole object treated as buffer → always fallback
    const aiResult = await verifyComplaintPhoto({
      photoBuffer,
      issueType,
      description,
      latitude,
      longitude,
    });

    aiScore = aiResult.score;
    aiLabels = aiResult.labels;
    aiVerified = aiResult.verdict === "APPROVED";

    // ── FIX 3: Use verdict string, not hardcoded score thresholds ─
    // Before: score >= 85 (almost never true with local model's confidence range)
    // Now: trust the verdict the AI service already computed
    if (aiResult.verdict === "APPROVED") {
      newStatus = "OPEN";
      aiReason = null;
    } else if (aiResult.verdict === "MANUAL_REVIEW") {
      newStatus = "PENDING_REVIEW";
      aiReason =
        aiResult.reason ??
        `AI confidence ${aiResult.score}% — needs manual review`;
    } else {
      newStatus = "AI_REJECTED";
      aiReason =
        aiResult.reason ?? "Photo does not show a garbage/waste issue clearly";
    }
  } catch (err) {
    console.error("AI verification error:", err.message);
    newStatus = "PENDING_REVIEW";
    aiReason = "AI service unavailable — pending manual review";
  }

  // ── Save AI result ────────────────────────────────────────
  await prisma.complaint.update({
    where: { id: complaintId },
    data: {
      aiScore,
      aiVerified,
      aiReason,
      aiLabels,
      aiCheckedAt: new Date(),
      status: newStatus,
    },
  });

  const { ticketNo } = await prisma.complaint.findUnique({
    where: { id: complaintId },
    select: { ticketNo: true },
  });

  // ── APPROVED → award points ───────────────────────────────
  if (newStatus === "OPEN") {
    const firstInArea = await isFirstInArea(latitude, longitude, issueType);

    let updatedCitizen = await awardPoints({
      citizenId,
      points: POINTS.AI_VERIFIED,
      reason: "COMPLAINT_VERIFIED",
      complaintId,
      description: "Complaint photo verified by AI",
    });

    await notifyComplaintAiApproved(citizenUserId, { ticketNo });

    await notifyPointsEarned(citizenUserId, {
      points: POINTS.AI_VERIFIED,
      totalPoints: updatedCitizen.totalPoints,
      reason: "Your complaint photo was verified by AI",
    });

    if (firstInArea) {
      updatedCitizen = await awardPoints({
        citizenId,
        points: POINTS.FIRST_IN_AREA,
        reason: "FIRST_IN_AREA",
        complaintId,
        description: "First to report this issue in the area",
      });

      await notifyPointsEarned(citizenUserId, {
        points: POINTS.FIRST_IN_AREA,
        totalPoints: updatedCitizen.totalPoints,
        reason: "You were first to report this issue in the area!",
      });
    }

    await checkAndUpdateLevel(citizenId, updatedCitizen.totalPoints);
  }

  // ── REJECTED → penalize ───────────────────────────────────
  if (newStatus === "AI_REJECTED") {
    await penalizePoints({
      citizenId,
      points: Math.abs(POINTS.FAKE_REPORT),
      reason: "FAKE_REPORT_PENALTY",
      complaintId,
      description: aiReason,
    });

    await notifyComplaintAiRejected(citizenUserId, {
      ticketNo,
      reason: aiReason,
    });
  }
};

// ============================================================
// GET MY COMPLAINTS (Citizen)
// ============================================================

export const getMyComplaints = async (
  citizenUserId,
  { status, page = 1, limit = 10 },
) => {
  page = Number(page) || 1;
  limit = Number(limit) || 10;

  const citizen = await prisma.citizen.findUnique({
    where: { userId: citizenUserId },
  });
  if (!citizen)
    throw Object.assign(new Error("Citizen not found"), { statusCode: 404 });

  const skip = (page - 1) * limit;
  const where = { citizenId: citizen.id };
  if (status) where.status = status;

  const [complaints, total] = await Promise.all([
    prisma.complaint.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        bin: { select: { id: true, address: true, status: true } },
        contractor: { select: { id: true, companyName: true } },
        pointLog: { select: { points: true, reason: true } },
      },
    }),
    prisma.complaint.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);

  return {
    complaints,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

// ============================================================
// GET ALL COMPLAINTS (Monitor)
// ============================================================

export const getAllComplaints = async ({
  status,
  issueType,
  wardId,
  contractorId,
  priority,
  search,
  page,
  limit,
}) => {
  page = Number(page) || 1;
  limit = Number(limit) || 10;

  const skip = (page - 1) * limit;
  const where = {};

  if (status) where.status = status;
  if (issueType) where.issueType = issueType;
  if (contractorId) where.contractorId = contractorId;
  if (priority) where.priority = priority;
  if (wardId) where.bin = { wardId };

  if (search) {
    where.OR = [
      { ticketNo: { contains: search, mode: "insensitive" } },
      { address: { contains: search, mode: "insensitive" } },
    ];
  }

  const [complaints, total] = await Promise.all([
    prisma.complaint.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      include: {
        citizen: { include: { user: { select: { name: true, phone: true } } } },
        bin: { select: { id: true, address: true, wardId: true } },
        contractor: { select: { id: true, companyName: true } },
      },
    }),
    prisma.complaint.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);

  return {
    complaints,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

// ============================================================
// GET COMPLAINT BY ID
// ============================================================

export const getComplaintById = async (id) => {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    include: {
      citizen: {
        include: {
          user: { select: { id: true, name: true, phone: true, avatar: true } },
        },
      },
      bin: { include: { ward: true } },
      contractor: {
        select: {
          id: true,
          companyName: true,
          contactPerson: true,
          phone: true,
        },
      },
      pointLog: true,
    },
  });

  if (!complaint)
    throw Object.assign(new Error("Complaint not found"), { statusCode: 404 });

  return complaint;
};

// ============================================================
// ASSIGN COMPLAINT (Monitor)
// ============================================================

export const assignComplaint = async (
  id,
  { contractorId, deadline, priority },
  monitorUserId,
) => {
  const complaint = await prisma.complaint.findUnique({ where: { id } });

  if (!complaint)
    throw Object.assign(new Error("Complaint not found"), { statusCode: 404 });

  if (!["OPEN", "PENDING_REVIEW"].includes(complaint.status)) {
    throw Object.assign(
      new Error(`Cannot assign complaint with status: ${complaint.status}`),
      { statusCode: 400 },
    );
  }

  const contractor = await prisma.contractor.findUnique({
    where: { id: contractorId },
  });

  if (!contractor)
    throw Object.assign(new Error("Contractor not found"), { statusCode: 404 });

  if (!contractor.isActive)
    throw Object.assign(new Error("Contractor is inactive"), {
      statusCode: 400,
    });

  const updated = await prisma.complaint.update({
    where: { id },
    data: {
      contractorId,
      status: "ASSIGNED",
      priority: priority ?? complaint.priority,
      deadline: new Date(deadline),
      assignedAt: new Date(),
      assignedById: monitorUserId,
    },
    include: {
      citizen: { include: { user: { select: { id: true } } } },
    },
  });

  await notifyComplaintAssigned(updated.citizen.user.id, {
    ticketNo: complaint.ticketNo,
  });

  const contractorUsers = await prisma.contractorUser.findMany({
    where: { contractorId },
    include: { user: { select: { id: true } } },
  });

  await Promise.all(
    contractorUsers.map((cu) =>
      notifyNewComplaintAssigned(cu.user.id, {
        ticketNo: complaint.ticketNo,
        address: complaint.address,
      }),
    ),
  );

  return updated;
};

// ============================================================
// RESOLVE COMPLAINT (Contractor)
// ============================================================

export const resolveComplaint = async ({
  id,
  contractorUserId,
  resolutionNote,
  beforePhotoBuffer,
  afterPhotoBuffer,
}) => {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    include: { citizen: { include: { user: { select: { id: true } } } } },
  });

  if (!complaint)
    throw Object.assign(new Error("Complaint not found"), { statusCode: 404 });

  if (complaint.status !== "ASSIGNED") {
    throw Object.assign(
      new Error(`Cannot resolve complaint with status: ${complaint.status}`),
      { statusCode: 400 },
    );
  }

  const contractorUser = await prisma.contractorUser.findUnique({
    where: { userId: contractorUserId },
  });

  if (
    !contractorUser ||
    contractorUser.contractorId !== complaint.contractorId
  ) {
    throw Object.assign(
      new Error("You are not authorized to resolve this complaint"),
      { statusCode: 403 },
    );
  }

  if (!beforePhotoBuffer || !afterPhotoBuffer) {
    throw Object.assign(
      new Error("Both before and after photos are required"),
      { statusCode: 400 },
    );
  }

  const [beforeResult, afterResult] = await Promise.all([
    uploadPhoto(
      beforePhotoBuffer,
      "wastetrack/resolutions",
      `before_${id}_${Date.now()}`,
    ),
    uploadPhoto(
      afterPhotoBuffer,
      "wastetrack/resolutions",
      `after_${id}_${Date.now()}`,
    ),
  ]);

  const updated = await prisma.complaint.update({
    where: { id },
    data: {
      status: "RESOLVED",
      beforePhotoUrl: beforeResult.secure_url,
      afterPhotoUrl: afterResult.secure_url,
      resolutionNote: resolutionNote ?? null,
      resolvedAt: new Date(),
    },
  });

  await notifyComplaintResolved(complaint.citizen.user.id, {
    ticketNo: complaint.ticketNo,
  });

  return updated;
};

// ============================================================
// CLOSE COMPLAINT (Monitor) — Awards Points to Citizen
// ============================================================

export const closeComplaint = async (id, monitorUserId) => {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    include: { citizen: { include: { user: { select: { id: true } } } } },
  });

  if (!complaint)
    throw Object.assign(new Error("Complaint not found"), { statusCode: 404 });

  if (complaint.status !== "RESOLVED") {
    throw Object.assign(new Error("Only resolved complaints can be closed"), {
      statusCode: 400,
    });
  }

  if (complaint.pointsAwarded) {
    throw Object.assign(
      new Error("Points already awarded for this complaint"),
      { statusCode: 400 },
    );
  }

  const resolutionHours = complaint.resolvedAt
    ? (new Date(complaint.resolvedAt) - new Date(complaint.createdAt)) / 36e5
    : null;

  const isFastResolution = resolutionHours !== null && resolutionHours <= 2;

  await prisma.complaint.update({
    where: { id },
    data: {
      status: "CLOSED",
      closedAt: new Date(),
      closedById: monitorUserId,
      pointsAwarded: true,
    },
  });

  const citizenId = complaint.citizen.id;
  const citizenUserId = complaint.citizen.user.id;

  let updatedCitizen = await awardPoints({
    citizenId,
    points: POINTS.COMPLAINT_RESOLVED,
    reason: "COMPLAINT_RESOLVED",
    complaintId: id,
    description: "Complaint successfully resolved",
  });

  await notifyPointsEarned(citizenUserId, {
    points: POINTS.COMPLAINT_RESOLVED,
    totalPoints: updatedCitizen.totalPoints,
    reason: "Your complaint was resolved",
  });

  if (isFastResolution) {
    updatedCitizen = await awardPoints({
      citizenId,
      points: POINTS.FAST_RESOLUTION,
      reason: "FAST_RESOLUTION",
      complaintId: id,
      description: `Issue resolved in ${resolutionHours.toFixed(1)} hours`,
    });

    await notifyPointsEarned(citizenUserId, {
      points: POINTS.FAST_RESOLUTION,
      totalPoints: updatedCitizen.totalPoints,
      reason: "Bonus: Issue resolved in under 2 hours!",
    });
  }

  await checkAndUpdateLevel(citizenId, updatedCitizen.totalPoints);

  return {
    complaint: { id, status: "CLOSED" },
    pointsAwarded:
      POINTS.COMPLAINT_RESOLVED +
      (isFastResolution ? POINTS.FAST_RESOLUTION : 0),
    isFastResolution,
    resolutionHours: resolutionHours?.toFixed(1) ?? null,
  };
};

// ============================================================
// RATE COMPLAINT (Citizen)
// ============================================================

export const rateComplaint = async (
  id,
  citizenUserId,
  { rating, ratingNote },
) => {
  const [citizen, complaint] = await Promise.all([
    prisma.citizen.findUnique({ where: { userId: citizenUserId } }),
    prisma.complaint.findUnique({ where: { id } }),
  ]);

  if (!complaint)
    throw Object.assign(new Error("Complaint not found"), { statusCode: 404 });

  if (complaint.citizenId !== citizen?.id)
    throw Object.assign(new Error("Not your complaint"), { statusCode: 403 });

  if (complaint.status !== "CLOSED")
    throw Object.assign(new Error("Can only rate closed complaints"), {
      statusCode: 400,
    });

  if (complaint.ratedAt)
    throw Object.assign(new Error("Already rated"), { statusCode: 400 });

  return prisma.complaint.update({
    where: { id },
    data: {
      rating,
      ratingNote: ratingNote ?? null,
      ratedAt: new Date(),
    },
  });
};

// ============================================================
// GET COMPLAINT STATS
// ============================================================

export const getComplaintStats = async ({ wardId } = {}) => {
  const where = {};
  if (wardId) where.bin = { wardId };

  const [total, byStatus, byIssueType, todayTotal] = await Promise.all([
    prisma.complaint.count({ where }),

    prisma.complaint.groupBy({
      by: ["status"],
      where,
      _count: { status: true },
    }),

    prisma.complaint.groupBy({
      by: ["issueType"],
      where,
      _count: { issueType: true },
    }),

    prisma.complaint.count({
      where: {
        ...where,
        createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      },
    }),
  ]);

  // Raw SQL for avg resolution time — Prisma can't do date arithmetic natively
  const avgResult = await prisma.$queryRawUnsafe(`
    SELECT ROUND(
      AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 3600)::numeric, 1
    ) AS avg_hours
    FROM "complaints"
    WHERE status = 'CLOSED'
    AND "resolvedAt" IS NOT NULL
    ${wardId ? `AND "binId" IN (SELECT id FROM "bins" WHERE "wardId" = '${wardId}')` : ""}
  `);

  const statusMap = byStatus.reduce(
    (acc, s) => ({ ...acc, [s.status]: s._count.status }),
    {},
  );
  const issueTypeMap = byIssueType.reduce(
    (acc, s) => ({ ...acc, [s.issueType]: s._count.issueType }),
    {},
  );

  return {
    total,
    today: todayTotal,
    avgResolutionHours: parseFloat(avgResult[0]?.avg_hours ?? 0).toFixed(1),
    byStatus: statusMap,
    byIssueType: issueTypeMap,
    resolutionRate:
      total > 0
        ? (((statusMap.CLOSED ?? 0) / total) * 100).toFixed(1) + "%"
        : "0%",
  };
};
