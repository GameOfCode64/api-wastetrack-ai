import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../../config/db.js";
import redisClient from "../../config/redis.js";

// ── Token Helpers ──────────────────────────────────────────

export const generateAccessToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
};

export const generateRefreshToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: "30d",
  });
};

// Store refresh token in Redis with 30 day expiry
export const saveRefreshToken = async (userId, token) => {
  await redisClient.set(
    `refresh:${userId}`,
    token,
    { EX: 60 * 60 * 24 * 30 }, // 30 days in seconds
  );
};

// Remove refresh token from Redis on logout
export const deleteRefreshToken = async (userId) => {
  await redisClient.del(`refresh:${userId}`);
};

// ── Strip password from user object ───────────────────────

export const sanitizeUser = (user) => {
  const { password, ...rest } = user;
  return rest;
};

// ── Get role-specific profile ──────────────────────────────

export const getRoleProfile = async (userId, role) => {
  switch (role) {
    case "CITIZEN":
      return prisma.citizen.findUnique({ where: { userId } });
    case "DRIVER":
      return prisma.driver.findUnique({
        where: { userId },
        include: { truck: true },
      });
    case "MONITOR":
      return prisma.monitor.findUnique({
        where: { userId },
        include: { ward: true },
      });
    case "CONTRACTOR":
      return prisma.contractorUser.findUnique({
        where: { userId },
        include: { contractor: true },
      });
    default:
      return null;
  }
};

// ── Update citizen level based on total points ─────────────

export const updateCitizenLevel = async (citizenId, totalPoints) => {
  let level = "NEWCOMER";
  if (totalPoints >= 2000) level = "LEGEND";
  else if (totalPoints >= 1000) level = "CHAMPION";
  else if (totalPoints >= 500) level = "ACTIVIST";
  else if (totalPoints >= 200) level = "REPORTER";

  await prisma.citizen.update({
    where: { id: citizenId },
    data: { level },
  });

  return level;
};

// ── REGISTER ──────────────────────────────────────────────

export const registerUser = async ({
  name,
  email,
  phone,
  password,
  role,
  licenseNo,
}) => {
  // Check duplicate email or phone
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { phone }] },
  });

  if (existing) {
    const field = existing.email === email ? "email" : "phone number";
    const err = new Error(`An account with this ${field} already exists`);
    err.statusCode = 409;
    throw err;
  }

  // Validate driver must provide license number
  if (role === "DRIVER" && !licenseNo) {
    const err = new Error("License number is required for drivers");
    err.statusCode = 400;
    throw err;
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  // Create user + role profile atomically
  const user = await prisma.$transaction(async (tx) => {
    const newUser = await tx.user.create({
      data: { name, email, phone, password: hashedPassword, role },
    });

    if (role === "CITIZEN") {
      await tx.citizen.create({
        data: { userId: newUser.id },
      });
    } else if (role === "DRIVER") {
      await tx.driver.create({
        data: { userId: newUser.id, licenseNo: licenseNo || "" },
      });
    } else if (role === "MONITOR") {
      await tx.monitor.create({
        data: { userId: newUser.id },
      });
    }
    // CONTRACTOR users are linked manually by admin after company is created

    return newUser;
  });

  const accessToken = generateAccessToken(user.id);
  const refreshToken = generateRefreshToken(user.id);
  await saveRefreshToken(user.id, refreshToken);

  const profile = await getRoleProfile(user.id, role);

  return {
    user: sanitizeUser(user),
    profile,
    accessToken,
    refreshToken,
  };
};

// ── LOGIN ─────────────────────────────────────────────────

export const loginUser = async ({ email, password }) => {
  // Find user by email
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    const err = new Error("Invalid email or password");
    err.statusCode = 401;
    throw err;
  }

  if (!user.isActive) {
    const err = new Error(
      "Your account has been deactivated. Contact support.",
    );
    err.statusCode = 403;
    throw err;
  }

  // Check password
  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    const err = new Error("Invalid email or password");
    err.statusCode = 401;
    throw err;
  }

  const accessToken = generateAccessToken(user.id);
  const refreshToken = generateRefreshToken(user.id);
  await saveRefreshToken(user.id, refreshToken);

  const profile = await getRoleProfile(user.id, user.role);

  return {
    user: sanitizeUser(user),
    profile,
    accessToken,
    refreshToken,
  };
};

// ── REFRESH TOKEN ─────────────────────────────────────────

export const refreshAccessToken = async (token) => {
  if (!token) {
    const err = new Error("Refresh token is required");
    err.statusCode = 401;
    throw err;
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
  } catch {
    const err = new Error("Invalid or expired refresh token");
    err.statusCode = 401;
    throw err;
  }

  // Check if refresh token exists in Redis
  const storedToken = await redisClient.get(`refresh:${decoded.id}`);
  if (!storedToken || storedToken !== token) {
    const err = new Error("Refresh token has been revoked");
    err.statusCode = 401;
    throw err;
  }

  // Issue new access token
  const accessToken = generateAccessToken(decoded.id);

  return { accessToken };
};

// ── LOGOUT ────────────────────────────────────────────────

export const logoutUser = async (userId) => {
  await deleteRefreshToken(userId);
};

// ── UPDATE FCM TOKEN ──────────────────────────────────────

export const updateFcmToken = async (userId, fcmToken) => {
  await prisma.user.update({
    where: { id: userId },
    data: { fcmToken },
  });
};
