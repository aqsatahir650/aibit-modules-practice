import { useState, useEffect, useCallback, useMemo } from 'react'
import { fetchCancelPreview, fetchReschedulePreview, feeInfoFromPreview } from './cancelPolicy'

function cancelBlockReasonFromPreview(cached) {
  if (!cached) return null
  if (cached.canCancel) return 'none'
  if (cached.offerBlocks) return 'offerBlocked'
  if (cached.cutoffBlocked) return 'cutoff'
  if (cached.hoursUntil != null && Number(cached.hoursUntil) <= 0) return 'past'
  return 'blocked'
}

function rescheduleBlockReasonFromPreview(cached) {
  if (!cached) return null
  if (cached.canReschedule) return 'none'
  if (cached.offerBlocks) return 'offerBlocked'
  if (cached.cutoffBlocked) return 'cutoff'
  if (cached.maxReached) return 'maxReschedules'
  if (cached.hoursUntil != null && Number(cached.hoursUntil) <= 0) return 'past'
  return 'blocked'
}

/**
 * Prefetch cancel/reschedule previews for appointment/booking ids.
 * Server preview is authoritative; helpers only map API fields for UI.
 *
 * itemsKey (sorted ids) re-fetches when the set of upcoming ids changes —
 * e.g. after reschedule replace — even if list length stays the same.
 * Pass refreshKey to force a full refresh (focus / pull-to-refresh).
 */
export function usePolicyPreviews(
  items,
  getId = (item) => item?.id,
  currency = 'USD',
  { refreshKey = 0 } = {},
) {
  const [byId, setById] = useState({})

  const itemsKey = useMemo(() => {
    const list = Array.isArray(items) ? items : []
    return list
      .map((item) => getId(item))
      .filter(Boolean)
      .map(String)
      .sort()
      .join('|')
  }, [items, getId])

  useEffect(() => {
    const list = (Array.isArray(items) ? items : []).filter((item) => getId(item))
    if (!list.length) return undefined
    let cancelled = false
    ;(async () => {
      // Always pull fresh for current upcoming set (covers post-reschedule new ids)
      const next = {}
      await Promise.all(
        list.slice(0, 40).map(async (item) => {
          const id = String(getId(item))
          const [cancel, reschedule] = await Promise.all([
            fetchCancelPreview(id),
            fetchReschedulePreview(id),
          ])
          if (cancelled) return
          next[id] = {
            cancel,
            reschedule: reschedule
              ? { ...reschedule, feeAlreadyPaid: false }
              : reschedule,
          }
        }),
      )
      if (!cancelled) setById(next)
    })()
    return () => {
      cancelled = true
    }
    // itemsKey covers id-set changes; avoid depending on items/getId identity (re-fetch storms)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, refreshKey])

  const getCancelBlockReason = useCallback(
    (item) => {
      if (!item) return 'invalid'
      const id = getId(item)
      const fromApi = cancelBlockReasonFromPreview(byId[id]?.cancel)
      if (fromApi) return fromApi
      return 'none'
    },
    [byId, getId],
  )

  const getRescheduleBlockReason = useCallback(
    (item) => {
      if (!item) return 'invalid'
      const id = getId(item)
      const fromApi = rescheduleBlockReasonFromPreview(byId[id]?.reschedule)
      if (fromApi) return fromApi
      return 'none'
    },
    [byId, getId],
  )

  const canCancel = useCallback((item) => getCancelBlockReason(item) === 'none', [getCancelBlockReason])

  const canReschedule = useCallback(
    (item) => getRescheduleBlockReason(item) === 'none',
    [getRescheduleBlockReason],
  )

  const cancellationFeeInfo = useCallback(
    (item) => {
      const noFee = {
        appliesFee: false,
        feePercentage: 0,
        feeAmountUSD: 0,
        feeAmount: 0,
        currencySymbol: currency || 'USD',
      }
      const id = getId(item)
      const cached = byId[id]?.cancel
      if (!cached) return noFee
      const info = feeInfoFromPreview(cached)
      return {
        appliesFee: info.appliesFee,
        feePercentage: cached.policy?.fee_percentage ?? 0,
        feeAmountUSD: info.feeAmountUSD,
        feeAmount: info.feeAmountUSD,
        refundAmountUSD: info.refundAmountUSD,
        collectionMode: info.collectionMode,
        visitShareAmount: info.visitShareAmount,
        usedVisitShare: info.usedVisitShare,
        currencySymbol: currency || 'USD',
      }
    },
    [byId, getId, currency],
  )

  const rescheduleFeeInfo = useCallback(
    (item) => {
      const noFee = {
        appliesFee: false,
        feePercentage: 0,
        feeAmountUSD: 0,
        feeAmount: 0,
        currencySymbol: currency || 'USD',
      }
      const id = getId(item)
      const cached = byId[id]?.reschedule
      if (!cached) return noFee
      const info = feeInfoFromPreview(cached)
      return {
        appliesFee: info.appliesFee,
        feePercentage: cached.policy?.fee_percentage ?? 0,
        feeAmountUSD: info.feeAmountUSD,
        feeAmount: info.feeAmountUSD,
        currencySymbol: currency || 'USD',
      }
    },
    [byId, getId, currency],
  )

  /** Live fetch before mutate — refresh cache entry too */
  const refreshPreview = useCallback(
    async (item) => {
      const id = getId(item)
      if (!id) return null
      const [cancel, reschedule] = await Promise.all([
        fetchCancelPreview(id),
        fetchReschedulePreview(id),
      ])
      const mergedReschedule = reschedule
        ? { ...reschedule, feeAlreadyPaid: false }
        : reschedule
      setById((prev) => ({ ...prev, [String(id)]: { cancel, reschedule: mergedReschedule } }))
      return { cancel, reschedule: mergedReschedule }
    },
    [getId],
  )

  return {
    byId,
    canCancel,
    canReschedule,
    getCancelBlockReason,
    getRescheduleBlockReason,
    cancellationFeeInfo,
    rescheduleFeeInfo,
    refreshPreview,
  }
}
