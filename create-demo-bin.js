/**
 * create-demo-bin.js
 * ─────────────────────────────────────────────────────────────
 * Creates a demo ward + bin from scratch for sensor testing.
 * Run once, then copy the IDs into bin-sensor-bridge.js
 *
 * Usage:
 *   node create-demo-bin.js
 * ─────────────────────────────────────────────────────────────
 */

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "crypto";

const prisma = new PrismaClient();

async function main() {
  console.log("🚀 Creating demo ward + bin...\n");

  // ── Step 1: Create Ward ──────────────────────────────────

  const ward = await prisma.ward.create({
    data: {
      name: "Selaqui Ward",
      city: "Dehradun",
      state: "Uttarakhand",
      isActive: true,
      boundaries: {
        type: "Polygon",
        coordinates: [
          [
            [78.0222, 30.3065],
            [78.0422, 30.3065],
            [78.0422, 30.3265],
            [78.0222, 30.3265],
            [78.0222, 30.3065],
          ],
        ],
      },
    },
  });

  console.log(`✅  Ward created`);
  console.log(`    ID   : ${ward.id}`);
  console.log(`    Name : ${ward.name}, ${ward.city}\n`);

  // ── Step 2: Create Bin ───────────────────────────────────

  const bin = await prisma.$transaction(async (tx) => {
    const b = await tx.bin.create({
      data: {
        qrCode: "TEMP",
        wardId: ward.id,
        latitude: 30.3165,
        longitude: 78.0322,
        address: "Demo Bin — Sensor Test, Selaqui Ward, Dehradun",
        capacity: 100,
        fillLevel: 0,
        status: "EMPTY",
        isActive: true,
      },
    });

    return tx.bin.update({
      where: { id: b.id },
      data: {
        qrCode: `WASTETRACK:BIN:${b.id}:${randomUUID().split("-")[0].toUpperCase()}`,
      },
    });
  });

  console.log(`✅  Bin created`);

  // ── Step 3: Print everything ─────────────────────────────

  console.log(`
${"━".repeat(56)}
  WARD
  ID       : ${ward.id}
  Name     : ${ward.name}, ${ward.city}, ${ward.state}

  BIN
  ID       : ${bin.id}
  QR Code  : ${bin.qrCode}
  Address  : ${bin.address}
  Fill     : ${bin.fillLevel}%
  Status   : ${bin.status}
${"━".repeat(56)}

📋  Copy these into bin-sensor-bridge.js CONFIG:

  BIN_ID:      "${bin.id}",
  BIN_QR_CODE: "${bin.qrCode}",

📋  Verify in Prisma Studio:

  npx prisma studio
`);
}

main()
  .catch((err) => {
    console.error("✗ Error:", err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

// test
