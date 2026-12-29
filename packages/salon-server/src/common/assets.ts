import { env } from "../config/env.js";

/** Strip trailing slashes (…/file.jpg/ → …/file.jpg). */
function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

/**
 * Normalize stored upload paths/URLs so browsers always hit the running API host.
 * Fixes LAN IP / tunnel hosts baked into old `image_url` values, and strips a
 * trailing slash that breaks `@fastify/static` (…/file.jpg/ → 404).
 */
export function toPublicAssetUrl(urlOrPath: string | null | undefined): string | null {
  if (urlOrPath == null) return null;
  let raw = String(urlOrPath).trim();
  if (!raw) return null;
  raw = stripTrailingSlashes(raw);
  if (!raw) return null;

  const base = env.PUBLIC_BASE_URL.replace(/\/$/, "");

  if (raw.startsWith("/uploads/")) {
    return `${base}${raw}`;
  }

  try {
    const parsed = new URL(raw);
    const pathname = stripTrailingSlashes(parsed.pathname) || "/";
    if (pathname.startsWith("/uploads/")) {
      return `${base}${pathname}${parsed.search}`;
    }
  } catch {
    // not an absolute URL — fall through
  }

  return raw;
}
