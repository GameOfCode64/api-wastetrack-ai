import bcrypt from "bcryptjs";
import prisma from "../../config/db.js";
import cloudinary from "../../config/cloudinary.js";
import { sanitizeUser } from "../auth/auth.service.js";

// ── Helpers ────────────────────────────────────────────────

// Upload image buffer to Cloudinary
const uploadToCloudinary = (buffer, folder, publicId) => {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        overwrite: true,
        transformation: [
          { width: 400, height: 400, crop: "fill", gravity: "face" },
          { quality: "auto", fetch_format: "auto" },
        ],
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      },
    );
    stream.end(buffer);
  });
};

// Delete image from Cloudinary
const deleteFromCloudinary = async (publicId) => {
  if (!publicId) return;
  await cloudinary.uploader.destroy(publicId);
};

// Extract Cloudinary public_id from URL
const extractPublicId = (url) => {
  if (!url) return null;
  const parts = url.split("/");
  const fileWithExt = parts[parts.length - 1];
  const file = fileWithExt.split(".")[0];
  const folder = parts[parts.length - 2];
  return `${folder}/${file}`;
};

// Get role profile with all relevant data
const getRoleData = async (userId, role) => {
  switch (role) {
    case "CITIZEN":
      return prisma.citizen.findUnique({
        where: { userId },
        include: {
          _count: {
            select: { complaints: true },
          },
        },
      });

    case "DRIVER":
      return prisma.driver.findUnique({
        where: { userId },
        include: {
          truck: {
            include: { contractor: true },
          },
        },
      });

    case "MONITOR":
      return prisma.monitor.findUnique({
        where: { userId },
        include: { ward: true },
      });

    case "CONTRACTOR":
      return prisma.contractorUser.findUnique({
        where: { userId },
        include: {
          contractor: {
            include: {
              _count: {
                select: { trucks: true, complaints: true },
              },
            },
          },
        },
      });

    default:
      return null;
  }
};

// ── GET PROFILE ───────────────────────────────────────────

export const getProfile = async (userId, role) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  const profile = await getRoleData(userId, role);

  return { user: sanitizeUser(user), profile };
};

// ── UPDATE PROFILE ────────────────────────────────────────

export const updateProfile = async (userId, role, data) => {
  const { name, phone, licenseNo, wardId } = data;

  // Check phone uniqueness if being updated
  if (phone) {
    const existing = await prisma.user.findFirst({
      where: { phone, NOT: { id: userId } },
    });
    if (existing) {
      const err = new Error("Phone number already in use by another account");
      err.statusCode = 409;
      throw err;
    }
  }

  // Update base user fields
  const updateData = {};
  if (name) updateData.name = name;
  if (phone) updateData.phone = phone;

  const user = await prisma.user.update({
    where: { id: userId },
    data: updateData,
  });

  // Update role-specific fields
  if (role === "DRIVER" && licenseNo) {
    await prisma.driver.update({
      where: { userId },
      data: { licenseNo },
    });
  }

  if (role === "MONITOR" && wardId) {
    // Verify ward exists
    const ward = await prisma.ward.findUnique({ where: { id: wardId } });
    if (!ward) {
      const err = new Error("Ward not found");
      err.statusCode = 404;
      throw err;
    }
    await prisma.monitor.update({
      where: { userId },
      data: { wardId },
    });
  }

  const profile = await getRoleData(userId, role);

  return { user: sanitizeUser(user), profile };
};

// ── UPLOAD AVATAR ─────────────────────────────────────────

export const uploadAvatar = async (userId, fileBuffer) => {
  if (!fileBuffer) {
    const err = new Error("No image file provided");
    err.statusCode = 400;
    throw err;
  }

  // Get current avatar to delete old one
  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { avatar: true },
  });

  // Delete old avatar from Cloudinary if exists
  if (currentUser?.avatar) {
    const oldPublicId = extractPublicId(currentUser.avatar);
    await deleteFromCloudinary(oldPublicId);
  }

  // Upload new avatar
  const result = await uploadToCloudinary(
    fileBuffer,
    "wastetrack/avatars",
    `avatar_${userId}`,
  );

  // Save URL to DB
  const user = await prisma.user.update({
    where: { id: userId },
    data: { avatar: result.secure_url },
  });

  return { avatarUrl: user.avatar };
};

// ── DELETE AVATAR ─────────────────────────────────────────

export const deleteAvatar = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { avatar: true },
  });

  if (!user?.avatar) {
    const err = new Error("No avatar to delete");
    err.statusCode = 400;
    throw err;
  }

  const publicId = extractPublicId(user.avatar);
  await deleteFromCloudinary(publicId);

  await prisma.user.update({
    where: { id: userId },
    data: { avatar: null },
  });
};

// ── CHANGE PASSWORD ───────────────────────────────────────

export const changePassword = async (
  userId,
  { currentPassword, newPassword },
) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });

  // Verify current password
  const isMatch = await bcrypt.compare(currentPassword, user.password);
  if (!isMatch) {
    const err = new Error("Current password is incorrect");
    err.statusCode = 400;
    throw err;
  }

  const hashedPassword = await bcrypt.hash(newPassword, 12);

  await prisma.user.update({
    where: { id: userId },
    data: { password: hashedPassword },
  });
};

// ── GET ALL USERS (Monitor only) ──────────────────────────

export const getAllUsers = async ({ role, isActive, search, page, limit }) => {
  const skip = (page - 1) * limit;

  const where = {};

  if (role) where.role = role;
  if (isActive !== undefined) where.isActive = isActive;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { phone: { contains: search } },
    ];
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        avatar: true,
        isActive: true,
        createdAt: true,
      },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    users,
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

// ── GET USER BY ID (Monitor only) ─────────────────────────

export const getUserById = async (id) => {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      avatar: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      citizen: {
        include: {
          _count: { select: { complaints: true } },
        },
      },
      driver: {
        include: { truck: true },
      },
      monitor: {
        include: { ward: true },
      },
    },
  });

  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  return user;
};

// ── DEACTIVATE USER ───────────────────────────────────────

export const deactivateUser = async (targetId, requesterId) => {
  if (targetId === requesterId) {
    const err = new Error("You cannot deactivate your own account");
    err.statusCode = 400;
    throw err;
  }

  const user = await prisma.user.findUnique({ where: { id: targetId } });

  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  if (!user.isActive) {
    const err = new Error("User is already deactivated");
    err.statusCode = 400;
    throw err;
  }

  await prisma.user.update({
    where: { id: targetId },
    data: { isActive: false },
  });
};

// ── ACTIVATE USER ─────────────────────────────────────────

export const activateUser = async (targetId) => {
  const user = await prisma.user.findUnique({ where: { id: targetId } });

  if (!user) {
    const err = new Error("User not found");
    err.statusCode = 404;
    throw err;
  }

  if (user.isActive) {
    const err = new Error("User is already active");
    err.statusCode = 400;
    throw err;
  }

  await prisma.user.update({
    where: { id: targetId },
    data: { isActive: true },
  });
};
