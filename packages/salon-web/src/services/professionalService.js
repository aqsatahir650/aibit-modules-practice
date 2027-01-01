import { batchGetProfessionalRatings } from './reviewService'
import { getSelectedSalonId } from '../utils/salonScope'
import { api } from './apiClient'

const LIST_CACHE_TTL_MS = 5 * 60 * 1000
let listCache = null
let listInflight = null

const CUSTOMER_WRITE_ERROR = new Error('Customers cannot modify professionals')

function parseExcluded(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function normalizeProfessional(professional, categoryNameById = null) {
  const specs = professional.professional_specializations || professional.specializations || []
  const normalizedSpecs = specs.map((spec) => {
    if (typeof spec === 'string') {
      return {
        name: spec,
        excluded_service_ids: [],
        service_categories: { name: spec },
      }
    }
    const resolvedName =
      spec.category_name ||
      spec.name ||
      spec.service_categories?.name ||
      (spec.category_id != null && categoryNameById
        ? categoryNameById.get(String(spec.category_id))
        : '') ||
      ''
    return {
      ...spec,
      excluded_service_ids: parseExcluded(spec.excluded_service_ids),
      category_name: resolvedName,
      service_categories: spec.service_categories || (spec.category_id
        ? { id: spec.category_id, name: resolvedName }
        : null),
    }
  })
  return {
    ...professional,
    professional_specializations: normalizedSpecs,
    specializations: normalizedSpecs
      .map((spec) => spec.category_name || spec.service_categories?.name || spec.name || '')
      .filter(Boolean),
  }
}

export function clearProfessionalsCache() {
  listCache = null
  listInflight = null
}

/**
 * Fetch all active professionals with their specializations
 * PERFORMANCE OPTIMIZED: Uses batch rating calculation instead of N+1 queries
 * Results are cached per salon for a short window so repeat page visits are instant.
 */
export const getProfessionals = async () => {
  const salonKey = String(getSelectedSalonId() || 'all')

  if (listCache && listCache.key === salonKey && Date.now() - listCache.at <= LIST_CACHE_TTL_MS) {
    return listCache.value
  }
  if (listInflight && listInflight.key === salonKey) {
    return listInflight.promise
  }

  const promise = fetchProfessionals()
    .then((result) => {
      if (!result.error) listCache = { key: salonKey, at: Date.now(), value: result }
      return result
    })
    .finally(() => {
      if (listInflight && listInflight.promise === promise) listInflight = null
    })

  listInflight = { key: salonKey, promise }
  return promise
}

const fetchProfessionals = async () => {
  try {
    const salonId = getSelectedSalonId() || undefined
    const [rows, categoryRows] = await Promise.all([
      api.professionals(salonId),
      api.categories(salonId).catch(() => []),
    ])
    const categoryNameById = new Map(
      (Array.isArray(categoryRows) ? categoryRows : [])
        .filter((c) => c?.id != null)
        .map((c) => [String(c.id), c.name || '']),
    )
    const data = (Array.isArray(rows) ? rows : []).map((row) =>
      normalizeProfessional(row, categoryNameById),
    )

    if (data.length > 0) {
      const professionalIds = data.map((p) => p.id).filter(Boolean)
      const ratingsMap = await batchGetProfessionalRatings(professionalIds)

      const professionalsWithRatings = data.map((professional) => {
        const ratingData = ratingsMap[professional.id] || { average: 0, count: 0 }
        return {
          ...professional,
          rating: ratingData.count > 0 ? ratingData.average : 0,
          reviewCount: ratingData.count,
        }
      })

      return { data: professionalsWithRatings, error: null }
    }

    return { data, error: null }
  } catch (error) {
    console.error('Error fetching professionals:', error)
    return { data: null, error }
  }
}

export const getProfessionalById = async (id) => {
  try {
    const { data, error } = await getProfessionals()
    if (error) throw error
    const match = (data || []).find((row) => String(row.id) === String(id)) || null
    return { data: match, error: match ? null : new Error('Professional not found') }
  } catch (error) {
    console.error('Error fetching professional:', error)
    return { data: null, error }
  }
}

export const getProfessionalsByCategory = async (categoryId) => {
  try {
    const { data, error } = await getProfessionals()
    if (error) throw error
    const filtered = (data || []).filter((professional) =>
      professional.professional_specializations?.some(
        (spec) => String(spec.category_id) === String(categoryId)
      )
    )
    return { data: filtered, error: null }
  } catch (error) {
    console.error('Error fetching professionals by category:', error)
    return { data: null, error }
  }
}

export const createProfessional = async () => {
  return { data: null, error: CUSTOMER_WRITE_ERROR }
}

export const updateProfessional = async () => {
  return { data: null, error: CUSTOMER_WRITE_ERROR }
}

export const deleteProfessional = async () => {
  return { error: CUSTOMER_WRITE_ERROR }
}

export const deactivateProfessional = async () => {
  return { data: null, error: CUSTOMER_WRITE_ERROR }
}

export const addProfessionalSpecialization = async () => {
  return { data: null, error: CUSTOMER_WRITE_ERROR }
}

export const removeProfessionalSpecialization = async () => {
  return { error: CUSTOMER_WRITE_ERROR }
}

export const searchProfessionals = async (searchTerm) => {
  try {
    const { data, error } = await getProfessionals()
    if (error) throw error
    const term = String(searchTerm || '').toLowerCase()
    return {
      data: (data || []).filter((row) => String(row.name || '').toLowerCase().includes(term)),
      error: null,
    }
  } catch (error) {
    console.error('Error searching professionals:', error)
    return { data: null, error }
  }
}

/**
 * Check if a service is excluded for a professional in a specific category
 */
export const isServiceExcludedForProfessional = (professional, categoryId, serviceId) => {
  if (!professional || !professional.professional_specializations || !Array.isArray(professional.professional_specializations)) {
    return false
  }

  const specialization = professional.professional_specializations.find(
    (spec) => String(spec.category_id) === String(categoryId)
  )

  if (!specialization || !specialization.excluded_service_ids) {
    return false
  }

  const excludedIds = Array.isArray(specialization.excluded_service_ids)
    ? specialization.excluded_service_ids
    : []

  return excludedIds.some((id) => String(id) === String(serviceId))
}

/**
 * "Any professional" is only valid when at least one real specialist can do the service.
 */
export const withAnyProfessionalOption = (eligible, anyOption) => {
  if (!Array.isArray(eligible) || eligible.length === 0) return []
  if (!anyOption) return eligible
  if (eligible.some((member) => member?.id === 'any')) return eligible
  return [anyOption, ...eligible]
}

/**
 * Filter professionals who can perform a specific service
 */
export const filterProfessionalsForService = (professionals, categoryId, serviceId) => {
  if (!professionals || !Array.isArray(professionals)) {
    return []
  }

  return professionals.filter((professional) => {
    const hasSpecialization = professional.professional_specializations?.some(
      (spec) => String(spec.category_id) === String(categoryId)
    )

    if (!hasSpecialization) {
      return false
    }

    return !isServiceExcludedForProfessional(professional, categoryId, serviceId)
  })
}

const normalizeCategoryName = (value) => String(value || '').toLowerCase().trim()

/** Strip trailing "HQ" so "Hair Care" and "Hair Care HQ" compare equal for matching. */
const categoryBaseName = (value) =>
  normalizeCategoryName(value).replace(/\s+hq$/i, '').trim()

/** Same base name can be HQ + branch category ids — keep all of them for pro matching. */
export const getSiblingCategoryIds = (categoryId, categories = []) => {
  if (categoryId == null) return []
  const list = Array.isArray(categories) ? categories : []
  const seed = list.find((cat) => String(cat.id) === String(categoryId))
  const seedName = categoryBaseName(seed?.rawName || seed?.name)
  if (!seedName) return [categoryId]
  const siblings = list
    .filter((cat) => categoryBaseName(cat?.rawName || cat?.name) === seedName)
    .map((cat) => cat.id)
  return siblings.length ? siblings : [categoryId]
}

const specializationNames = (specialist, categoryNameById = null) => {
  const named = Array.isArray(specialist?.specializations) ? specialist.specializations : []
  if (named.length > 0) {
    return named
      .map((spec) => {
        if (typeof spec === 'string') return normalizeCategoryName(spec)
        return normalizeCategoryName(
          spec?.name ||
            spec?.category_name ||
            spec?.service_categories?.name ||
            (spec?.category_id != null && categoryNameById
              ? categoryNameById.get(String(spec.category_id))
              : ''),
        )
      })
      .filter(Boolean)
  }

  const raw = Array.isArray(specialist?.professional_specializations)
    ? specialist.professional_specializations
    : []
  return raw
    .map((spec) =>
      normalizeCategoryName(
        spec?.name ||
          spec?.category_name ||
          spec?.service_categories?.name ||
          (spec?.category_id != null && categoryNameById
            ? categoryNameById.get(String(spec.category_id))
            : ''),
      ),
    )
    .filter(Boolean)
}

/**
 * Professionals eligible for a service — same rules as booking:
 * category id (including same-name sibling categories), then name fallback.
 */
export const getEligibleProfessionalsForService = (
  professionals,
  service,
  categories = [],
  categoryNameById = null,
) => {
  const real = (professionals || []).filter((item) => item && item.id && item.id !== 'any')
  if (!real.length || !service) return []

  const catalogCategory = (categories || []).find(
    (cat) =>
      String(cat.id) === String(service?.category_id) ||
      cat.services?.some((item) => String(item.id) === String(service?.id)),
  )
  const categoryId =
    service?.category_id || service?.category?.id || catalogCategory?.id || null
  const serviceId = service?.id

  const nameById =
    categoryNameById instanceof Map
      ? categoryNameById
      : new Map(
          (categories || [])
            .filter((cat) => cat?.id != null)
            .map((cat) => [String(cat.id), cat.name || '']),
        )

  let eligible = []
  if (categoryId && serviceId) {
    const seen = new Set()
    for (const siblingId of getSiblingCategoryIds(categoryId, categories)) {
      for (const pro of filterProfessionalsForService(real, siblingId, serviceId)) {
        const key = String(pro.id)
        if (!seen.has(key)) {
          seen.add(key)
          eligible.push(pro)
        }
      }
    }
  }

  if (eligible.length) return eligible

  let catName = categoryBaseName(
    catalogCategory?.rawName ||
      catalogCategory?.name ||
      service?.service_categories?.name ||
      service?.group ||
      service?.categoryName ||
      service?.category_name ||
      (categoryId != null ? nameById.get(String(categoryId)) : '') ||
      '',
  )
  if (catName === 'featured') catName = ''
  if (!catName) {
    // Book Again / sparse payloads often omit category metadata — allow active pros.
    // Keep true unstaffed (known category, no assigned specialists) as empty.
    if (!categoryId) {
      return real.filter(
        (specialist) => !isServiceExcludedForProfessional(specialist, categoryId, serviceId),
      )
    }
    return []
  }

  return real.filter((specialist) => {
    const specs = specializationNames(specialist, nameById).map(categoryBaseName)
    if (!specs.length) return false
    const matches = specs.some(
      (spec) => spec === catName || spec.includes(catName) || catName.includes(spec),
    )
    if (!matches) return false
    return !isServiceExcludedForProfessional(specialist, categoryId, serviceId)
  })
}
