import { randomUUID } from "crypto";
import QRCode from "qrcode";
import prisma from "../../config/db.js";
import redisClient from "../../config/redis.js";
import cloudinary from "../../config/cloudinary.js";

// ============================================================
// CONSTANTS
// ============================================================

const GPS_MATCH_RADIUS_METERS = 50; // Driver must be within 50m of bin
const BIN_CACHE_TTL = 60 * 5;
const NEARBY_CACHE_TTL = 60 * 2;

// Fill level → BinStatus
const getFillStatus = (fillLevel) => {
  if (fillLevel >= 100) return "OVERFLOWING";
  if (fillLevel >= 75) return "FULL";
  if (fillLevel >= 40) return "HALF_FULL";
  return "EMPTY";
};

// ============================================================
// HELPERS
// ============================================================

// Haversine distance between two GPS coordinates — returns metres
const haversineMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371000; // Earth radius in metres
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

// Haversine in KM (for nearby search)
const haversineKm = (lat1, lon1, lat2, lon2) =>
  haversineMeters(lat1, lon1, lat2, lon2) / 1000;

// Generate unique QR string for a bin
const generateQrCode = (binId) =>
  `WASTETRACK:BIN:${binId}:${randomUUID().split("-")[0].toUpperCase()}`;

// Cache keys
const binCacheKey = (id) => `bin:${id}`;
const nearbyCacheKey = (lat, lon, r) =>
  `bins:nearby:${lat.toFixed(3)}:${lon.toFixed(3)}:${r}`;

// Upload photo buffer to Cloudinary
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

// ============================================================
// CREATE BIN
// ============================================================

export const createBin = async ({
  wardId,
  latitude,
  longitude,
  address,
  capacity,
}) => {
  const ward = await prisma.ward.findUnique({ where: { id: wardId } });

  if (!ward)
    throw Object.assign(new Error("Ward not found"), { statusCode: 404 });
  if (!ward.isActive)
    throw Object.assign(new Error("Cannot add bin to inactive ward"), {
      statusCode: 400,
    });

  // Prevent duplicate bins within 5 metres
  const existingBins = await prisma.bin.findMany({
    where: { wardId, isActive: true },
    select: { id: true, latitude: true, longitude: true },
  });

  const tooClose = existingBins.some(
    (b) => haversineMeters(latitude, longitude, b.latitude, b.longitude) < 5,
  );

  if (tooClose)
    throw Object.assign(
      new Error("A bin already exists within 5 metres of this location"),
      { statusCode: 409 },
    );

  // Create bin then patch with generated QR code
  const bin = await prisma.$transaction(async (tx) => {
    const b = await tx.bin.create({
      data: {
        qrCode: "TEMP",
        wardId,
        latitude,
        longitude,
        address,
        capacity: capacity ?? 100,
      },
    });
    return tx.bin.update({
      where: { id: b.id },
      data: { qrCode: generateQrCode(b.id) },
      include: { ward: { select: { id: true, name: true, city: true } } },
    });
  });

  return bin;
};

// ============================================================
// GET ALL BINS
// ============================================================

export const getAllBins = async ({ wardId, status, isActive, page, limit }) => {
  const skip = (page - 1) * limit;
  const where = {};
  if (wardId) where.wardId = wardId;
  if (status) where.status = status;
  if (isActive !== undefined) where.isActive = isActive;

  const [bins, total] = await Promise.all([
    prisma.bin.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ status: "desc" }, { fillLevel: "desc" }],
      include: {
        ward: { select: { id: true, name: true, city: true } },
        _count: { select: { complaints: true, collectionLogs: true } },
      },
    }),
    prisma.bin.count({ where }),
  ]);

  return {
    bins,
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

// ============================================================
// GET BIN BY ID (with Redis cache)
// ============================================================

export const getBinById = async (id) => {
  const cached = await redisClient.get(binCacheKey(id));
  if (cached) return JSON.parse(cached);

  const bin = await prisma.bin.findUnique({
    where: { id },
    include: {
      ward: { select: { id: true, name: true, city: true, state: true } },
      _count: { select: { complaints: true, collectionLogs: true } },
    },
  });

  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });

  await redisClient.set(binCacheKey(id), JSON.stringify(bin), {
    EX: BIN_CACHE_TTL,
  });
  return bin;
};

// ============================================================
// UPDATE BIN
// ============================================================

export const updateBin = async (id, data) => {
  const bin = await prisma.bin.findUnique({ where: { id } });
  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });

  if (data.wardId) {
    const ward = await prisma.ward.findUnique({ where: { id: data.wardId } });
    if (!ward)
      throw Object.assign(new Error("Ward not found"), { statusCode: 404 });
  }

  const updated = await prisma.bin.update({
    where: { id },
    data,
    include: { ward: { select: { id: true, name: true, city: true } } },
  });

  await redisClient.del(binCacheKey(id));
  return updated;
};

// ============================================================
// DEACTIVATE BIN
// ============================================================

export const deactivateBin = async (id) => {
  const bin = await prisma.bin.findUnique({ where: { id } });
  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });
  if (!bin.isActive)
    throw Object.assign(new Error("Bin already inactive"), { statusCode: 400 });

  await prisma.bin.update({ where: { id }, data: { isActive: false } });
  await redisClient.del(binCacheKey(id));
};

// ============================================================
// IOT SENSOR: UPDATE FILL LEVEL
// Called automatically by ultrasonic sensor every N minutes
// ============================================================

export const sensorFillUpdate = async ({
  qrCode,
  fillLevel,
  latitude,
  longitude,
  batteryLevel,
  sensorId,
}) => {
  // Find bin by QR code
  const bin = await prisma.bin.findUnique({ where: { qrCode } });

  if (!bin)
    throw Object.assign(new Error("No bin found for this QR code"), {
      statusCode: 404,
    });

  if (!bin.isActive)
    throw Object.assign(new Error("Bin is inactive"), { statusCode: 400 });

  const newStatus = getFillStatus(fillLevel);
  const prevStatus = bin.status;

  // Update bin fill level + log it
  await prisma.$transaction([
    prisma.bin.update({
      where: { id: bin.id },
      data: { fillLevel, status: newStatus },
    }),
    prisma.binFillLog.create({
      data: {
        binId: bin.id,
        fillLevel,
        status: newStatus,
      },
    }),
  ]);

  // Invalidate Redis cache for this bin
  await redisClient.del(binCacheKey(bin.id));

  // Publish live update to monitor dashboard via Redis pub/sub
  await redisClient.publish(
    "bin:fillUpdate",
    JSON.stringify({
      binId: bin.id,
      wardId: bin.wardId,
      fillLevel,
      status: newStatus,
      prevStatus,
      address: bin.address,
      latitude: bin.latitude,
      longitude: bin.longitude,
      updatedAt: new Date(),
    }),
  );

  return {
    binId: bin.id,
    fillLevel,
    status: newStatus,
    prevStatus,
    isAlert: newStatus === "OVERFLOWING" || newStatus === "FULL",
  };
};

// ============================================================
// STEP 1 — DRIVER SCANS QR CODE
// Verify QR is valid + GPS proximity check
// ============================================================

export const verifyQrCode = async ({ qrCode, latitude, longitude }) => {
  // Find bin by QR code
  const bin = await prisma.bin.findUnique({
    where: { qrCode },
    include: { ward: { select: { id: true, name: true, city: true } } },
  });

  if (!bin)
    throw Object.assign(new Error("Invalid QR code — bin not found"), {
      statusCode: 404,
    });

  if (!bin.isActive)
    throw Object.assign(
      new Error("This bin is inactive and cannot be collected"),
      { statusCode: 400 },
    );

  // ── GPS proximity check ──────────────────────────────────
  const distanceMeters = haversineMeters(
    latitude,
    longitude,
    bin.latitude,
    bin.longitude,
  );

  if (distanceMeters > GPS_MATCH_RADIUS_METERS) {
    throw Object.assign(
      new Error(
        `GPS mismatch — you are ${Math.round(distanceMeters)}m from this bin. ` +
          `You must be within ${GPS_MATCH_RADIUS_METERS}m to collect.`,
      ),
      {
        statusCode: 400,
        code: "GPS_MISMATCH",
        distanceMeters: Math.round(distanceMeters),
      },
    );
  }

  // Return bin info so driver app can confirm before taking photo
  return {
    bin: {
      id: bin.id,
      address: bin.address,
      fillLevel: bin.fillLevel,
      status: bin.status,
      ward: bin.ward,
    },
    gps: {
      distanceMeters: Math.round(distanceMeters),
      withinRange: true,
    },
    message: `QR verified ✅ You are ${Math.round(distanceMeters)}m from the bin. Please take a photo and submit.`,
  };
};

// ============================================================
// STEP 2 — DRIVER SUBMITS PHOTO + GPS → MARK COLLECTED
// Full verification: GPS + photo + QR → CollectionLog
// ============================================================

export const scanAndCollect = async ({
  binId,
  driverId,
  truckId,
  latitude,
  longitude,
  gpsAccuracy,
  photoBuffer,
}) => {
  // ── Fetch bin ────────────────────────────────────────────
  const bin = await prisma.bin.findUnique({ where: { id: binId } });

  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });
  if (!bin.isActive)
    throw Object.assign(new Error("Bin is inactive"), { statusCode: 400 });

  // ── Re-verify GPS at submission time ─────────────────────
  const distanceMeters = haversineMeters(
    latitude,
    longitude,
    bin.latitude,
    bin.longitude,
  );

  if (distanceMeters > GPS_MATCH_RADIUS_METERS) {
    throw Object.assign(
      new Error(
        `GPS mismatch — you are ${Math.round(distanceMeters)}m from this bin. ` +
          `Collection rejected.`,
      ),
      {
        statusCode: 400,
        code: "GPS_MISMATCH",
        distanceMeters: Math.round(distanceMeters),
      },
    );
  }

  // ── Photo is mandatory ───────────────────────────────────
  if (!photoBuffer) {
    throw Object.assign(new Error("Photo is required to complete collection"), {
      statusCode: 400,
    });
  }

  // ── Fetch driver + truck ─────────────────────────────────
  const driver = await prisma.driver.findUnique({
    where: { id: driverId },
    include: { truck: true },
  });

  if (!driver)
    throw Object.assign(new Error("Driver not found"), { statusCode: 404 });
  if (!driver.truck)
    throw Object.assign(new Error("No truck assigned to this driver"), {
      statusCode: 400,
    });

  // ── Upload photo to Cloudinary ───────────────────────────
  const photoResult = await uploadPhoto(
    photoBuffer,
    "wastetrack/collections",
    `collect_${binId}_${Date.now()}`,
  );

  // ── Run all DB updates in one transaction ─────────────────
  const [collectionLog] = await prisma.$transaction([
    // 1. Create collection log
    prisma.collectionLog.create({
      data: {
        truckId: driver.truck.id,
        driverId,
        binId,
        photoUrl: photoResult.secure_url,
        latitude,
        longitude,
        gpsAccuracy: gpsAccuracy ?? null,
        isVerified: true,
      },
    }),

    // 2. Reset bin — empty + update lastCollected
    prisma.bin.update({
      where: { id: binId },
      data: {
        fillLevel: 0,
        status: "EMPTY",
        lastCollected: new Date(),
      },
    }),

    // 3. Log fill level reset
    prisma.binFillLog.create({
      data: { binId, fillLevel: 0, status: "EMPTY" },
    }),
  ]);

  // ── Invalidate cache ─────────────────────────────────────
  await redisClient.del(binCacheKey(binId));

  // ── Publish live update to monitor dashboard ──────────────
  await redisClient.publish(
    "bin:collected",
    JSON.stringify({
      binId,
      wardId: bin.wardId,
      driverId,
      truckId: driver.truck.id,
      address: bin.address,
      collectedAt: new Date(),
    }),
  );

  return {
    success: true,
    collectionLog: {
      id: collectionLog.id,
      binId,
      photoUrl: photoResult.secure_url,
      latitude,
      longitude,
      collectedAt: collectionLog.collectedAt,
    },
    bin: {
      id: binId,
      address: bin.address,
      fillLevel: 0,
      status: "EMPTY",
    },
    message: "Collection recorded successfully ✅",
  };
};

// ============================================================
// GET NEARBY BINS
// ============================================================

export const getNearbyBins = async ({
  latitude,
  longitude,
  radius,
  status,
}) => {
  if (!status) {
    const cacheKey = nearbyCacheKey(latitude, longitude, radius);
    const cached = await redisClient.get(cacheKey);
    if (cached) return JSON.parse(cached);
  }

  // Bounding box pre-filter
  const latDelta = radius / 111;
  const lonDelta = radius / (111 * Math.cos((latitude * Math.PI) / 180));

  const where = {
    isActive: true,
    latitude: { gte: latitude - latDelta, lte: latitude + latDelta },
    longitude: { gte: longitude - lonDelta, lte: longitude + lonDelta },
  };
  if (status) where.status = status;

  const bins = await prisma.bin.findMany({
    where,
    include: { ward: { select: { id: true, name: true, city: true } } },
  });

  // Precise haversine filter + attach distance
  const result = bins
    .map((bin) => ({
      ...bin,
      distanceKm: parseFloat(
        haversineKm(latitude, longitude, bin.latitude, bin.longitude).toFixed(
          3,
        ),
      ),
    }))
    .filter((bin) => bin.distanceKm <= radius)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (!status) {
    const cacheKey = nearbyCacheKey(latitude, longitude, radius);
    await redisClient.set(cacheKey, JSON.stringify(result), {
      EX: NEARBY_CACHE_TTL,
    });
  }

  return result;
};

// ============================================================
// GET BIN HISTORY
// ============================================================

export const getBinHistory = async (id, { page, limit }) => {
  const bin = await prisma.bin.findUnique({ where: { id } });
  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });

  const skip = (page - 1) * limit;

  const [collections, fillLogs, complaints, total] = await Promise.all([
    prisma.collectionLog.findMany({
      where: { binId: id },
      skip,
      take: limit,
      orderBy: { collectedAt: "desc" },
      include: {
        driver: { include: { user: { select: { name: true } } } },
      },
    }),
    prisma.binFillLog.findMany({
      where: { binId: id },
      orderBy: { recordedAt: "desc" },
      take: 30,
      select: { fillLevel: true, status: true, recordedAt: true },
    }),
    prisma.complaint.findMany({
      where: { binId: id },
      take: 10,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        ticketNo: true,
        issueType: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.collectionLog.count({ where: { binId: id } }),
  ]);

  return {
    bin: {
      id: bin.id,
      address: bin.address,
      status: bin.status,
      fillLevel: bin.fillLevel,
      lastCollected: bin.lastCollected,
    },
    collections,
    fillLogs,
    complaints,
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

// ============================================================
// GET BIN QR CODE IMAGE
// ============================================================

export const getBinQrCode = async (id) => {
  const bin = await prisma.bin.findUnique({
    where: { id },
    select: { id: true, qrCode: true, address: true, isActive: true },
  });

  if (!bin)
    throw Object.assign(new Error("Bin not found"), { statusCode: 404 });
  if (!bin.isActive)
    throw Object.assign(new Error("Bin inactive"), { statusCode: 400 });

  const qrCodeDataUrl = await QRCode.toDataURL(bin.qrCode, {
    width: 300,
    margin: 2,
    color: { dark: "#1A5276", light: "#FFFFFF" },
  });

  return {
    binId: bin.id,
    qrCode: bin.qrCode,
    address: bin.address,
    qrCodeImage: qrCodeDataUrl,
  };
};

// ============================================================
// GET BINS BY WARD
// ============================================================

export const getBinsByWard = async (wardId, { status, isActive }) => {
  const ward = await prisma.ward.findUnique({ where: { id: wardId } });
  if (!ward)
    throw Object.assign(new Error("Ward not found"), { statusCode: 404 });

  const where = { wardId };
  if (status) where.status = status;
  if (isActive !== undefined) where.isActive = isActive;

  const bins = await prisma.bin.findMany({
    where,
    orderBy: [{ status: "desc" }, { fillLevel: "desc" }],
    include: { _count: { select: { complaints: true } } },
  });

  const summary = {
    total: bins.length,
    empty: bins.filter((b) => b.status === "EMPTY").length,
    halfFull: bins.filter((b) => b.status === "HALF_FULL").length,
    full: bins.filter((b) => b.status === "FULL").length,
    overflowing: bins.filter((b) => b.status === "OVERFLOWING").length,
    damaged: bins.filter((b) => b.status === "DAMAGED").length,
  };

  return {
    ward: { id: ward.id, name: ward.name, city: ward.city },
    bins,
    summary,
  };
};
