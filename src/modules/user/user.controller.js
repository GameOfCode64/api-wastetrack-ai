import * as UserService from "./user.service.js";

// ── GET MY PROFILE ────────────────────────────────────────

export const getProfile = async (req, res, next) => {
  try {
    const data = await UserService.getProfile(req.user.id, req.user.role);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── UPDATE MY PROFILE ─────────────────────────────────────

export const updateProfile = async (req, res, next) => {
  try {
    const data = await UserService.updateProfile(
      req.user.id,
      req.user.role,
      req.body,
    );

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── UPLOAD AVATAR ─────────────────────────────────────────

export const uploadAvatar = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload an image file",
      });
    }

    const data = await UserService.uploadAvatar(req.user.id, req.file.buffer);

    res.status(200).json({
      success: true,
      message: "Avatar uploaded successfully",
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── DELETE AVATAR ─────────────────────────────────────────

export const deleteAvatar = async (req, res, next) => {
  try {
    await UserService.deleteAvatar(req.user.id);

    res.status(200).json({
      success: true,
      message: "Avatar removed successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ── CHANGE PASSWORD ───────────────────────────────────────

export const changePassword = async (req, res, next) => {
  try {
    await UserService.changePassword(req.user.id, req.body);

    res.status(200).json({
      success: true,
      message: "Password changed successfully. Please login again.",
    });
  } catch (err) {
    next(err);
  }
};

// ── GET ALL USERS [MONITOR] ───────────────────────────────

export const getAllUsers = async (req, res, next) => {
  try {
    const data = await UserService.getAllUsers(req.query);

    res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    next(err);
  }
};

// ── GET USER BY ID [MONITOR] ──────────────────────────────

export const getUserById = async (req, res, next) => {
  try {
    const user = await UserService.getUserById(req.params.id);

    res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (err) {
    next(err);
  }
};

// ── DEACTIVATE USER [MONITOR] ─────────────────────────────

export const deactivateUser = async (req, res, next) => {
  try {
    await UserService.deactivateUser(req.params.id, req.user.id);

    res.status(200).json({
      success: true,
      message: "User deactivated successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ── ACTIVATE USER [MONITOR] ───────────────────────────────

export const activateUser = async (req, res, next) => {
  try {
    await UserService.activateUser(req.params.id);

    res.status(200).json({
      success: true,
      message: "User activated successfully",
    });
  } catch (err) {
    next(err);
  }
};
