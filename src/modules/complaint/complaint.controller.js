import { z } from "zod";
import * as ComplaintService from "./complaint.service.js";

// ── Query schemas ──────────────────────────────────────────

const myComplaintsQuerySchema = z.object({
  status: z
    .enum([
      "PENDING_AI",
      "AI_REJECTED",
      "PENDING_REVIEW",
      "OPEN",
      "ASSIGNED",
      "IN_PROGRESS",
      "RESOLVED",
      "CLOSED",
    ])
    .optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

const allComplaintsQuerySchema = z.object({
  status: z
    .enum([
      "PENDING_AI",
      "AI_REJECTED",
      "PENDING_REVIEW",
      "OPEN",
      "ASSIGNED",
      "IN_PROGRESS",
      "RESOLVED",
      "CLOSED",
    ])
    .optional(),
  issueType: z
    .enum([
      "OVERFLOWING_BIN",
      "DAMAGED_BIN",
      "GARBAGE_ON_ROAD",
      "MISSING_BIN",
      "OTHER",
    ])
    .optional(),
  wardId: z.string().uuid().optional(),
  contractorId: z.string().uuid().optional(),
  priority: z.string().transform(Number).optional(),
  search: z.string().optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("20"),
});

const statsQuerySchema = z.object({
  wardId: z.string().uuid().optional(),
});

// ── SUBMIT COMPLAINT [CITIZEN] ────────────────────────────

export const submitComplaint = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "A photo is required to submit a complaint",
      });
    }

    const result = await ComplaintService.submitComplaint({
      citizenUserId: req.user.id,
      photoBuffer: req.file.buffer,
      ...req.body,
      latitude: parseFloat(req.body.latitude),
      longitude: parseFloat(req.body.longitude),
    });

    res.status(201).json({
      success: true,
      message: result.message,
      data: { complaint: result.complaint },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET MY COMPLAINTS [CITIZEN] ───────────────────────────

export const getMyComplaints = async (req, res, next) => {
  try {
    const query = myComplaintsQuerySchema.parse(req.query);
    const data = await ComplaintService.getMyComplaints(req.user.id, query);

    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET ALL COMPLAINTS [MONITOR] ──────────────────────────

export const getAllComplaints = async (req, res, next) => {
  try {
    const query = allComplaintsQuerySchema.parse(req.query);
    const data = await ComplaintService.getAllComplaints(query);

    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET COMPLAINT BY ID ───────────────────────────────────

export const getComplaintById = async (req, res, next) => {
  try {
    const complaint = await ComplaintService.getComplaintById(req.params.id);

    res.status(200).json({ success: true, data: { complaint } });
  } catch (err) {
    next(err);
  }
};

// ── ASSIGN COMPLAINT [MONITOR] ────────────────────────────

export const assignComplaint = async (req, res, next) => {
  try {
    const complaint = await ComplaintService.assignComplaint(
      req.params.id,
      req.body,
      req.user.id,
    );

    // Emit socket event to monitor dashboard
    req.app.get("io").to("monitors").emit("complaint:assigned", {
      complaintId: complaint.id,
      contractorId: complaint.contractorId,
      status: "ASSIGNED",
    });

    res.status(200).json({
      success: true,
      message: "Complaint assigned successfully",
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
};

// ── RESOLVE COMPLAINT [CONTRACTOR] ────────────────────────

export const resolveComplaint = async (req, res, next) => {
  try {
    const beforePhoto = req.files?.beforePhoto?.[0];
    const afterPhoto = req.files?.afterPhoto?.[0];

    if (!beforePhoto || !afterPhoto) {
      return res.status(400).json({
        success: false,
        message: "Both beforePhoto and afterPhoto are required",
      });
    }

    const complaint = await ComplaintService.resolveComplaint({
      id: req.params.id,
      contractorUserId: req.user.id,
      resolutionNote: req.body.resolutionNote,
      beforePhotoBuffer: beforePhoto.buffer,
      afterPhotoBuffer: afterPhoto.buffer,
    });

    // Emit to monitors
    req.app.get("io").to("monitors").emit("complaint:resolved", {
      complaintId: complaint.id,
      status: "RESOLVED",
    });

    res.status(200).json({
      success: true,
      message: "Complaint marked as resolved",
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
};

// ── CLOSE COMPLAINT [MONITOR] ─────────────────────────────

export const closeComplaint = async (req, res, next) => {
  try {
    const result = await ComplaintService.closeComplaint(
      req.params.id,
      req.user.id,
    );

    // Emit to monitors
    req.app.get("io").to("monitors").emit("complaint:closed", {
      complaintId: req.params.id,
      status: "CLOSED",
    });

    res.status(200).json({
      success: true,
      message: `Complaint closed. ${result.pointsAwarded} points awarded to citizen.`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

// ── RATE COMPLAINT [CITIZEN] ──────────────────────────────

export const rateComplaint = async (req, res, next) => {
  try {
    const complaint = await ComplaintService.rateComplaint(
      req.params.id,
      req.user.id,
      req.body,
    );

    res.status(200).json({
      success: true,
      message: "Thank you for your feedback!",
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET STATS ─────────────────────────────────────────────

export const getComplaintStats = async (req, res, next) => {
  try {
    const { wardId } = statsQuerySchema.parse(req.query);
    const stats = await ComplaintService.getComplaintStats({ wardId });

    res.status(200).json({ success: true, data: { stats } });
  } catch (err) {
    next(err);
  }
};
