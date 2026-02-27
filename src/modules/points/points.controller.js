import * as PointsService from "./points.service.js";
import {
  validateLeaderboard,
  validateHistory,
  validateRewardsQuery,
  validateCreateReward,
  validateUpdateReward,
} from "./points.validator.js";
import { z } from "zod";

// ── GET MY POINTS SUMMARY [CITIZEN] ───────────────────────

export const getMyPoints = async (req, res, next) => {
  try {
    const data = await PointsService.getMyPoints(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET POINT HISTORY [CITIZEN] ───────────────────────────

export const getPointHistory = async (req, res, next) => {
  try {
    const schema = z.object({
      page: z.string().transform(Number).default("1"),
      limit: z.string().transform(Number).default("10"),
    });
    const query = schema.parse(req.query);
    const data = await PointsService.getPointHistory(req.user.id, query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET LEADERBOARD [ALL] ─────────────────────────────────

export const getLeaderboard = async (req, res, next) => {
  try {
    const schema = z.object({
      wardId: z.string().uuid().optional(),
      limit: z.string().transform(Number).default("10"),
    });
    const query = schema.parse(req.query);
    const data = await PointsService.getLeaderboard(query);
    res.status(200).json({ success: true, data: { leaderboard: data } });
  } catch (err) {
    next(err);
  }
};

// ── GET REWARDS CATALOG [ALL] ─────────────────────────────

export const getRewards = async (req, res, next) => {
  try {
    const schema = z.object({
      category: z
        .enum([
          "transport",
          "shopping",
          "certificate",
          "food",
          "entertainment",
          "other",
        ])
        .optional(),
      page: z.string().transform(Number).default("1"),
      limit: z.string().transform(Number).default("10"),
    });
    const query = schema.parse(req.query);
    const data = await PointsService.getRewards(query, req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── REDEEM REWARD [CITIZEN] ───────────────────────────────

export const redeemReward = async (req, res, next) => {
  try {
    const data = await PointsService.redeemReward(
      req.user.id,
      req.params.rewardId,
    );
    res.status(200).json({
      success: true,
      message: data.message,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── GET MY REDEMPTIONS [CITIZEN] ──────────────────────────

export const getMyRedemptions = async (req, res, next) => {
  try {
    const schema = z.object({
      page: z.string().transform(Number).default("1"),
      limit: z.string().transform(Number).default("10"),
    });
    const query = schema.parse(req.query);
    const data = await PointsService.getMyRedemptions(req.user.id, query);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

// ── GET REDEMPTION BY ID [CITIZEN] ────────────────────────

export const getRedemptionById = async (req, res, next) => {
  try {
    const redemption = await PointsService.getRedemptionById(
      req.params.id,
      req.user.id,
    );
    res.status(200).json({ success: true, data: { redemption } });
  } catch (err) {
    next(err);
  }
};

// ── CREATE REWARD [MONITOR] ───────────────────────────────

export const createReward = async (req, res, next) => {
  try {
    const result = validateCreateReward;
    const reward = await PointsService.createReward(req.body);
    res.status(201).json({
      success: true,
      message: "Reward created successfully",
      data: { reward },
    });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE REWARD [MONITOR] ───────────────────────────────

export const updateReward = async (req, res, next) => {
  try {
    const reward = await PointsService.updateReward(req.params.id, req.body);
    res.status(200).json({
      success: true,
      message: "Reward updated successfully",
      data: { reward },
    });
  } catch (err) {
    next(err);
  }
};

// ── DEACTIVATE REWARD [MONITOR] ───────────────────────────

export const deactivateReward = async (req, res, next) => {
  try {
    await PointsService.deactivateReward(req.params.id);
    res
      .status(200)
      .json({ success: true, message: "Reward deactivated successfully" });
  } catch (err) {
    next(err);
  }
};
