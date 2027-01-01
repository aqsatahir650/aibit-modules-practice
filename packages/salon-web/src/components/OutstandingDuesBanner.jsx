import React, { useCallback, useEffect, useState } from 'react'
import {
  fetchOutstandingFeesSummary,
  hasOutstandingBalance,
  emptyOutstandingSummary,
} from '../services/outstandingFeesService'
import { formatPriceFromUSD } from '../utils/currencyUtils'
import { useCurrency } from '../contexts/CurrencyContext'

/**
 * Always-on outstanding cancel/reschedule dues banner (BUG-027).
 * Visible whenever totalUsd > 0; stronger copy when booking is soft-locked.
 */
export default function OutstandingDuesBanner({
  enabled = true,
  onPayDues,
  className = '',
}) {
  const { currency } = useCurrency()
  const [summary, setSummary] = useState(emptyOutstandingSummary())
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(
    async ({ force = false } = {}) => {
      if (!enabled) {
        setSummary(emptyOutstandingSummary())
        return
      }
      setLoading(true)
      const { data } = await fetchOutstandingFeesSummary({ force })
      setSummary(data || emptyOutstandingSummary())
      setLoading(false)
    },
    [enabled],
  )

  useEffect(() => {
    refresh({ force: true })
  }, [refresh])

  useEffect(() => {
    if (!enabled) return undefined
    const onChanged = () => refresh({ force: true })
    window.addEventListener('outstandingFeesPaid', onChanged)
    window.addEventListener('outstandingFeesChanged', onChanged)
    window.addEventListener('focus', onChanged)
    return () => {
      window.removeEventListener('outstandingFeesPaid', onChanged)
      window.removeEventListener('outstandingFeesChanged', onChanged)
      window.removeEventListener('focus', onChanged)
    }
  }, [enabled, refresh])

  if (!enabled || !hasOutstandingBalance(summary)) return null

  const locked = Boolean(summary.blocksNewBooking)
  const count = Number(summary.openAppointmentCount || 0)
  const softLimit = Number(summary.softLimit || 3)

  return (
    <div
      className={`mx-4 mb-4 rounded-xl border px-3.5 py-3 ${
        locked
          ? 'border-amber-300 bg-amber-50'
          : 'border-slate-200 bg-slate-50'
      } ${className}`}
      role="status"
    >
      <div className="flex items-start gap-3">
        <div
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
            locked ? 'bg-amber-100 text-amber-700' : 'bg-white text-slate-600'
          }`}
        >
          <i className={`fas ${locked ? 'fa-lock' : 'fa-receipt'} text-sm`} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-slate-900">
              {formatPriceFromUSD(summary.totalUsd, currency)} in cancel and reschedule fees
            </p>
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
              {count} of {softLimit}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            Policy fees on {count} appointment{count === 1 ? '' : 's'}
            {locked ? ' · Booking locked until paid' : ''}
            {'. '}not your unpaid service totals
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Service balances marked Unpaid (Cash) are paid at the salon
          </p>
        </div>
        <button
          type="button"
          onClick={() => onPayDues?.(summary)}
          disabled={loading}
          className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          Pay dues
        </button>
      </div>
    </div>
  )
}
