import admin from "firebase-admin";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let serviceAccount = null;

try {
  const filePath = path.join(
    __dirname,
    "../../wastetrack-ai-eae23056f9f1.json",
  );

  serviceAccount = JSON.parse(readFileSync(filePath, "utf8"));

  console.log("✅ Firebase service account loaded");
} catch (err) {
  console.warn(
    "⚠️ Firebase service account file not found. Push notifications disabled.",
  );
}

if (serviceAccount && !admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });

  console.log("✅ Firebase Admin initialized");
}

export default admin;
