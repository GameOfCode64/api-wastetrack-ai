import prisma from "../../config/db.js";

// ── Helpers ────────────────────────────────────────────────

// Default empty GeoJSON polygon if not provided
const defaultBoundaries = {
  type: "Polygon",
  coordinates: [[]],
};

// Build ward select object for list queries (lightweight)
const wardListSelect = {
  id: true,
  name: true,
  city: true,
  state: true,
  isActive: true,
  createdAt: true,
  _count: {
    select: {
      bins: true,
      monitors: true,
      contractors: true,
    },
  },
};

// ── CREATE WARD ───────────────────────────────────────────

export const createWard = async ({ name, city, state, boundaries }) => {
  // Check for duplicate ward name in same city
  const existing = await prisma.ward.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      city: { equals: city, mode: "insensitive" },
    },
  });

  if (existing) {
    const err = new Error(`Ward "${name}" already exists in ${city}`);
    err.statusCode = 409;
    throw err;
  }

  const ward = await prisma.ward.create({
    data: {
      name,
      city,
      state,
      boundaries: boundaries ?? defaultBoundaries,
    },
  });

  return ward;
};

// ── GET ALL WARDS ─────────────────────────────────────────

export const getAllWards = async ({
  city,
  state,
  isActive,
  search,
  page,
  limit,
}) => {
  const skip = (page - 1) * limit;

  // Build where clause dynamically
  const where = {};

  if (city) where.city = { equals: city, mode: "insensitive" };
  if (state) where.state = { equals: state, mode: "insensitive" };

  if (isActive !== undefined) where.isActive = isActive;

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { city: { contains: search, mode: "insensitive" } },
      { state: { contains: search, mode: "insensitive" } },
    ];
  }

  const [wards, total] = await Promise.all([
    prisma.ward.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ city: "asc" }, { name: "asc" }],
      select: wardListSelect,
    }),
    prisma.ward.count({ where }),
  ]);

  return {
    wards,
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

// ── GET WARD BY ID ────────────────────────────────────────

export const getWardById = async (id) => {
  const ward = await prisma.ward.findUnique({
    where: { id },
    include: {
      monitors: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true,
            },
          },
        },
      },
      contractors: {
        include: {
          contractor: {
            select: {
              id: true,
              companyName: true,
              contactPerson: true,
              phone: true,
              score: true,
              isActive: true,
            },
          },
        },
      },
      _count: {
        select: { bins: true, monitors: true, contractors: true, routes: true },
      },
    },
  });

  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  return ward;
};

// ── UPDATE WARD ───────────────────────────────────────────

export const updateWard = async (id, data) => {
  // Check ward exists
  const ward = await prisma.ward.findUnique({ where: { id } });
  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  // If renaming, check for duplicate in same city
  if (data.name) {
    const cityToCheck = data.city ?? ward.city;
    const duplicate = await prisma.ward.findFirst({
      where: {
        name: { equals: data.name, mode: "insensitive" },
        city: { equals: cityToCheck, mode: "insensitive" },
        NOT: { id },
      },
    });

    if (duplicate) {
      const err = new Error(
        `Ward "${data.name}" already exists in ${cityToCheck}`,
      );
      err.statusCode = 409;
      throw err;
    }
  }

  const updated = await prisma.ward.update({
    where: { id },
    data,
  });

  return updated;
};

// ── DELETE WARD ───────────────────────────────────────────

export const deleteWard = async (id) => {
  const ward = await prisma.ward.findUnique({
    where: { id },
    include: {
      _count: { select: { bins: true, contractors: true } },
    },
  });

  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  // Block deletion if ward has active bins
  if (ward._count.bins > 0) {
    const err = new Error(
      `Cannot delete ward — it has ${ward._count.bins} bin(s) assigned. Remove bins first.`,
    );
    err.statusCode = 400;
    throw err;
  }

  // Soft delete — just deactivate instead of hard delete
  await prisma.ward.update({
    where: { id },
    data: { isActive: false },
  });
};

// ── ASSIGN CONTRACTOR TO WARD ─────────────────────────────

export const assignContractor = async (wardId, contractorId) => {
  // Check ward exists and is active
  const ward = await prisma.ward.findUnique({ where: { id: wardId } });
  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  if (!ward.isActive) {
    const err = new Error("Cannot assign contractor to an inactive ward");
    err.statusCode = 400;
    throw err;
  }

  // Check contractor exists and is active
  const contractor = await prisma.contractor.findUnique({
    where: { id: contractorId },
  });

  if (!contractor) {
    const err = new Error("Contractor not found");
    err.statusCode = 404;
    throw err;
  }

  if (!contractor.isActive) {
    const err = new Error("Cannot assign an inactive contractor to a ward");
    err.statusCode = 400;
    throw err;
  }

  // Check if already assigned
  const existing = await prisma.contractorWard.findUnique({
    where: { contractorId_wardId: { contractorId, wardId } },
  });

  if (existing) {
    const err = new Error("Contractor is already assigned to this ward");
    err.statusCode = 409;
    throw err;
  }

  await prisma.contractorWard.create({
    data: { wardId, contractorId },
  });

  return { wardId, contractorId, assignedAt: new Date() };
};

// ── REMOVE CONTRACTOR FROM WARD ───────────────────────────

export const removeContractor = async (wardId, contractorId) => {
  const existing = await prisma.contractorWard.findUnique({
    where: { contractorId_wardId: { contractorId, wardId } },
  });

  if (!existing) {
    const err = new Error("Contractor is not assigned to this ward");
    err.statusCode = 404;
    throw err;
  }

  await prisma.contractorWard.delete({
    where: { contractorId_wardId: { contractorId, wardId } },
  });
};

// ── GET WARD CONTRACTORS ──────────────────────────────────

export const getWardContractors = async (wardId) => {
  const ward = await prisma.ward.findUnique({ where: { id: wardId } });

  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  const contractorWards = await prisma.contractorWard.findMany({
    where: { wardId },
    include: {
      contractor: {
        include: {
          _count: {
            select: { trucks: true, complaints: true },
          },
        },
      },
    },
    orderBy: { assignedAt: "desc" },
  });

  return contractorWards.map((cw) => ({
    ...cw.contractor,
    assignedAt: cw.assignedAt,
  }));
};

// ── GET WARD STATS ────────────────────────────────────────

export const getWardStats = async (wardId) => {
  const ward = await prisma.ward.findUnique({ where: { id: wardId } });

  if (!ward) {
    const err = new Error("Ward not found");
    err.statusCode = 404;
    throw err;
  }

  // Run all stat queries in parallel for speed
  const [
    totalBins,
    binsByStatus,
    totalComplaints,
    complaintsByStatus,
    activeContractors,
    activeDrivers,
    todayCollections,
    openComplaints,
  ] = await Promise.all([
    // Total bins in ward
    prisma.bin.count({ where: { wardId } }),

    // Bins grouped by status
    prisma.bin.groupBy({
      by: ["status"],
      where: { wardId },
      _count: { status: true },
    }),

    // Total complaints in ward
    prisma.complaint.count({
      where: { bin: { wardId } },
    }),

    // Complaints grouped by status
    prisma.complaint.groupBy({
      by: ["status"],
      where: { bin: { wardId } },
      _count: { status: true },
    }),

    // Active contractors in ward
    prisma.contractorWard.count({
      where: { wardId, contractor: { isActive: true } },
    }),

    // Active drivers (trucks assigned to contractors of this ward)
    prisma.driver.count({
      where: {
        isOnDuty: true,
        truck: {
          contractor: {
            wards: { some: { wardId } },
          },
        },
      },
    }),

    // Today's collections in ward
    prisma.collectionLog.count({
      where: {
        bin: { wardId },
        collectedAt: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
        },
      },
    }),

    // Open complaints (needs attention)
    prisma.complaint.count({
      where: {
        bin: { wardId },
        status: { in: ["OPEN", "PENDING_REVIEW"] },
      },
    }),
  ]);

  // Format bins by status into a cleaner object
  const binsStatusMap = binsByStatus.reduce((acc, item) => {
    acc[item.status] = item._count.status;
    return acc;
  }, {});

  const complaintsStatusMap = complaintsByStatus.reduce((acc, item) => {
    acc[item.status] = item._count.status;
    return acc;
  }, {});

  return {
    ward: { id: ward.id, name: ward.name, city: ward.city, state: ward.state },
    bins: {
      total: totalBins,
      byStatus: binsStatusMap,
    },
    complaints: {
      total: totalComplaints,
      open: openComplaints,
      byStatus: complaintsStatusMap,
    },
    operations: {
      activeContractors,
      activeDrivers,
      todayCollections,
    },
  };
};
