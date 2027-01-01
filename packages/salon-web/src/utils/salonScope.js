import { api } from '../services/apiClient'

export const SELECTED_SALON_STORAGE_KEY = 'selected_salon_id'

export const SALON_SELECT_FIELDS =
  'id, name, rating, total_reviews, location, image_urls, description, footer_description, social_links, business_hours, additional_info, email, phone, country_code, currency, city, slug, is_active, latitude, longitude, map_image_urls'

let currentSalonId = null
try {
  currentSalonId = localStorage.getItem(SELECTED_SALON_STORAGE_KEY)
} catch (_e) {
  currentSalonId = null
}

export function getSelectedSalonId() {
  return currentSalonId
}

export function setSelectedSalonId(id) {
  currentSalonId = id || null
  try {
    if (id) localStorage.setItem(SELECTED_SALON_STORAGE_KEY, id)
    else localStorage.removeItem(SELECTED_SALON_STORAGE_KEY)
  } catch (_e) {
    // ignore
  }
}

export async function fetchActiveSalons() {
  try {
    return (await api.salons()) || []
  } catch (error) {
    console.error('Error fetching salons:', error)
    return []
  }
}

export function applySalonFilter(query, { includeBrandWide = false, salonId = getSelectedSalonId() } = {}) {
  if (!salonId) return query
  if (includeBrandWide) {
    return query.or(`salon_id.eq.${salonId},salon_id.is.null`)
  }
  return query.eq('salon_id', salonId)
}

export function belongsToSalon(row, salonId = getSelectedSalonId()) {
  if (!salonId) return true
  const rowSalonId =
    row?.salon_id ??
    row?.salonId ??
    row?.originalData?.salon_id ??
    row?.salon?.id ??
    null
  if (rowSalonId == null) return false
  return String(rowSalonId) === String(salonId)
}

export function rowBelongsToSelectedSalon(row, { includeBrandWide = false } = {}) {
  const salonId = getSelectedSalonId()
  if (!salonId) return true
  const rowSalonId = row?.salon_id ?? row?.salonId ?? row?.salon?.id ?? null
  if (includeBrandWide) return rowSalonId === salonId || rowSalonId == null
  return rowSalonId === salonId
}

export function favoriteAppointmentBelongsToSelectedSalon(fav) {
  const salonId = getSelectedSalonId()
  if (!salonId) return true
  const data = fav?.appointment_data || fav || {}
  const rowSalonId = data.salon_id || data.salonId || data.salon?.id || null
  if (rowSalonId) return String(rowSalonId) === String(salonId)
  // No salon on snapshot — do not assume every branch (match app).
  // Catalog membership is checked in hydrateFavoriteAppointments.
  return null
}

/** Shared / HQ catalog rows have no salon_id (same rule as admin). */
export function isHqCatalogItem(row) {
  if (!row) return false
  return row.salon_id == null || row.salon_id === undefined || row.salon_id === ''
}

/**
 * Prefer the HQ salon (`is_hq`) when the user dismisses the first-login picker
 * without choosing. Name is ignored — HQ display names vary. Falls back to the
 * first catalog salon (API already orders HQ first).
 */
export function resolveMainSalon(salons = []) {
  const list = Array.isArray(salons) ? salons.filter(Boolean) : []
  if (!list.length) return null
  return list.find((s) => Boolean(s.is_hq ?? s.isHq)) || list[0] || null
}

/** User-facing category label — use the real category name only (no HQ suffix). */
export function getCategoryDisplayName(category) {
  if (!category) return ''
  return String(category.rawName || category.name || '').trim()
}

/**
 * Keep every distinct catalog id. Same display name can be HQ + branch
 * categories/services — never collapse those. If the same id appears twice,
 * prefer the selected location's row.
 */
export function preferLocationRows(rows, salonId = getSelectedSalonId()) {
  if (!Array.isArray(rows) || rows.length === 0) return rows || []

  const byId = new Map()
  for (const row of rows) {
    const id = row?.id != null ? String(row.id) : null
    if (!id) continue
    const existing = byId.get(id)
    if (!existing) {
      byId.set(id, row)
      continue
    }
    if (
      salonId &&
      row.salon_id != null &&
      String(row.salon_id) === String(salonId) &&
      (existing.salon_id == null || existing.salon_id === '')
    ) {
      byId.set(id, row)
    }
  }
  return Array.from(byId.values())
}
