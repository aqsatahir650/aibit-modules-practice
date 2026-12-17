/**
 * Validates redirect targets to prevent Open Redirect vulnerabilities.
 * Allows relative paths (e.g. "/profile") or explicit allowlisted origins.
 */
export function validateRedirectTarget(target, config, fallback = '/') {
  if (!target || typeof target !== 'string') return fallback;
  const trimmed = target.trim();

  // Allow safe relative paths (must start with single '/' and not '//' or '/\')
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    const allowedOrigins = new Set([
      new URL(config.appUrl).origin,
      ...(config.allowedRedirectOrigins || []),
    ]);
    if (allowedOrigins.has(parsed.origin)) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }

  return fallback;
}
