import {
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  updateFcmToken,
  getRoleProfile,
} from "./auth.service.js";

// ── REGISTER ──────────────────────────────────────────────

export const register = async (req, res, next) => {
  try {
    const data = await registerUser(req.body);

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── LOGIN ─────────────────────────────────────────────────

export const login = async (req, res, next) => {
  try {
    const data = await loginUser(req.body);

    res.status(200).json({
      success: true,
      message: "Login successful",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── GET ME ────────────────────────────────────────────────

export const getMe = async (req, res, next) => {
  try {
    const { password, ...user } = req.user;

    // Fetch role-specific profile
    const profile = await getRoleProfile(user.id, user.role);

    res.status(200).json({
      success: true,
      data: { user, profile },
    });
  } catch (err) {
    next(err);
  }
};

// ── REFRESH TOKEN ─────────────────────────────────────────

export const refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    const data = await refreshAccessToken(refreshToken);

    res.status(200).json({
      success: true,
      message: "Token refreshed",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── LOGOUT ────────────────────────────────────────────────

export const logout = async (req, res, next) => {
  try {
    await logoutUser(req.user.id);

    res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE FCM TOKEN ──────────────────────────────────────

export const updateFcmTokenController = async (req, res, next) => {
  try {
    const { fcmToken } = req.body;

    if (!fcmToken) {
      return res.status(400).json({
        success: false,
        message: "fcmToken is required",
      });
    }

    await updateFcmToken(req.user.id, fcmToken);

    res.status(200).json({
      success: true,
      message: "FCM token updated successfully",
    });
  } catch (err) {
    next(err);
  }
};
