import { z } from "zod";
import * as ContractorService from "./Contractor.service.js";

// ── Shared query schema ────────────────────────────────────
const listQuerySchema = z.object({
  isActive: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  wardId: z.string().uuid().optional(),
  search: z.string().optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

const complaintsQuerySchema = z.object({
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

// Helper: get contractorId from logged-in contractor user
const getContractorIdForUser = async (userId) => {
  const { default: prisma } = await import("../../config/db.js");
  const cu = await prisma.contractorUser.findUnique({ where: { userId } });
  if (!cu)
    throw Object.assign(new Error("You are not linked to any contractor"), {
      statusCode: 403,
    });
  return cu.contractorId;
};

// ── CREATE [MONITOR] ──────────────────────────────────────

export const createContractor = async (req, res, next) => {
  try {
    const contractor = await ContractorService.createContractor(req.body);
    res.status(201).json({
      success: true,
      message: "Contractor created successfully",
      data: { contractor },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET ALL [MONITOR] ─────────────────────────────────────

export const getAllContractors = async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await ContractorService.getAllContractors(query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET BY ID [MONITOR] ───────────────────────────────────

export const getContractorById = async (req, res, next) => {
  try {
    const contractor = await ContractorService.getContractorById(req.params.id);
    res.status(200).json({ success: true, data: { contractor } });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE [MONITOR] ──────────────────────────────────────

export const updateContractor = async (req, res, next) => {
  try {
    const contractor = await ContractorService.updateContractor(
      req.params.id,
      req.body,
    );
    res.status(200).json({
      success: true,
      message: "Contractor updated",
      data: { contractor },
    });
  } catch (err) {
    next(err);
  }
};

// ── DEACTIVATE [MONITOR] ──────────────────────────────────

export const deactivateContractor = async (req, res, next) => {
  try {
    await ContractorService.deactivateContractor(req.params.id);
    res.status(200).json({ success: true, message: "Contractor deactivated" });
  } catch (err) {
    next(err);
  }
};

// ── GET COMPLAINTS — handles both /me and /:id ────────────

export const getContractorComplaints = async (req, res, next) => {
  try {
    const contractorId =
      req.params.id ?? (await getContractorIdForUser(req.user.id));

    const query = complaintsQuerySchema.parse(req.query);
    const data = await ContractorService.getContractorComplaints(
      contractorId,
      query,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET STATS — handles both /me and /:id ────────────────

export const getContractorStats = async (req, res, next) => {
  try {
    const contractorId =
      req.params.id ?? (await getContractorIdForUser(req.user.id));

    const stats = await ContractorService.getContractorStats(contractorId);
    res.status(200).json({ success: true, data: { stats } });
  } catch (err) {
    next(err);
  }
};

// ── GET SCORE — handles both /me and /:id ────────────────

export const getContractorScore = async (req, res, next) => {
  try {
    const contractorId =
      req.params.id ?? (await getContractorIdForUser(req.user.id));

    const data = await ContractorService.getContractorScore(contractorId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── ADD CONTRACTOR USER [MONITOR] ─────────────────────────

export const addContractorUser = async (req, res, next) => {
  try {
    const cu = await ContractorService.addContractorUser(
      req.params.id,
      req.body.userId,
    );
    res.status(201).json({
      success: true,
      message: "User linked to contractor successfully",
      data: { contractorUser: cu },
    });
  } catch (err) {
    next(err);
  }
};

// ── REMOVE CONTRACTOR USER [MONITOR] ─────────────────────

export const removeContractorUser = async (req, res, next) => {
  try {
    await ContractorService.removeContractorUser(
      req.params.id,
      req.params.userId,
    );
    res
      .status(200)
      .json({ success: true, message: "User unlinked from contractor" });
  } catch (err) {
    next(err);
  }
};

// ── GET CONTRACTOR USERS [MONITOR] ───────────────────────

export const getContractorUsers = async (req, res, next) => {
  try {
    const users = await ContractorService.getContractorUsers(req.params.id);
    res.status(200).json({ success: true, data: { users } });
  } catch (err) {
    next(err);
  }
};

// ── GET MY CONTRACTOR [CONTRACTOR] ───────────────────────

export const getMyContractor = async (req, res, next) => {
  try {
    const contractor = await ContractorService.getMyContractor(req.user.id);
    res.status(200).json({ success: true, data: { contractor } });
  } catch (err) {
    next(err);
  }
};
