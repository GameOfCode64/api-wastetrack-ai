import * as tf from "@tensorflow/tfjs";
import sharp from "sharp";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_DIR = path.join(__dirname, "../../model/garbage-model");
const MODEL_PATH = path.join(MODEL_DIR, "model.json");
const METADATA_PATH = path.join(MODEL_DIR, "metadata.json");

/* ============================================================
   GLOBAL MODEL
============================================================ */

let model = null;
let classNames = [];

(async () => {
  try {
    const modelJson = JSON.parse(fs.readFileSync(MODEL_PATH, "utf8"));
    const weightFile = modelJson.weightsManifest[0].paths[0];
    const weightData = fs.readFileSync(path.join(MODEL_DIR, weightFile));

    const artifacts = {
      modelTopology: modelJson.modelTopology,
      weightSpecs: modelJson.weightsManifest[0].weights,
      weightData: weightData,
    };

    model = await tf.loadLayersModel(tf.io.fromMemory(artifacts));
    classNames = JSON.parse(fs.readFileSync(METADATA_PATH, "utf8")).labels;

    console.log("✅ Garbage AI model loaded —", classNames.join(", "));
  } catch (err) {
    console.error("❌ Failed to load AI model:", err.message);
  }
})();

/* ============================================================
   ISSUE TYPE → EXPECTED MODEL CLASS
   Used to boost or reduce score based on context match.
============================================================ */

const ISSUE_CLASS_MAP = {
  OVERFLOWING_BIN: ["Overflowing"],
  DAMAGED_BIN: ["Damaged"],
  GARBAGE_ON_ROAD: ["Garbage", "Overflowing"],
  MISSING_BIN: ["Normal"],
  OTHER: ["Overflowing", "Garbage", "Damaged"],
};

const DESC_KEYWORDS = {
  OVERFLOWING_BIN: ["overflow", "full", "spill", "pile", "stench"],
  DAMAGED_BIN: ["broken", "damaged", "crack", "smashed", "bent"],
  GARBAGE_ON_ROAD: ["road", "street", "scattered", "dumped", "littered"],
  MISSING_BIN: ["missing", "no bin", "gone", "removed", "stolen"],
  OTHER: ["garbage", "waste", "dirty", "filth"],
};

const applyContextScore = (baseScore, topClass, issueType, description) => {
  const expectedClasses = ISSUE_CLASS_MAP[issueType] ?? [];
  const classMatches = expectedClasses.includes(topClass);
  const keywords = DESC_KEYWORDS[issueType] ?? [];
  const desc = (description ?? "").toLowerCase();
  const descBoost = keywords.some((k) => desc.includes(k)) ? 5 : 0;

  return classMatches
    ? Math.min(100, baseScore + descBoost)
    : Math.max(0, baseScore - 20 + descBoost);
};

/* ============================================================
   MAIN — accepts { photoBuffer, issueType, description, latitude, longitude }
   complaint.service.js calls: verifyComplaintPhoto({ photoBuffer, issueType, ... })
============================================================ */

export const verifyComplaintPhoto = async (input) => {
  // ─────────────────────────────────────────────────────────
  // THE FIX: complaint.service.js passes an OBJECT, not a Buffer.
  // The old code did: async (photoBuffer) => { photoBuffer instanceof Buffer }
  // which meant the whole { photoBuffer, issueType, ... } object was being
  // checked as a Buffer → always false → always fallback → AI never ran.
  // ─────────────────────────────────────────────────────────

  let photoBuffer, issueType, description;

  if (input instanceof Buffer) {
    // Safety: handle legacy direct-buffer callers
    photoBuffer = input;
    issueType = "OTHER";
    description = "";
  } else if (input && typeof input === "object") {
    // Normal path from complaint.service.js
    photoBuffer = input.photoBuffer;
    issueType = input.issueType ?? "OTHER";
    description = input.description ?? "";
  } else {
    return fallback("Invalid input to verifyComplaintPhoto");
  }

  // Validate the buffer is actually a Buffer now
  if (!photoBuffer || !(photoBuffer instanceof Buffer)) {
    return fallback("photoBuffer is missing or not a valid Buffer");
  }

  if (!model) {
    console.warn("⚠️  AI model not ready — sending to manual review");
    return fallback("Model not loaded yet");
  }

  try {
    /* ── Preprocess image ───────────────────────────────── */
    const { data, info } = await sharp(photoBuffer)
      .resize(224, 224)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const tensor = tf
      .tensor3d(new Uint8Array(data), [info.height, info.width, info.channels])
      .expandDims(0)
      .toFloat()
      .div(255.0);

    const prediction = model.predict(tensor);
    const probabilities = await prediction.data();
    tf.dispose([tensor, prediction]);

    /* ── Format results ─────────────────────────────────── */
    const results = Array.from(probabilities)
      .map((prob, i) => ({
        label: classNames[i] ?? `class_${i}`,
        confidence: Math.round(prob * 100),
      }))
      .sort((a, b) => b.confidence - a.confidence);

    const top = results[0];
    const baseScore = top.confidence;

    /* ── Hard reject: Fake image ────────────────────────── */
    if (top.label === "Fake" && baseScore >= 60) {
      return {
        score: baseScore,
        labels: results,
        reason: "Image appears fake, edited, or unrelated to waste issues",
        verdict: "REJECTED",
        breakdown: { modelClass: top.label, baseScore, issueType },
      };
    }

    /* ── Hard reject: Normal bin (non-missing-bin issues) ── */
    if (
      top.label === "Normal" &&
      baseScore >= 70 &&
      issueType !== "MISSING_BIN"
    ) {
      return {
        score: baseScore,
        labels: results,
        reason: "Bin appears normal — no waste issue detected",
        verdict: "REJECTED",
        breakdown: { modelClass: top.label, baseScore, issueType },
      };
    }

    /* ── Context-aware final score ──────────────────────── */
    const finalScore = applyContextScore(
      baseScore,
      top.label,
      issueType,
      description,
    );

    /* ── Verdict thresholds ─────────────────────────────── */
    let verdict, reason;

    if (finalScore >= 65) {
      verdict = "APPROVED";
      reason = null;
    } else if (finalScore >= 40) {
      verdict = "MANUAL_REVIEW";
      reason = `AI confidence ${finalScore}% — needs manual review`;
    } else {
      verdict = "REJECTED";
      reason = `Photo does not clearly show: "${issueType.replace(/_/g, " ").toLowerCase()}"`;
    }

    return {
      score: finalScore,
      labels: results,
      reason,
      verdict,
      breakdown: { modelClass: top.label, baseScore, finalScore, issueType },
    };
  } catch (err) {
    console.error("❌ AI runtime error:", err.message);
    return fallback(`AI processing failed: ${err.message}`);
  }
};

/* ============================================================
   FALLBACK — never crash the complaint flow
============================================================ */

function fallback(reason) {
  console.warn("🔁 AI fallback triggered:", reason);
  return {
    score: 60,
    labels: [],
    reason,
    verdict: "MANUAL_REVIEW",
    breakdown: null,
  };
}
