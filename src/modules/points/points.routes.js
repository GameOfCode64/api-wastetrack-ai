import { Router } from "express";
import { auth } from "../../middleware/auth.js";
import { roleCheck } from "../../middleware/roleCheck.js";
import {
  getMyPoints,
  getLeaderboard,
  getRewards,
  redeemReward,
  getMyRedemptions,
  getRedemptionById,
  createReward,
  updateReward,
  deactivateReward,
  getPointHistory,
} from "./points.controller.js";

const router = Router();

// ── Citizen ────────────────────────────────────────────────
router.get("/my", auth, roleCheck("CITIZEN"), getMyPoints);
router.get("/my/history", auth, roleCheck("CITIZEN"), getPointHistory);
router.get("/my/redemptions", auth, roleCheck("CITIZEN"), getMyRedemptions);
router.get(
  "/my/redemptions/:id",
  auth,
  roleCheck("CITIZEN"),
  getRedemptionById,
);
router.post("/redeem/:rewardId", auth, roleCheck("CITIZEN"), redeemReward);

// ── Public (any authenticated) ─────────────────────────────
router.get("/leaderboard", auth, getLeaderboard);
router.get("/rewards", auth, getRewards);

// ── Monitor only ───────────────────────────────────────────
router.post("/rewards", auth, roleCheck("MONITOR"), createReward);
router.patch("/rewards/:id", auth, roleCheck("MONITOR"), updateReward);
router.delete("/rewards/:id", auth, roleCheck("MONITOR"), deactivateReward);

export default router;
