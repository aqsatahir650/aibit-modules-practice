import React, { useMemo, useState } from 'react'
import {
  buildAvailabilityEmptyMessage,
  formatAvailabilityClock,
  formatMinutesLabel,
} from '../../utils/availabilityEmptyMessage'
import { getEligibleProfessionalsForService } from '../../services/professionalService'
import { parseDurationMinutes } from './bookingModalHelpers'

function flattenCatalogServices(categories = []) {
  const out = []
  const seen = new Set()
  ;(Array.isArray(categories) ? categories : []).forEach((cat) => {
    ;(cat?.services || []).forEach((service) => {
      const id = service?.id
      if (!id || seen.has(String(id))) return
      seen.add(String(id))
      out.push({
        ...service,
        categoryName: service.categoryName || cat?.name || null,
        category: service.category || (cat ? { id: cat.id, name: cat.name } : null),
      })
    })
  })
  return out
}

function proLabel(pro) {
  return pro?.name || pro?.full_name || 'Professional'
}

/**
 * Personalized empty slots panel: message + fitting services + pro picker per service.
 */
export default function AvailabilityEmptyState({
  diagnostics = null,
  professionalName = null,
  categories = [],
  specialists = [],
  currentProfessionalId = null,
  currentServiceIds = [],
  formatPriceDisplay = null,
  hideServicePicker = false,
  onChangeProfessional = null,
  onSelectFittingService = null,
}) {
  const [showServices, setShowServices] = useState(true)
  const [expandedServiceId, setExpandedServiceId] = useState(null)
  const emptyMessage = useMemo(
    () =>
      buildAvailabilityEmptyMessage(diagnostics, {
        professionalName,
        requestedDurationMinutes: diagnostics?.requestedDurationMinutes,
      }),
    [diagnostics, professionalName],
  )

  const maxMinutes = emptyMessage.maxSelectedMinutes
  const busy = diagnostics?.summary?.blockingUserBusy || null
  const requested = Number(diagnostics?.requestedDurationMinutes) || 0
  const lockedProId =
    currentProfessionalId && String(currentProfessionalId) !== 'any'
      ? String(currentProfessionalId)
      : null

  const fittingServices = useMemo(() => {
    if (!(maxMinutes > 0) || hideServicePicker) return []
    const current = new Set((currentServiceIds || []).map(String))
    return flattenCatalogServices(categories)
      .map((service) => {
        const eligible = getEligibleProfessionalsForService(
          specialists,
          service,
          categories,
        )
        return {
          service,
          duration: parseDurationMinutes(service),
          eligible,
          currentProCanDo: lockedProId
            ? eligible.some((pro) => String(pro.id) === lockedProId)
            : false,
        }
      })
      .filter(({ service, duration, eligible }) => {
        if (!(duration > 0) || duration > maxMinutes) return false
        if (current.has(String(service.id)) && duration >= requested && requested > maxMinutes) {
          return false
        }
        // Need at least one professional who offers this service
        return eligible.length > 0
      })
      .sort((a, b) => {
        // Prefer services current professional can still do
        if (a.currentProCanDo !== b.currentProCanDo) return a.currentProCanDo ? -1 : 1
        return (
          a.duration - b.duration ||
          String(a.service.name || '').localeCompare(String(b.service.name || ''))
        )
      })
      .slice(0, 12)
  }, [
    categories,
    currentServiceIds,
    hideServicePicker,
    lockedProId,
    maxMinutes,
    requested,
    specialists,
  ])

  const reasonTone =
    emptyMessage.emptyReason === 'SALON_CLOSED' || emptyMessage.emptyReason === 'LEAD_TIME'
      ? 'slate'
      : emptyMessage.emptyReason === 'INSUFFICIENT_REMAINING_DURATION' ||
          emptyMessage.emptyReason === 'USER_OVERLAP_ONLY' ||
          emptyMessage.emptyReason === 'DURATION_EXCEEDS_SHIFT'
        ? 'amber'
        : 'slate'

  const toneClass =
    reasonTone === 'amber'
      ? {
          wrap: 'border-amber-200/80 bg-gradient-to-b from-amber-50 to-white',
          iconWrap: 'bg-amber-100 text-amber-700',
          badge: 'bg-amber-100 text-amber-800 border-amber-200',
          pill: 'bg-white text-amber-900 border-amber-200',
        }
      : {
          wrap: 'border-slate-200 bg-gradient-to-b from-slate-50 to-white',
          iconWrap: 'bg-slate-100 text-slate-600',
          badge: 'bg-slate-100 text-slate-700 border-slate-200',
          pill: 'bg-white text-slate-800 border-slate-200',
        }

  const applyServiceWithPro = (service, professional) => {
    if (typeof onSelectFittingService !== 'function' || !service?.id || !professional?.id) return
    onSelectFittingService(service, professional)
  }

  const handleServicePress = (item) => {
    const { service, eligible, currentProCanDo } = item
    const sid = String(service.id)

    // One eligible pro → apply immediately
    if (eligible.length === 1) {
      applyServiceWithPro(service, eligible[0])
      return
    }

    // Current pro can do it and list is collapsed → keep current pro
    if (currentProCanDo && expandedServiceId !== sid) {
      const currentPro = eligible.find((pro) => String(pro.id) === lockedProId)
      if (currentPro) {
        // Still expand so user can switch, but also allow quick confirm via same tap expand
        setExpandedServiceId(sid)
        return
      }
    }

    setExpandedServiceId((prev) => (prev === sid ? null : sid))
  }

  return (
    <div
      className={`h-full overflow-y-auto overscroll-contain p-3 sm:p-3.5 ${toneClass.wrap}`}
    >
      <div className="flex flex-col items-stretch gap-3 min-h-full justify-center">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${toneClass.iconWrap}`}
            aria-hidden
          >
            <i className="far fa-clock text-sm" />
          </div>
          <div className="min-w-0 flex-1 text-left">
            <p className="text-sm font-bold text-slate-900 leading-snug">{emptyMessage.title}</p>
            {busy?.start && busy?.end ? (
              <span
                className={`mt-1.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${toneClass.pill}`}
              >
                Existing visit · {formatAvailabilityClock(busy.start)}–{formatAvailabilityClock(busy.end)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5 text-left">
          {(emptyMessage.lines || []).slice(0, 3).map((line, idx) => (
            <p key={`empty-line-${idx}`} className="text-xs leading-relaxed text-slate-600">
              {line}
            </p>
          ))}
        </div>

        {maxMinutes != null && maxMinutes > 0 ? (
          <div
            className={`inline-flex self-start items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${toneClass.badge}`}
          >
            <i className="fas fa-hourglass-half text-[10px]" aria-hidden />
            {emptyMessage.emptyReason === 'USER_OVERLAP_ONLY'
              ? `Up to ${formatMinutesLabel(maxMinutes)} free after your visit`
              : `Up to ${formatMinutesLabel(maxMinutes)} free on this day`}
          </div>
        ) : null}

        <div className="flex flex-col gap-2 pt-0.5">
          {fittingServices.length > 0 && typeof onSelectFittingService === 'function' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowServices((v) => !v)
                  setExpandedServiceId(null)
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5 text-xs font-bold text-primary hover:bg-primary/10 transition"
              >
                <i className={`fas ${showServices ? 'fa-chevron-up' : 'fa-scissors'} text-[10px]`} />
                {showServices
                  ? 'Hide fitting services'
                  : `Services ≤ ${formatMinutesLabel(maxMinutes)}`}
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold">
                  {fittingServices.length}
                </span>
              </button>

              {showServices ? (
                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 space-y-1 shadow-sm">
                  {fittingServices.map((item) => {
                    const { service, duration, eligible, currentProCanDo } = item
                    const sid = String(service.id)
                    const isOpen = expandedServiceId === sid
                    return (
                      <div
                        key={sid}
                        className={`rounded-lg ${isOpen ? 'bg-slate-50 ring-1 ring-primary/20' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => handleServicePress(item)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 transition"
                        >
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-slate-900 truncate">
                              {service.name}
                            </span>
                            <span className="block text-[10px] text-slate-500">
                              {formatMinutesLabel(duration)}
                              {service.categoryName ? ` · ${service.categoryName}` : ''}
                              {` · ${eligible.length} pro${eligible.length === 1 ? '' : 's'}`}
                              {currentProCanDo ? ' · your pro' : ''}
                            </span>
                          </span>
                          <span className="flex flex-shrink-0 items-center gap-2">
                            <span className="text-[11px] font-bold text-primary tabular-nums">
                              {typeof formatPriceDisplay === 'function'
                                ? formatPriceDisplay(service.price)
                                : service.price != null
                                  ? `$${service.price}`
                                  : ''}
                            </span>
                            {eligible.length > 1 ? (
                              <i
                                className={`fas fa-chevron-${isOpen ? 'up' : 'down'} text-[9px] text-slate-400`}
                                aria-hidden
                              />
                            ) : null}
                          </span>
                        </button>

                        {isOpen && eligible.length > 0 ? (
                          <div className="px-2 pb-2 space-y-1">
                            <p className="px-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Select professional
                            </p>
                            {eligible.map((pro) => {
                              const isCurrent = lockedProId && String(pro.id) === lockedProId
                              return (
                                <button
                                  key={String(pro.id)}
                                  type="button"
                                  onClick={() => applyServiceWithPro(service, pro)}
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                                    isCurrent
                                      ? 'border-primary/40 bg-primary/5'
                                      : 'border-slate-200 bg-white hover:border-primary/30 hover:bg-white'
                                  }`}
                                >
                                  <span className="min-w-0">
                                    <span className="block text-xs font-semibold text-slate-900 truncate">
                                      {proLabel(pro)}
                                    </span>
                                    {isCurrent ? (
                                      <span className="block text-[10px] text-primary font-medium">
                                        Currently selected
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="flex-shrink-0 text-[10px] font-bold text-primary">
                                    Choose
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </>
          ) : null}

          {emptyMessage.suggestChangeProfessional &&
          typeof onChangeProfessional === 'function' ? (
            <button
              type="button"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2.5 text-xs font-bold text-white hover:opacity-90 transition"
              onClick={() => onChangeProfessional(emptyMessage.bestAlternative)}
            >
              <i className="fas fa-user-friends text-[10px]" aria-hidden />
              Change professional
              {emptyMessage.bestAlternative?.professionalName
                ? ` · ${emptyMessage.bestAlternative.professionalName}`
                : ''}
              {emptyMessage.maxAlternativeMinutes != null
                ? ` (≤ ${formatMinutesLabel(emptyMessage.maxAlternativeMinutes)})`
                : ''}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
