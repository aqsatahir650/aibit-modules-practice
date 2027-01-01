function resolveApiUrl() {
  const configured = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '')
  if (configured) return configured
  if (import.meta.env.PROD) {
    throw new Error('VITE_API_URL is required for production website builds')
  }
  return 'http://localhost:4000'
}

export const API_URL = resolveApiUrl()
