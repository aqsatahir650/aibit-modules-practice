import React, { useEffect, useMemo, useState } from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import {
  fetchAllPolicyFeeChargesForAppointment,
  fetchAppointmentRefundTotal,
  formatRescheduleFeeLabel,
} from '../../services/appointmentPaymentService'
import { getCancellationPolicy } from '../../services/cancellationPolicyService'
import { getReschedulePolicy } from '../../services/reschedulePolicyService'
import {
  formatCancelRefundPolicyNote,
  formatReschedulePolicyNote,
} from '../../utils/refundPolicyNote'
import { resolveEffectivePaymentStatus } from './dashboardUtils'
import { getAppointmentVisitAmountUSD } from '../../utils/visitShareAmount'

const SummaryRow = ({ label, value, valueColor }) => (
  <div className="flex justify-between items-center py-2 gap-3">
    <span className="text-sm font-medium text-[#374151]">{label}</span>
    <span
      className="text-sm font-bold text-right break-words"
      style={{ color: valueColor || '#111827' }}
    >
      {value}
    </span>
  </div>
)

const getFeeCollectionStatus = (row) => String(row?.collection_status || '').toLowerCase()

const feeStatusMeta = (collectionStatus) => {
  const status = String(collectionStatus || '').toLowerCase()
  if (status === 'outstanding') return { label: 'Due', color: '#D97706', bg: '#FEF3C7' }
  if (status === 'waived') return { label: 'Waived', color: '#059669', bg: '#ECFDF5' }
  return { label: 'Paid', color: '#059669', bg: '#D1FAE5' }
}

/**
 * Package-level cancel / reschedule fees, refund, and payment status.
 * Shown once on the package card — not inside individual day visit details
 * (Reschedule all applies to the whole package).
 */
export default function PackageSettlementSummary({
  primaryBooking,
  visits = null,
  currency,
  active = true,
}) {
  const [feeRows, setFeeRows] = useState([])
  const [refundAmountUsd, setRefundAmountUsd] = useState(0)
  const [cancelPolicyNote, setCancelPolicyNote] = useState(null)
  const [reschedulePolicyNote, setReschedulePolicyNote] = useState(null)

  useEffect(() => {
    if (!active || !primaryBooking?.id) {
      setFeeRows([])
      setRefundAmountUsd(0)
      setCancelPolicyNote(null)
      setReschedulePolicyNote(null)
      return
    }
    let cancelled = false
    const load = async () => {
      const [feeResult, refundResult, cancelPolicy, reschedulePolicy] = await Promise.all([
        fetchAllPolicyFeeChargesForAppointment(primaryBooking),
        fetchAppointmentRefundTotal(primaryBooking),
        getCancellationPolicy().catch(() => null),
        getReschedulePolicy().catch(() => null),
      ])
      if (cancelled) return
      setFeeRows(Array.isArray(feeResult?.rows) ? feeResult.rows : [])
      setRefundAmountUsd(Number(refundResult?.amountUsd) || 0)
      setCancelPolicyNote(formatCancelRefundPolicyNote(cancelPolicy))
      setReschedulePolicyNote(formatReschedulePolicyNote(reschedulePolicy))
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
  }, [active, primaryBooking?.id, primaryBooking?.notes])

  const cancellationFees = useMemo(
    () => (feeRows || []).filter((row) => row?.payment_type === 'cancellation_fee'),
    [feeRows],
  )

  const rescheduleFees = useMemo(
    () => (feeRows || []).filter((row) => row?.payment_type === 'reschedule_fee'),
    [feeRows],
  )

  const effectivePaymentStatus = resolveEffectivePaymentStatus(primaryBooking)
  const paymentMethod =
    primaryBooking?.payment_method ||
    primaryBooking?.paymentMethod ||
    primaryBooking?.primaryBooking?.payment_method ||
    'cash'
  const paymentMethodSuffix = paymentMethod === 'card' ? ' (Card)' : ' (Cash)'
  const paymentStatusLabel =
    effectivePaymentStatus === 'refunded'
      ? 'Refunded'
      : effectivePaymentStatus === 'partial'
        ? 'Partially refunded'
        : effectivePaymentStatus === 'paid'
          ? 'Paid'
          : 'Unpaid'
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

  const showRefund =
    refundAmountUsd > 0 &&
    (effectivePaymentStatus === 'partial' || effectivePaymentStatus === 'refunded')

  const visitList = Array.isArray(visits) && visits.length ? visits : [primaryBooking].filter(Boolean)
  const completedVisitShareUsd = visitList
    .filter((v) => String(v?.status || '').toLowerCase() === 'completed')
    .reduce((sum, v) => sum + getAppointmentVisitAmountUSD(v), 0)
  const retainedFeesUsd = [...cancellationFees, ...rescheduleFees].reduce((sum, row) => {
    const status = getFeeCollectionStatus(row)
    if (status === 'waived' || status === 'outstanding') return sum
    return sum + (Number(row.amount_usd) || 0)
  }, 0)
  const retainedPackageUsd = Math.max(
    0,
    Math.round((completedVisitShareUsd + retainedFeesUsd - (showRefund ? refundAmountUsd : 0)) * 100) /
      100,
  )
  const showRetained =
    completedVisitShareUsd > 0.009 || retainedFeesUsd > 0.009 || showRefund

  const paymentRef =
    primaryBooking?.payment_reference_id ||
    primaryBooking?.paymentReferenceId ||
    primaryBooking?.primaryBooking?.payment_reference_id ||
    null

  if (!primaryBooking?.id) return null

  const status = String(primaryBooking?.status || '').toLowerCase()
  const isCancelledLike = status === 'cancelled' || status === 'canceled'

  if (cancellationFees.length === 0 && rescheduleFees.length === 0 && !showRefund && !showRetained) {
    if (
      !isCancelledLike &&
      effectivePaymentStatus !== 'partial' &&
      effectivePaymentStatus !== 'refunded'
    ) {
      return null
    }
  }

  const showReschedulePolicy = rescheduleFees.length > 0
  const showCancelPolicy = cancellationFees.length > 0 || showRefund
  const allPolicyFees = [...rescheduleFees, ...cancellationFees]
  const outstandingFeesUsd = allPolicyFees.reduce((sum, row) => {
    if (getFeeCollectionStatus(row) !== 'outstanding') return sum
    return sum + (Number(row.amount_usd) || 0)
  }, 0)
  const hasPolicyFees = allPolicyFees.length > 0

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 mb-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
        Package payment
      </p>
      {hasPolicyFees ? (
        <p className="text-xs text-slate-500 mb-1">
          Policy fees are separate from visit service totals.
        </p>
      ) : null}
      {rescheduleFees.map((row, index) => {
        const status = feeStatusMeta(row.collection_status)
        const amount =
          getFeeCollectionStatus(row) === 'waived' ? 0 : Number(row.amount_usd) || 0
        return (
          <div key={row.id || `reschedule-fee-${index}`} className="pb-1">
            <SummaryRow
              label={formatRescheduleFeeLabel(index, rescheduleFees.length)}
              value={formatPriceFromUSD(amount, currency)}
            />
            <div className="flex items-center justify-between gap-2 -mt-1 mb-1">
              <span
                className="inline-flex rounded-md px-2 py-0.5 text-xs font-semibold"
                style={{ color: status.color, backgroundColor: status.bg }}
              >
                {status.label}
              </span>
              {row.booking_reference_id ? (
                <p className="text-[11px] text-[#9CA3AF] text-right break-all">
                  {row.booking_reference_id}
                </p>
              ) : null}
            </div>
          </div>
        )
      })}
      {showReschedulePolicy && reschedulePolicyNote ? (
        <p className="pb-2 mb-1 text-xs leading-relaxed text-slate-500">
          {reschedulePolicyNote}
        </p>
      ) : null}
      {cancellationFees.map((row, index) => {
        const status = feeStatusMeta(row.collection_status)
        const amount =
          getFeeCollectionStatus(row) === 'waived' ? 0 : Number(row.amount_usd) || 0
        return (
          <div key={row.id || `cancel-fee-${index}`} className="pb-1">
            <SummaryRow
              label="Cancellation fee"
              value={formatPriceFromUSD(amount, currency)}
            />
            <div className="flex items-center justify-between gap-2 -mt-1 mb-1">
              <span
                className="inline-flex rounded-md px-2 py-0.5 text-xs font-semibold"
                style={{ color: status.color, backgroundColor: status.bg }}
              >
                {status.label}
              </span>
              {row.booking_reference_id ? (
                <p className="text-[11px] text-[#9CA3AF] text-right break-all">
                  {row.booking_reference_id}
                </p>
              ) : null}
            </div>
          </div>
        )
      })}
      {hasPolicyFees ? (
        <>
          <SummaryRow
            label="Fees due"
            value={formatPriceFromUSD(outstandingFeesUsd, currency)}
            valueColor={outstandingFeesUsd > 0 ? '#DC2626' : '#059669'}
          />
          <p className="text-xs text-slate-500 mb-1">
            {outstandingFeesUsd > 0
              ? 'Pay via Pay dues or at the salon. Visit service totals are separate.'
              : 'Policy fees settled. Visit service totals are separate.'}
          </p>
        </>
      ) : null}
      {showRefund ? (
        <SummaryRow
          label="Refunded Amount"
          value={formatPriceFromUSD(refundAmountUsd, currency)}
          valueColor="#6B7280"
        />
      ) : null}
      {showRetained ? (
        <SummaryRow
          label="Retained (visit shares + fees)"
          value={formatPriceFromUSD(retainedPackageUsd, currency)}
          valueColor="#111827"
        />
      ) : null}
      {showCancelPolicy && cancelPolicyNote ? (
        <p className="pb-2 mb-1 text-xs leading-relaxed text-slate-500">
          {cancelPolicyNote}
        </p>
      ) : null}
      <SummaryRow
        label="Payment Status"
        value={paymentStatusDisplay}
        valueColor={paymentStatusColor}
      />
      {paymentRef ? (
        <p className="text-xs text-[#9CA3AF] mt-1 text-right break-all">
          Package payment {paymentRef}
        </p>
      ) : null}
    </div>
  )
}
