import { api } from './apiClient'

const CACHE_KEY = 'authEmailPolicy:v1'
const CACHE_TTL_MS = 5 * 60 * 1000

let memoryCache = null

const FALLBACK = {
  resendCooldownSeconds: 60,
  emailVerifyOtpTtlSeconds: 86_400,
  passwordResetOtpTtlSeconds: 7_200,
  passwordResetTicketTtlSeconds: 1_800,
  requireEmailVerification: true,
}

function readSessionCache() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.at || Date.now() - parsed.at > CACHE_TTL_MS) return null
    return parsed.value || null
  } catch {
    return null
  }
}

function writeSessionCache(value) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), value }))
  } catch {
    // ignore
  }
}

/** Public email auth timings from backend `.env` (cached briefly). */
export async function getAuthEmailPolicy() {
  if (memoryCache?.value && Date.now() - memoryCache.at < CACHE_TTL_MS) {
    return memoryCache.value
  }
  const fromSession = readSessionCache()
  if (fromSession) {
    memoryCache = { at: Date.now(), value: fromSession }
    return fromSession
  }
  try {
    const data = await api.emailPolicy()
    const policy = {
      resendCooldownSeconds: Number(data?.resendCooldownSeconds) || FALLBACK.resendCooldownSeconds,
      emailVerifyOtpTtlSeconds:
        Number(data?.emailVerifyOtpTtlSeconds) || FALLBACK.emailVerifyOtpTtlSeconds,
      passwordResetOtpTtlSeconds:
        Number(data?.passwordResetOtpTtlSeconds) || FALLBACK.passwordResetOtpTtlSeconds,
      passwordResetTicketTtlSeconds:
        Number(data?.passwordResetTicketTtlSeconds) || FALLBACK.passwordResetTicketTtlSeconds,
      requireEmailVerification:
        data?.requireEmailVerification !== undefined
          ? Boolean(data.requireEmailVerification)
          : FALLBACK.requireEmailVerification,
    }
    memoryCache = { at: Date.now(), value: policy }
    writeSessionCache(policy)
    return policy
  } catch {
    return { ...FALLBACK }
  }
}

export function formatAuthDuration(seconds) {
  const sec = Math.max(0, Math.floor(Number(seconds) || 0))
  if (sec < 60) return `${sec} second${sec === 1 ? '' : 's'}`
  const minutes = Math.floor(sec / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.floor(minutes / 60)
  if (hours < 48 && hours * 3600 === sec) return `${hours} hour${hours === 1 ? '' : 's'}`
  const days = Math.floor(hours / 24)
  if (days * 86_400 === sec) return `${days} day${days === 1 ? '' : 's'}`
  return `${hours} hour${hours === 1 ? '' : 's'}`
}
