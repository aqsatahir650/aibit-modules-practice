import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { errors } from "../common/errors/app-error.js";
import { env } from "../config/env.js";
import { newId } from "../common/ids.js";
import { toPublicAssetUrl } from "../common/assets.js";

const BUCKETS = ["profile-images", "admin-profile-img", "salon-images", "professional-images", "service-images"] as const;
const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export class LocalStorage {
  async save(bucket: string, filename: string, buffer: Buffer, mimeType: string) {
    if (!BUCKETS.includes(bucket as (typeof BUCKETS)[number])) {
      throw errors.validation("Unknown upload folder.");
    }
    const ext = (path.extname(filename) || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();
    if (!ALLOWED_EXT.has(ext) || (mime && !ALLOWED_MIME.has(mime))) {
      throw errors.validation("Only JPEG, PNG, WEBP, or GIF images can be uploaded.");
    }
    const stored = `${Date.now()}-${newId()}${ext}`;
    const dir = path.resolve(env.UPLOAD_DIR, bucket);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, stored), buffer);
    const relativePath = `/uploads/${bucket}/${stored}`;
    return {
      bucket,
      path: `${bucket}/${stored}`,
      publicUrl: toPublicAssetUrl(relativePath) || relativePath,
      mimeType: mime || "application/octet-stream",
      sizeBytes: buffer.length,
    };
  }
}
