import { z } from "zod";
import * as WardService from "./ward.service.js";

// ── Query schema (reused across list endpoints) ────────────
const listQuerySchema = z.object({
  city: z.string().optional(),
  state: z.string().optional(),
  search: z.string().optional(),
  isActive: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  page: z.string().transform(Number).default("1"),
  limit: z.string().transform(Number).default("10"),
});

// ── CREATE WARD ───────────────────────────────────────────

export const createWard = async (req, res, next) => {
  try {
    const ward = await WardService.createWard(req.body);

    res.status(201).json({
      success: true,
      message: "Ward created successfully",
      data: { ward },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET ALL WARDS ─────────────────────────────────────────

export const getAllWards = async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);
    const data = await WardService.getAllWards(query);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── GET WARD BY ID ────────────────────────────────────────

export const getWardById = async (req, res, next) => {
  try {
    const ward = await WardService.getWardById(req.params.id);

    res.status(200).json({
      success: true,
      data: { ward },
    });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE WARD ───────────────────────────────────────────

export const updateWard = async (req, res, next) => {
  try {
    const ward = await WardService.updateWard(req.params.id, req.body);

    res.status(200).json({
      success: true,
      message: "Ward updated successfully",
      data: { ward },
    });
  } catch (err) {
    next(err);
  }
};

// ── DELETE WARD (soft) ────────────────────────────────────

export const deleteWard = async (req, res, next) => {
  try {
    await WardService.deleteWard(req.params.id);

    res.status(200).json({
      success: true,
      message: "Ward deactivated successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ── ASSIGN CONTRACTOR ─────────────────────────────────────

export const assignContractor = async (req, res, next) => {
  try {
    const { contractorId } = req.body;

    if (!contractorId) {
      return res.status(400).json({
        success: false,
        message: "contractorId is required",
      });
    }

    const data = await WardService.assignContractor(
      req.params.id,
      contractorId,
    );

    res.status(201).json({
      success: true,
      message: "Contractor assigned to ward successfully",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── REMOVE CONTRACTOR ─────────────────────────────────────

export const removeContractor = async (req, res, next) => {
  try {
    await WardService.removeContractor(req.params.id, req.params.contractorId);

    res.status(200).json({
      success: true,
      message: "Contractor removed from ward successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ── GET WARD CONTRACTORS ──────────────────────────────────

export const getWardContractors = async (req, res, next) => {
  try {
    const contractors = await WardService.getWardContractors(req.params.id);

    res.status(200).json({
      success: true,
      data: { contractors },
    });
  } catch (err) {
    next(err);
  }
};

// ── GET WARD STATS ────────────────────────────────────────

export const getWardStats = async (req, res, next) => {
  try {
    const stats = await WardService.getWardStats(req.params.id);

    res.status(200).json({
      success: true,
      data: { stats },
    });
  } catch (err) {
    next(err);
  }
};
