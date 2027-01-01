import React, { useState, useEffect, useRef, useMemo } from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import {
  getPaymentStatusBadgeClass,
  groupBookingsForDisplay,
  isOfferDealBooking,
  getDealProfessionalsForReview,
  getDealReviewKey,
  findDealSiblingBookings,
  areAllPackageVisitsCompleted,
  getBookingTaxBreakdown,
  isRescheduleSupersededBooking,
  isClosedForReschedule,
  resolveEffectivePaymentStatus,
  formatTimeFromDB,
} from './dashboardUtils'
import {
  fetchAllPolicyFeeChargesForAppointment,
  fetchAppointmentRefundTotal,
  formatRescheduleFeeLabel,
} from '../../services/appointmentPaymentService'

/** Fees are only still owed when explicitly outstanding; otherwise settled/paid/waived. */
const isOutstandingFeeStatus = (status) => String(status || '').toLowerCase() === 'outstanding'
const isWaivedFeeStatus = (status) => String(status || '').toLowerCase() === 'waived'

const policyFeeBaseLabel = (paymentType, index = 0, total = 1) => {
  if (paymentType === 'reschedule_fee') return formatRescheduleFeeLabel(index, total)
  if (paymentType === 'cancellation_fee') return 'Cancellation fee'
  if (paymentType) return String(paymentType).replace(/_/g, ' ')
  return 'Fee'
}

const feeStatusMeta = (collectionStatus) => {
  if (isOutstandingFeeStatus(collectionStatus)) {
    return { label: 'Due', color: '#D97706' }
  }
  if (isWaivedFeeStatus(collectionStatus)) {
    return { label: 'Waived', color: '#059669' }
  }
  return { label: 'Paid', color: '#059669' }
}

const getRescheduleCount = (notes) => {
  const match = String(notes || '').match(/\[RESCHEDULE_COUNT:(\d+)\]/)
  if (!match) return 0
  const n = parseInt(match[1], 10)
  return Number.isNaN(n) ? 0 : n
}

const DETAILS_STATUS_STYLES = {
  confirmed: { bg: '#DBEAFE', text: '#2563EB', label: 'Confirmed' },
  upcoming: { bg: '#DBEAFE', text: '#2563EB', label: 'Confirmed' },
  pending: { bg: '#DBEAFE', text: '#2563EB', label: 'Confirmed' },
  rescheduled: { bg: '#F3E8FF', text: '#7C3AED', label: 'Rescheduled' },
  cancelled: { bg: '#FEE2E2', text: '#DC2626', label: 'Cancelled' },
  completed: { bg: '#D1FAE5', text: '#059669', label: 'Completed' },
  missed: { bg: '#FFEDD5', text: '#EA580C', label: 'Missed' },
}

const getDetailsAppointmentId = (booking) => {
  const ref = booking?.reference_id
  if (ref) return String(ref)
  const id = String(booking?.id || '')
  return id.length >= 8 ? `#${id.slice(0, 8).toUpperCase()}` : '#----'
}

const getDetailsMainParentLine = (booking) => {
  const mainRef =
    booking?.main_reference_id ||
    booking?.main_booking?.reference_id ||
    null
  if (!mainRef) return null
  const type =
    booking?.main_booking_type ||
    booking?.main_booking?.booking_type ||
    null
  const label =
    booking?.main_booking?.label ||
    (type === 'package'
      ? 'Package'
      : type === 'multi_visit'
        ? 'Multi-visit'
        : type === 'single'
          ? 'Single'
          : String(mainRef).startsWith('SING-')
            ? 'Single'
            : String(mainRef).startsWith('BUN-')
              ? 'Multi-visit'
              : null)
  return label ? `Part of ${mainRef} (${label})` : `Part of ${mainRef}`
}

const formatDetailsDate = (value) => {
  if (!value) return ''
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

// booking.time is either "HH:MM:SS" from the DB or a { slot: "10:00 AM" } object
const formatDetailsTime = (value) => {
  if (!value) return ''
  const raw = typeof value === 'string' ? value : value.slot || value.time || value.label || ''
  const text = String(raw).trim()
  if (!text) return ''
  if (/am|pm/i.test(text)) return text.toUpperCase().replace(/\s+/g, ' ')

  const parts = text.split(':')
  const hours = parseInt(parts[0] || '', 10)
  const minutes = parseInt(parts[1] || '0', 10)
  if (Number.isNaN(hours)) return text
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = ((hours + 11) % 12) + 1
  return `${hour12}:${String(Number.isNaN(minutes) ? 0 : minutes).padStart(2, '0')} ${suffix}`
}

const SummaryRow = ({ label, value, valueColor, emphasize, pill = null }) => (
  <div className={`flex justify-between items-center gap-2 ${emphasize ? 'py-2' : 'py-1.5'}`}>
    <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0 pr-2">
      <span
        className={`${
          emphasize
            ? 'text-[14px] font-bold text-[#111827]'
            : 'text-[13px] font-medium text-[#4B5563]'
        }`}
      >
        {label}
      </span>
      {pill}
    </div>
    <span
      className={`shrink-0 text-right break-words ${
        emphasize ? 'text-base font-extrabold' : 'text-[13px] font-semibold'
      }`}
      style={{ color: valueColor || '#111827' }}
    >
      {value}
    </span>
  </div>
)

const SectionTitle = ({ children }) => (
  <p className="m-0 mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#6B7280]">
    {children}
  </p>
)

const StatusPill = ({ label, color, bg }) => (
  <span
    className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold"
    style={{ color, backgroundColor: bg }}
  >
    {label}
  </span>
)

const SectionCard = ({ children }) => (
  <div className="rounded-xl border border-[#EEF2F7] bg-[#F9FAFB] px-3 pt-2.5 pb-2">
    {children}
  </div>
)

export default function AppointmentDetailsPanel({
  booking,
  currency,
  active,
  total,
  duration,
  parseServiceDuration,
  calculateServiceTimeRange,
  professionalName,
  salonCancellationMessage,
  isCancelled,
  isRefunded,
  /** When true, hide fee / payment settlement (kept for callers; list uses false to match app). */
  hideSettlementRows = false,
}) {
  const [feeRows, setFeeRows] = useState([])
  const [refundAmountUsd, setRefundAmountUsd] = useState(0)

  useEffect(() => {
    if (!active || !booking?.id) {
      setFeeRows([])
      setRefundAmountUsd(0)
      return
    }
    let cancelled = false
    const load = async () => {
      const [feeResult, refundResult] = await Promise.all([
        fetchAllPolicyFeeChargesForAppointment(booking),
        fetchAppointmentRefundTotal(booking),
      ])
      if (cancelled) return
      setFeeRows(Array.isArray(feeResult?.rows) ? feeResult.rows : [])
      setRefundAmountUsd(Number(refundResult?.amountUsd) || 0)
    }
    load()
    const onFeesChanged = () => load()
    window.addEventListener('outstandingFeesPaid', onFeesChanged)
    window.addEventListener('outstandingFeesChanged', onFeesChanged)
    return () => {
      cancelled = true
      window.removeEventListener('outstandingFeesPaid', onFeesChanged)
      window.removeEventListener('outstandingFeesChanged', onFeesChanged)
    }
  }, [active, booking?.id, booking?.notes])

  const closedForReschedule =
    isClosedForReschedule(booking) || isRescheduleSupersededBooking(booking)

  // Package / group: fees on package card (Reschedule all). Otherwise:
  // real cancel shows both fee types; closed-for-reschedule hides reschedule lines.
  const visibleFeeRows = useMemo(() => {
    if (hideSettlementRows) return []
    let rows
    if (closedForReschedule) {
      rows = feeRows.filter((row) => row?.payment_type === 'cancellation_fee')
    } else {
      rows = feeRows.filter((row) =>
        ['reschedule_fee', 'cancellation_fee'].includes(row?.payment_type)
      )
    }
    return [...rows].sort(
      (a, b) =>
        new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
    )
  }, [feeRows, closedForReschedule, hideSettlementRows])

  const services = Array.isArray(booking?.services) ? booking.services : []
  const serviceCount = services.length
  const status = String(booking?.status || '').toLowerCase()
  const normalizedStatus =
    status === 'canceled' || status === 'cancelled'
      ? 'cancelled'
      : status === 'no_show'
        ? 'missed'
        : status
  // Terminal statuses win (Cancelled/Completed/Missed) — match mobile cancel-tab details
  const statusKey =
    normalizedStatus === 'cancelled' ||
    normalizedStatus === 'completed' ||
    normalizedStatus === 'missed'
      ? normalizedStatus
      : closedForReschedule || booking?.rescheduleTag
        ? 'rescheduled'
        : normalizedStatus || 'upcoming'
  const statusStyle = DETAILS_STATUS_STYLES[statusKey] || DETAILS_STATUS_STYLES.confirmed
  const rescheduleFeeCount = visibleFeeRows.filter((r) => r?.payment_type === 'reschedule_fee').length
  const rescheduleCount = Math.max(getRescheduleCount(booking.notes), rescheduleFeeCount)

  const primary = booking?.primaryBooking || booking?.packagePrimary || null
  const paymentMethod =
    booking.payment_method ||
    booking.paymentMethod ||
    primary?.payment_method ||
    primary?.paymentMethod ||
    'cash'
  const paymentMethodSuffix = paymentMethod === 'card' ? ' (Card)' : ' (Cash)'
  const effectivePaymentStatus = resolveEffectivePaymentStatus(booking)
  const paymentStatusLabel =
    effectivePaymentStatus === 'refunded'
      ? 'Refunded'
      : effectivePaymentStatus === 'partial'
        ? 'Partially refunded'
        : effectivePaymentStatus === 'paid'
          ? 'Paid'
          : 'Unpaid'
  // Match mobile: partial = amber; refunded = blue; Card suffix on partial (not on full refund)
  const paymentStatusColor =
    effectivePaymentStatus === 'refunded'
      ? '#1D4ED8'
      : effectivePaymentStatus === 'partial'
        ? '#D97706'
        : effectivePaymentStatus === 'paid'
          ? '#059669'
          : '#EA580C'
  const paymentStatusDisplay =
    effectivePaymentStatus === 'refunded'
      ? paymentStatusLabel
      : `${paymentStatusLabel}${paymentMethodSuffix}`

  const showSalonMessage = isCancelled || isRefunded || !!salonCancellationMessage

  // Scroll the services list once it gets long instead of stretching the card
  const scrollServices = serviceCount > 3
  const taxBreakdown = getBookingTaxBreakdown(booking, total)
  const displayTotal = taxBreakdown?.total != null ? taxBreakdown.total : total
  const outstandingFeesUsd = visibleFeeRows.reduce((sum, row) => {
    if (!isOutstandingFeeStatus(row?.collection_status)) return sum
    return sum + (Number(row.amount_usd) || 0)
  }, 0)
  const settledPolicyFeesUsd = visibleFeeRows.reduce((sum, row) => {
    if (isOutstandingFeeStatus(row?.collection_status)) return sum
    return sum + (Number(row.amount_usd) || 0)
  }, 0)
  const serviceStillOwedUsd =
    effectivePaymentStatus === 'paid' || effectivePaymentStatus === 'refunded'
      ? 0
      : Number(taxBreakdown.total) || 0
  // Outstanding = policy dues only; service balance stays under Service payment.
  const amountDueUsd = Math.max(0, outstandingFeesUsd)
  const hasPolicyFees = visibleFeeRows.length > 0
  const serviceStatusPill =
    effectivePaymentStatus === 'refunded'
      ? { label: 'Refunded', color: '#1D4ED8', bg: '#DBEAFE' }
      : effectivePaymentStatus === 'partial'
        ? { label: 'Partially refunded', color: '#D97706', bg: '#FEF3C7' }
        : effectivePaymentStatus === 'paid'
          ? { label: 'Paid', color: '#059669', bg: '#D1FAE5' }
          : { label: 'Unpaid', color: '#EA580C', bg: '#FFEDD5' }
  const outstandingNote = (() => {
    if (amountDueUsd <= 0.009) {
      if (settledPolicyFeesUsd > 0) {
        return 'Policy fees settled. Service balance is listed separately above.'
      }
      return 'No policy fees due. Service balance is listed separately above.'
    }
    return 'Policy fees still due — pay via Pay dues or at the salon. Service balance is separate.'
  })()

  const getServiceProfessional = (service) => {
    const forcedPrimaryName =
      serviceCount === 1 && booking.professionalData?.primary?.name
        ? booking.professionalData.primary.name
        : null
    const name =
      forcedPrimaryName ||
      service.professional?.name ||
      (booking.professionalData?.professionals || []).find(
        (p) => p && (p.id === service.professional_id || p.id === service.professional?.id),
      )?.name ||
      booking.professionalData?.primary?.name ||
      (booking.professionalData?.professionals || [])[0]?.name ||
      booking.specialist?.name ||
      professionalName
    if (!name || name === 'N/A') return null
    const role =
      service.professional?.role ||
      service.professional?.specialty ||
      booking.specialist?.role ||
      booking.specialist?.specialty
    return role ? `with ${name} - ${role}` : `with ${name}`
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      {/* Summary */}
      <div className="px-4 pt-4 pb-3 border-b border-[#F3F4F6]">
        <div className="flex items-center gap-2 flex-wrap mb-2.5">
          <span className="text-[15px] font-bold text-[#111827]">
            {getDetailsAppointmentId(booking)}
          </span>
          {/* Skip Cancelled/Completed here — already shown once on the card/package header */}
          {statusKey !== 'cancelled' && statusKey !== 'completed' ? (
            <span
              className="text-xs font-semibold px-2.5 py-1 rounded-md"
              style={{ backgroundColor: statusStyle.bg, color: statusStyle.text }}
            >
              {statusStyle.label}
            </span>
          ) : null}
        </div>
        {getDetailsMainParentLine(booking) ? (
          <p className="text-[12px] text-[#6B7280] leading-5 mb-1.5">
            {getDetailsMainParentLine(booking)}
          </p>
        ) : null}
        <p className="text-[15px] font-semibold text-[#111827] leading-[22px] mb-1.5">
          {formatDetailsDate(booking.date)} • {formatDetailsTime(booking.time)}
        </p>
        <p className="text-[13px] text-[#6B7280] leading-5">
          {serviceCount} service{serviceCount !== 1 ? 's' : ''} •{' '}
          {formatPriceFromUSD(displayTotal, currency)} • {duration} min
        </p>
        {rescheduleCount > 0 ? (
          <p className="text-[13px] text-[#6B7280] leading-5 mt-1">
            Rescheduled {rescheduleCount} time{rescheduleCount === 1 ? '' : 's'}
          </p>
        ) : null}
      </div>

      {/* Services — scrolls when there are many */}
      <div
        className={`bg-[#F9FAFB] px-4 py-3 ${
          scrollServices ? 'max-h-[260px] overflow-y-auto overscroll-contain' : ''
        }`}
      >
        {services.map((service, index) => {
          let cumulativeDuration = 0
          for (let i = 0; i < index; i++) {
            const prev = services[i]
            cumulativeDuration += parseServiceDuration
              ? (prev.duration_minutes || parseServiceDuration(prev.duration) || parseServiceDuration(prev))
              : 0
          }
          const serviceDuration = parseServiceDuration
            ? (service.duration_minutes || parseServiceDuration(service.duration) || parseServiceDuration(service))
            : 0

          const explicitStart =
            service.scheduled_start_time ||
            service.scheduledStartTime ||
            service.start_time ||
            booking?.segments?.[index]?.start_time
          const explicitEnd =
            service.scheduled_end_time ||
            service.scheduledEndTime ||
            service.end_time ||
            booking?.segments?.[index]?.end_time

          let start = ''
          let end = ''

          if (explicitStart && explicitEnd) {
            start = formatTimeFromDB(String(explicitStart).substring(0, 5))
            end = formatTimeFromDB(String(explicitEnd).substring(0, 5))
          } else {
            const range = calculateServiceTimeRange
              ? calculateServiceTimeRange(booking.time, cumulativeDuration, serviceDuration)
              : { start: '', end: '' }
            start = range.start
            end = range.end
          }
          const proLabel = getServiceProfessional(service)

          return (
            <div
              key={service.id || index}
              className={`rounded-xl border border-[#EEF2F7] bg-white px-3.5 py-3.5 ${
                index === services.length - 1 ? '' : 'mb-2.5'
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-1.5">
                <p className="flex-1 min-w-0 text-[15px] font-bold text-[#111827] leading-[21px]">
                  {service.name || service}
                </p>
                <p className="text-[15px] font-bold shrink-0" style={{ color: 'var(--brand-primary, #8B5CF6)' }}>
                  {formatPriceFromUSD(service.price || 0, currency)}
                </p>
              </div>
              {proLabel ? (
                <p className="text-[13px] text-[#6B7280] leading-[19px] mt-0.5">{proLabel}</p>
              ) : null}
              {start && end ? (
                <p className="text-[13px] text-[#6B7280] leading-[19px] mt-0.5">
                  {start} - {end}
                </p>
              ) : null}
            </div>
          )
        })}

        {showSalonMessage ? (
          <div className="bg-[#F3F4F6] rounded-xl p-3.5 mt-2.5">
            <p className="text-[13px] font-medium text-[#6B7280] mb-1.5">Reason</p>
            <p className="text-[13px] text-[#111827] leading-[19px]">
              {salonCancellationMessage || 'No cancellation message was provided.'}
            </p>
          </div>
        ) : null}
      </div>

      {/* Payment — card layout matches mobile Appointment Details */}
      <div className="px-4 pt-3 pb-4 border-t border-[#E5E7EB] space-y-2.5">
        {hasPolicyFees && !hideSettlementRows ? (
          <>
            <SectionCard>
              <SectionTitle>Service payment</SectionTitle>
              {taxBreakdown.subtotal > 0 &&
              (taxBreakdown.tax > 0 || taxBreakdown.discount > 0) ? (
                <SummaryRow
                  label="Subtotal"
                  value={formatPriceFromUSD(taxBreakdown.subtotal, currency)}
                />
              ) : null}
              {taxBreakdown.discount > 0 ? (
                <SummaryRow
                  label={
                    taxBreakdown.discountPercent > 0
                      ? `Discount (${taxBreakdown.discountPercent}%)`
                      : 'Discount'
                  }
                  value={`-${formatPriceFromUSD(taxBreakdown.discount, currency)}`}
                  valueColor="#059669"
                />
              ) : null}
              {taxBreakdown.tax > 0 ? (
                <SummaryRow
                  label={
                    taxBreakdown.taxPercent > 0
                      ? `Tax (${taxBreakdown.taxPercent}%)`
                      : 'Tax'
                  }
                  value={formatPriceFromUSD(taxBreakdown.tax, currency)}
                />
              ) : null}
              <SummaryRow
                label="Service total"
                value={formatPriceFromUSD(taxBreakdown.total, currency)}
              />
              <SummaryRow
                label="Balance due"
                value={formatPriceFromUSD(serviceStillOwedUsd, currency)}
                valueColor={serviceStillOwedUsd > 0 ? '#DC2626' : '#059669'}
                emphasize
                pill={
                  <StatusPill
                    label={serviceStatusPill.label}
                    color={serviceStatusPill.color}
                    bg={serviceStatusPill.bg}
                  />
                }
              />
            </SectionCard>

            <SectionCard>
              <SectionTitle>Policy fees</SectionTitle>
              {visibleFeeRows.map((row, index) => {
                const rescheduleFees = visibleFeeRows.filter(
                  (r) => r?.payment_type === 'reschedule_fee',
                )
                const rescheduleIndex =
                  row.payment_type === 'reschedule_fee'
                    ? rescheduleFees.findIndex((r) => r.id === row.id)
                    : 0
                const status = feeStatusMeta(row.collection_status)
                const amount = Number(row.amount_usd) || 0
                const displayAmount = isWaivedFeeStatus(row.collection_status)
                  ? 0
                  : amount
                const isOutstanding = isOutstandingFeeStatus(row.collection_status)
                return (
                  <SummaryRow
                    key={row.id || `fee-${row.payment_type}-${index}`}
                    label={policyFeeBaseLabel(
                      row.payment_type,
                      Math.max(0, rescheduleIndex),
                      rescheduleFees.length,
                    )}
                    value={formatPriceFromUSD(displayAmount, currency)}
                    valueColor={isOutstanding ? '#D97706' : undefined}
                    pill={
                      <StatusPill
                        label={status.label}
                        color={status.color}
                        bg={
                          status.label === 'Due'
                            ? '#FEF3C7'
                            : status.label === 'Waived'
                              ? '#ECFDF5'
                              : '#D1FAE5'
                        }
                      />
                    }
                  />
                )
              })}
            </SectionCard>

            <div
              className={`rounded-xl border px-3 py-2.5 ${
                amountDueUsd <= 0.009
                  ? 'border-[#BBF7D0] bg-[#F0FDF4]'
                  : 'border-[#FECACA] bg-[#FFF7F7]'
              }`}
            >
              <SummaryRow
                label="Total outstanding"
                value={formatPriceFromUSD(amountDueUsd, currency)}
                valueColor={amountDueUsd > 0 ? '#DC2626' : '#059669'}
                emphasize
              />
              <p className="mt-1 text-xs leading-[17px] text-[#6B7280]">{outstandingNote}</p>
            </div>
          </>
        ) : (
          <SectionCard>
            {taxBreakdown.subtotal > 0 &&
            (taxBreakdown.tax > 0 || taxBreakdown.discount > 0) ? (
              <SummaryRow
                label="Subtotal"
                value={formatPriceFromUSD(taxBreakdown.subtotal, currency)}
              />
            ) : null}
            {taxBreakdown.discount > 0 ? (
              <SummaryRow
                label={
                  taxBreakdown.discountPercent > 0
                    ? `Discount (${taxBreakdown.discountPercent}%)`
                    : 'Discount'
                }
                value={`-${formatPriceFromUSD(taxBreakdown.discount, currency)}`}
                valueColor="#059669"
              />
            ) : null}
            {taxBreakdown.tax > 0 ? (
              <SummaryRow
                label={
                  taxBreakdown.taxPercent > 0
                    ? `Tax (${taxBreakdown.taxPercent}%)`
                    : 'Tax'
                }
                value={formatPriceFromUSD(taxBreakdown.tax, currency)}
              />
            ) : null}
            <SummaryRow
              label="Total Cost"
              value={formatPriceFromUSD(taxBreakdown.total, currency)}
              valueColor="var(--brand-primary, #8B5CF6)"
              emphasize
            />
            {!hideSettlementRows ? (
              <SummaryRow
                label="Payment Status"
                value={paymentStatusDisplay}
                valueColor={paymentStatusColor}
              />
            ) : null}
          </SectionCard>
        )}
        {!hideSettlementRows &&
        refundAmountUsd > 0 &&
        (isRefunded ||
          effectivePaymentStatus === 'partial' ||
          effectivePaymentStatus === 'refunded') ? (
          <SummaryRow
            label="Refunded Amount"
            value={formatPriceFromUSD(refundAmountUsd, currency)}
            valueColor="#6B7280"
          />
        ) : null}
        {!hideSettlementRows && booking.payment_reference_id ? (
          <p className="text-[11px] text-[#9CA3AF] text-right break-all">
            {booking.payment_reference_id}
          </p>
        ) : null}
      </div>
    </div>
  )
}

