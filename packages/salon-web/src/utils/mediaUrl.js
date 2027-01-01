/**
 * Make uploaded media load against the current API host.
 * Fixes old LAN/tunnel hosts baked into image_url (e.g. 172.x.x.x:4000).
 */
export function resolveMediaUrl(url, apiBase) {
  if (!url || typeof url !== 'string') return null
  const raw = url.trim()
  if (!raw || raw === '[object Promise]') return null

  const base = String(apiBase || '').replace(/\/$/, '')
  if (!base) return raw

  if (raw.startsWith('/uploads/')) return `${base}${raw}`

  try {
    const parsed = new URL(raw)
    if (parsed.pathname.startsWith('/uploads/')) {
      return `${base}${parsed.pathname}${parsed.search}`
    }
  } catch {
    // ignore
  }

  return raw
}
