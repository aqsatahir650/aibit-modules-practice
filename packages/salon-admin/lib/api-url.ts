function resolveApiUrl() {
  const configured = String(process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_API_URL is required for production admin builds');
  }
  return 'http://localhost:4000';
}

export const API_URL = resolveApiUrl();
