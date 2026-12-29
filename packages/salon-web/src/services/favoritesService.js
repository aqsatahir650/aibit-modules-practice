import { isDemoMode } from '../utils/demoMode'
import { getSelectedSalonId, favoriteAppointmentBelongsToSelectedSalon } from '../utils/salonScope'
import {
  demoAddFavoriteAppointment,
  demoAddFavoriteProfessional,
  demoAddFavoriteService,
  demoGetFavoriteAppointments,
  demoGetFavoriteProfessionalIds,
  demoGetFavoriteServiceIds,
  demoRemoveFavoriteAppointment,
  demoRemoveFavoriteProfessional,
  demoRemoveFavoriteService,
} from '../utils/demoStore'
import { api } from './apiClient'

async function loadFavorites() {
  const data = await api.favorites()
  return {
    services: data?.services || [],
    professionals: data?.professionals || [],
    appointments: data?.appointments || [],
  }
}

const filterFavoriteServicesBySalon = async (favorites) => {
  const salonId = getSelectedSalonId()
  if (!favorites?.length) return []
  try {
    const services = await api.services(salonId, true)
    const svcMap = new Map((services || []).map((s) => [String(s.id), s]))
    return favorites
      .map((f) => {
        const sid = String(f.service_id || f.id)
        const svc = svcMap.get(sid)
        // Must exist in this branch's catalog — otherwise it was favorited elsewhere.
        if (salonId && !svc) return null
        if (salonId && svc?.salon_id && String(svc.salon_id) !== String(salonId)) {
          return null
        }
        const isActive = svc ? Boolean(svc.is_active) : false
        const isDeactivated = !isActive
        return {
          ...f,
          ...(svc || {}),
          service_id: sid,
          id: sid,
          name: svc?.name || f.name || 'Service',
          price_from: svc?.price_from ?? f.price_from,
          duration_minutes: svc?.duration_minutes ?? f.duration_minutes,
          is_active: isActive ? 1 : 0,
          isDeactivated,
        }
      })
      .filter(Boolean)
  } catch (error) {
    console.error('Error scoping favorite services to salon:', error)
    return []
  }
}

const filterFavoriteProfessionalsBySalon = async (favorites) => {
  const salonId = getSelectedSalonId()
  if (!favorites?.length) return []
  try {
    const professionals = await api.professionals(salonId, true)
    const proMap = new Map((professionals || []).map((p) => [String(p.id), p]))
    return favorites
      .map((f) => {
        const pid = String(f.professional_id || f.id)
        const pro = proMap.get(pid)
        // Must work at this branch — favorites from another location stay hidden here.
        if (salonId && !pro) return null
        if (salonId && pro?.salon_id && String(pro.salon_id) !== String(salonId)) {
          return null
        }
        const isActive = pro ? Boolean(pro.is_active) : false
        const isDeactivated = !isActive
        return {
          ...f,
          ...(pro || {}),
          professional_id: pid,
          id: pid,
          name: pro?.name || f.name || 'Professional',
          role: pro?.role || f.role || pro?.specialty || f.specialty || '',
          specialty: pro?.specialty || f.specialty || pro?.role || f.role || '',
          image: pro?.image || pro?.image_url || f.image || f.image_url || null,
          image_url: pro?.image_url || pro?.image || f.image_url || f.image || null,
          rating: pro?.rating ?? f.rating ?? 0,
          reviewCount: pro?.reviewCount ?? f.reviewCount ?? pro?.review_count ?? f.review_count ?? 0,
          is_active: isActive ? 1 : 0,
          isDeactivated,
        }
      })
      .filter(Boolean)
  } catch (error) {
    console.error('Error scoping favorite professionals to salon:', error)
    return []
  }
}

function appointmentIdFrom(value) {
  return (
    value?.id ||
    value?.appointment_id ||
    value?.appointmentId ||
    value?.originalData?.id ||
    null
  )
}

/** Active unless explicitly false/0/'false' (matches app favorites). */
function isLiveCatalogActive(entity) {
  if (!entity) return false
  const flag = entity.is_active ?? entity.isActive
  return flag !== false && flag !== 0 && flag !== 'false'
}

/** Unwrap professionalData-shaped blobs; ignore "any" / joined ids. */
function resolveFavoriteProfessionalId(raw) {
  if (raw == null) return null
  let candidate = raw
  if (typeof raw === 'object') {
    if (!raw.id && !raw.professional_id && (raw.primary || Array.isArray(raw.professionals))) {
      candidate = raw.primary || raw.professionals?.[0] || null
    }
  }
  const id =
    typeof candidate === 'object'
      ? candidate?.id || candidate?.professional_id || null
      : candidate
  if (id == null || id === '') return null
  if (Array.isArray(id)) {
    const first = id.find((x) => x != null && String(x) !== 'any')
    return first != null ? String(first) : null
  }
  const asString = String(id).trim()
  if (!asString || asString === 'any') return null
  // Guard: never treat "id1,id2" as a single catalog key
  if (asString.includes(',')) {
    const first = asString.split(',').map((s) => s.trim()).find((s) => s && s !== 'any')
    return first || null
  }
  return asString
}

function enrichFavoriteProfessional(selected, proMap) {
  if (!selected) return null
  if (typeof selected === 'object' && selected.id === 'any') {
    return { ...selected, is_active: 1, isActive: true, isDeactivated: false }
  }
  const proId = resolveFavoriteProfessionalId(selected)
  if (!proId) {
    // Name-only / unresolved placeholder — do not force "unavailable"
    return {
      ...(typeof selected === 'object' ? selected : { name: String(selected) }),
      is_active: 1,
      isActive: true,
      isDeactivated: false,
    }
  }
  const livePro = proMap.get(String(proId))
  if (livePro) {
    const active = isLiveCatalogActive(livePro)
    return {
      ...(typeof selected === 'object' ? selected : {}),
      ...livePro,
      id: livePro.id || proId,
      image: livePro.image_url || livePro.image || selected.image,
      image_url: livePro.image_url || livePro.image || selected.image_url,
      is_active: active ? 1 : 0,
      isActive: active,
      isDeactivated: !active,
    }
  }
  return {
    ...(typeof selected === 'object' ? selected : {}),
    id: proId,
    is_active: 0,
    isActive: false,
    isDeactivated: true,
  }
}

async function hydrateFavoriteAppointments(rows) {
  const salonId = getSelectedSalonId()
  let svcMap = new Map()
  let proMap = new Map()
  try {
    const [svcs, pros] = await Promise.all([
      api.services(salonId, true).catch(() => []),
      api.professionals(salonId, true).catch(() => []),
    ])
    svcMap = new Map((svcs || []).map((s) => [String(s.id), s]))
    proMap = new Map((pros || []).map((p) => [String(p.id), p]))
  } catch {
    // ignore
  }

  const appointmentTouchesSelectedSalon = (data) => {
    const svcList = Array.isArray(data?.services) ? data.services : []
    const hasLocalService = svcList.some((s) => {
      const sid = s?.id || s?.service_id || s?.serviceId
      return sid && svcMap.has(String(sid))
    })
    if (hasLocalService) return true
    const primaryProId =
      data?.professional?.id ||
      data?.specialist?.id ||
      data?.professional_id ||
      data?.professionalId ||
      null
    if (primaryProId && proMap.has(String(primaryProId))) return true
    return svcList.some((s) => {
      const selected =
        s?.selectedProfessional ||
        s?.assignedProfessional ||
        s?.finalizedProfessional ||
        s?.professional ||
        null
      const pid = selected?.id || s?.professional_id || null
      return pid && proMap.has(String(pid))
    })
  }

  // Pre-filter like the app: other-branch salon_id out; missing salon_id needs catalog tie.
  const candidateRows = (rows || []).filter((fav) => {
    const belongs = favoriteAppointmentBelongsToSelectedSalon(fav)
    if (belongs === true) return true
    if (belongs === false) return false
    const data = fav?.appointment_data || fav || {}
    return appointmentTouchesSelectedSalon(data)
  })

  const hydrated = await Promise.all(
    candidateRows.map(async (row) => {
      const linkedAppointmentId = row.appointment_id || row.appointmentId || null
      let appointment = row.appointment_data || null
      if (!appointment && linkedAppointmentId) {
        try {
          appointment = await api.appointment(linkedAppointmentId)
        } catch {
          appointment = { id: linkedAppointmentId }
        }
      }

      const appointmentData = appointment || row.appointment_data || row || {}
      const rowSalonId =
        appointmentData.salon_id ||
        appointmentData.salonId ||
        appointmentData.salon?.id ||
        null
      // After hydrate: drop wrong salon; no salon_id → must touch this branch catalog
      if (salonId && rowSalonId && String(rowSalonId) !== String(salonId)) {
        return null
      }
      if (salonId && !rowSalonId && !appointmentTouchesSelectedSalon(appointmentData)) {
        return null
      }

      const rawServices = Array.isArray(appointmentData.services) ? appointmentData.services : []
      const rawSpecialist =
        appointmentData.specialist ||
        appointmentData.professional ||
        appointmentData.professionalData?.primary ||
        appointmentData.professional_data?.primary ||
        null

      // Always recompute from live catalog — ignore stale snapshot flags
      let hasDeactivatedServices = false
      let hasDeactivatedProfessional = false

      const enrichedServices = rawServices.map((s) => {
        const sid = String(s.id || s.service_id || s.serviceId || '')
        const liveSvc = sid ? svcMap.get(sid) : null
        const isSvcActive = liveSvc ? isLiveCatalogActive(liveSvc) : false
        if (!isSvcActive) {
          hasDeactivatedServices = true
        }

        const selected =
          s?.selectedProfessional ||
          s?.assignedProfessional ||
          s?.finalizedProfessional ||
          s?.professional ||
          null
        const selectedWithFlags = selected
          ? enrichFavoriteProfessional(selected, proMap)
          : s?.professional_id
            ? enrichFavoriteProfessional({ id: s.professional_id, name: s.professional_name }, proMap)
            : null
        if (selectedWithFlags?.isDeactivated) {
          hasDeactivatedProfessional = true
        }

        return {
          ...s,
          ...(liveSvc || {}),
          id: sid || s.id,
          name: liveSvc?.name || s.name || 'Service',
          price: liveSvc?.price_from ?? s.price,
          duration_minutes: liveSvc?.duration_minutes ?? s.duration_minutes,
          is_active: isSvcActive ? 1 : 0,
          isDeactivated: !isSvcActive,
          selectedProfessional: selectedWithFlags,
          assignedProfessional: selectedWithFlags,
          finalizedProfessional: selectedWithFlags,
          professional: selectedWithFlags,
          professional_id: selectedWithFlags?.id || s.professional_id || null,
          needsProfessionalReplacement: !!(selectedWithFlags && selectedWithFlags.isDeactivated),
        }
      })

      const primaryCandidate =
        rawSpecialist ||
        enrichedServices.find((s) => s.professional && s.professional.id && s.professional.id !== 'any')
          ?.professional ||
        null
      const enrichedSpecialist = primaryCandidate
        ? enrichFavoriteProfessional(primaryCandidate, proMap)
        : null
      if (enrichedSpecialist?.isDeactivated) {
        hasDeactivatedProfessional = true
      }

      // Appointment is only "blocked" for deactivated services; pro issues → Replace and Book
      const isDeactivated = hasDeactivatedServices

      return {
        ...row,
        id: row.id || linkedAppointmentId,
        appointment_id: linkedAppointmentId,
        appointment_data: {
          ...appointmentData,
          salon_id: rowSalonId || appointmentData.salon_id || null,
          services: enrichedServices,
          specialist: enrichedSpecialist,
          professional: enrichedSpecialist,
          is_active: isDeactivated ? 0 : 1,
          isDeactivated,
          hasDeactivatedServices,
          hasDeactivatedProfessional,
        },
        created_at: row.created_at || appointment?.created_at || null,
        is_active: isDeactivated ? 0 : 1,
        isDeactivated,
        hasDeactivatedServices,
        hasDeactivatedProfessional,
        needsProfessionalReplacement: hasDeactivatedProfessional && !hasDeactivatedServices,
      }
    })
  )
  return hydrated.filter(Boolean)
}

export const addServiceToFavorites = async (serviceId, userId, professionalId = null) => {
  try {
    if (!serviceId || !userId) {
      return { success: false, error: 'Service ID and User ID are required' }
    }

    if (isDemoMode()) {
      return demoAddFavoriteService(serviceId, professionalId)
    }

    const { services } = await loadFavorites()
    const already = services.some((row) => String(row.service_id) === String(serviceId))
    if (!already) {
      await api.toggleFavoriteService(serviceId, professionalId || undefined)
    }
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception adding service to favorites:', error)
    return { success: false, error: error.message }
  }
}

export const removeServiceFromFavorites = async (serviceId, userId) => {
  try {
    if (!serviceId || !userId) {
      return { success: false, error: 'Service ID and User ID are required' }
    }

    if (isDemoMode()) {
      return demoRemoveFavoriteService(serviceId)
    }

    const { services } = await loadFavorites()
    const already = services.some((row) => String(row.service_id) === String(serviceId))
    if (already) {
      await api.toggleFavoriteService(serviceId)
    }
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception removing service from favorites:', error)
    return { success: false, error: error.message }
  }
}

export const addProfessionalToFavorites = async (professionalId, userId) => {
  try {
    if (!professionalId || !userId) {
      return { success: false, error: 'Professional ID and User ID are required' }
    }

    if (isDemoMode()) {
      return demoAddFavoriteProfessional(professionalId)
    }

    const { professionals } = await loadFavorites()
    const already = professionals.some((row) => String(row.professional_id) === String(professionalId))
    if (!already) {
      await api.toggleFavoriteProfessional(professionalId)
    }
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception adding professional to favorites:', error)
    return { success: false, error: error.message }
  }
}

export const removeProfessionalFromFavorites = async (professionalId, userId) => {
  try {
    if (!professionalId || !userId) {
      return { success: false, error: 'Professional ID and User ID are required' }
    }

    if (isDemoMode()) {
      return demoRemoveFavoriteProfessional(professionalId)
    }

    const { professionals } = await loadFavorites()
    const already = professionals.some((row) => String(row.professional_id) === String(professionalId))
    if (already) {
      await api.toggleFavoriteProfessional(professionalId)
    }
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception removing professional from favorites:', error)
    return { success: false, error: error.message }
  }
}

export const getFavoriteServiceIds = async (userId) => {
  try {
    if (!userId) {
      return { data: [], error: null }
    }

    if (isDemoMode()) {
      const ids = demoGetFavoriteServiceIds()
      return {
        data: ids.map((service_id) => ({ service_id, professional_id: null })),
        error: null,
      }
    }

    const { services } = await loadFavorites()
    const favoritesWithAssociations = (services || []).map((item) => ({
      ...item,
      service_id: item.service_id,
      professional_id: item.professional_id || null,
    }))

    return { data: await filterFavoriteServicesBySalon(favoritesWithAssociations), error: null }
  } catch (error) {
    console.error('Exception fetching favorite service IDs:', error)
    return { data: [], error: error.message }
  }
}

export const getFavoriteProfessionalIds = async (userId) => {
  try {
    if (!userId) {
      return { data: [], error: null }
    }

    if (isDemoMode()) {
      const ids = demoGetFavoriteProfessionalIds()
      return {
        data: ids.map((professional_id) => ({ professional_id, service_ids: [] })),
        error: null,
      }
    }

    const { professionals } = await loadFavorites()
    const favoritesWithAssociations = (professionals || []).map((item) => ({
      ...item,
      professional_id: item.professional_id,
      service_ids: Array.isArray(item.service_ids)
        ? item.service_ids
        : item.service_ids
          ? [item.service_ids]
          : [],
    }))

    return { data: await filterFavoriteProfessionalsBySalon(favoritesWithAssociations), error: null }
  } catch (error) {
    console.error('Exception fetching favorite professional IDs:', error)
    return { data: [], error: error.message }
  }
}

export const addAppointmentToFavorites = async (userId, appointmentData) => {
  try {
    if (!userId || !appointmentData) {
      return { success: false, error: 'User ID and appointment data are required' }
    }

    if (isDemoMode()) {
      return demoAddFavoriteAppointment(appointmentData)
    }

    const appointmentId = appointmentIdFrom(appointmentData)
    if (appointmentId) {
      const { appointments } = await loadFavorites()
      const already = appointments.some(
        (row) => String(row.appointment_id) === String(appointmentId) || String(row.id) === String(appointmentId)
      )
      if (!already) {
        await api.toggleFavoriteAppointment({ appointmentId })
      }
      return { success: true, error: null }
    }

    // Pre-booking favorite: save review snapshot immediately
    await api.toggleFavoriteAppointment({ appointmentData })
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception adding appointment to favorites:', error)
    return { success: false, error: error.message }
  }
}

export const removeAppointmentFromFavorites = async (userId, appointmentDataHash) => {
  try {
    if (!userId || !appointmentDataHash) {
      return { success: false, error: 'User ID and appointment data hash are required' }
    }

    if (isDemoMode()) {
      return demoRemoveFavoriteAppointment(appointmentDataHash)
    }

    const { appointments } = await loadFavorites()
    const row = appointments.find(
      (item) =>
        String(item.id) === String(appointmentDataHash) ||
        String(item.appointment_id) === String(appointmentDataHash)
    )
    if (row?.id) {
      await api.deleteFavoriteAppointment(row.id)
    } else if (row?.appointment_id) {
      await api.toggleFavoriteAppointment({ appointmentId: row.appointment_id })
    } else {
      await api.deleteFavoriteAppointment(appointmentDataHash)
    }
    return { success: true, error: null }
  } catch (error) {
    console.error('Exception removing appointment from favorites:', error)
    return { success: false, error: error.message }
  }
}

export const getFavoriteAppointments = async (userId) => {
  try {
    if (!userId) {
      return { data: [], error: null }
    }

    if (isDemoMode()) {
      const list = demoGetFavoriteAppointments()
      return {
        data: list.map((a) => ({
          id: a.hash || a.id,
          appointment_data: a,
          created_at: a.created_at || new Date().toISOString(),
        })),
        error: null,
      }
    }

    const { appointments } = await loadFavorites()
    return {
      data: await hydrateFavoriteAppointments(appointments),
      error: null,
    }
  } catch (error) {
    console.error('Exception fetching favorite appointments:', error)
    return { data: [], error: error.message }
  }
}

export const getAllFavorites = async (userId) => {
  try {
    if (isDemoMode()) {
      const services = demoGetFavoriteServiceIds().map((service_id) => ({
        service_id,
        professional_id: null,
      }))
      const professionals = demoGetFavoriteProfessionalIds().map((professional_id) => ({
        professional_id,
        service_ids: [],
      }))
      const appointments = demoGetFavoriteAppointments().map((a) => ({
        id: a.hash || a.id,
        appointment_data: a,
        created_at: a.created_at || new Date().toISOString(),
      }))
      return { services, professionals, appointments, error: null }
    }

    const [servicesResult, professionalsResult, appointmentsResult] = await Promise.all([
      getFavoriteServiceIds(userId),
      getFavoriteProfessionalIds(userId),
      getFavoriteAppointments(userId),
    ])

    return {
      services: servicesResult.data || [],
      professionals: professionalsResult.data || [],
      appointments: appointmentsResult.data || [],
      error: servicesResult.error || professionalsResult.error || appointmentsResult.error || null,
    }
  } catch (error) {
    console.error('Exception fetching all favorites:', error)
    return { services: [], professionals: [], appointments: [], error: error.message }
  }
}
