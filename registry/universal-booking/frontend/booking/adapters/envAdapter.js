/**
 * Safe cross-bundler environment configuration resolver.
 * Supports explicit props, Next.js NEXT_PUBLIC_* vars, and Vite VITE_* vars without bundler errors.
 */
export function resolveBookingEnv(overrides = {}) {
  let nextApiUrl = '';
  let viteApiUrl = '';

  try {
    if (typeof process !== 'undefined' && process.env) {
      nextApiUrl = process.env.NEXT_PUBLIC_BOOKING_API_URL || '';
    }
  } catch {
    // Ignore in browser runtimes without process
  }

  try {
    // Access import.meta.env defensively for Vite builds
    const metaEnv = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
    if (metaEnv) {
      viteApiUrl = metaEnv.VITE_BOOKING_API_URL || '';
    }
  } catch {
    // Ignore in runtimes where import.meta.env is undefined
  }

  return {
    apiBaseUrl: overrides.apiBaseUrl || nextApiUrl || viteApiUrl || '/api/v1/booking',
    tenantId: overrides.tenantId || 'default',
  };
}
