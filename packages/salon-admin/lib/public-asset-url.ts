/**
 * Rewrite API upload paths so the browser always hits NEXT_PUBLIC_API_URL.
 * Fixes stale LAN IPs baked into DB / PUBLIC_BASE_URL (e.g. …68:4000 vs …209:4000).
 */
import { API_URL } from '@/lib/api-url';

export function resolvePublicAssetUrl(
  urlOrPath: string | null | undefined,
  apiBase: string = API_URL
): string | null {
  if (urlOrPath == null) return null;
  let raw = String(urlOrPath).trim().replace(/\/+$/, '');
  if (!raw) return null;

  const base = String(apiBase || '').replace(/\/$/, '') || API_URL;

  if (raw.startsWith('/uploads/')) {
    return `${base}${raw}`;
  }

  try {
    const parsed = new URL(raw);
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    if (pathname.startsWith('/uploads/')) {
      return `${base}${pathname}${parsed.search}`;
    }
  } catch {
    // not an absolute URL
  }

  return raw;
}
