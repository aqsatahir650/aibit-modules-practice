'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useSalon } from '../contexts/SalonContext'
import { savePreferredSalon, fetchPreferredSalonId } from '../services/preferredSalonService'
import { getSelectedSalonId, resolveMainSalon } from '../utils/salonScope'
import { isDemoMode } from '../utils/demoMode'
import { clearPendingBookingDraft } from '../utils/pendingBookingDraft'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'

/**
 * Blocks the app after first signup/login (email or Google) until a branch is chosen.
 * Existing customers with preferred_salon_id already set are not prompted.
 *
 * Dismissing (outside click / Escape) defaults to the main/HQ branch and saves it.
 */
export default function SelectBranchGate() {
  const { user, profile, loading: authLoading, refreshProfile } = useAuth()
  const { salons, selectSalon, salonReady, loading: salonLoading } = useSalon()
  const { business } = useSolutionConfig()
  const [checking, setChecking] = useState(true)
  const [needsSelection, setNeedsSelection] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const preferredFromProfile = profile?.preferred_salon_id || null
  const branchOptions = useMemo(() => salons || [], [salons])
  const mainSalon = useMemo(() => resolveMainSalon(branchOptions), [branchOptions])

  useEffect(() => {
    let mounted = true

    const run = async () => {
      if (authLoading || !salonReady) return

      if (!user) {
        if (mounted) {
          setNeedsSelection(false)
          setChecking(false)
        }
        return
      }

      setChecking(true)
      try {
        let preferred = preferredFromProfile
        if (!preferred) {
          preferred = await fetchPreferredSalonId(user.id)
        }

        // Single-branch installs should not force a branch picker.
        if ((salons || []).length <= 1) {
          if ((salons || [])[0]) selectSalon(salons[0])
          if (mounted) {
            setNeedsSelection(false)
            setChecking(false)
          }
          return
        }

        // No branches in catalog — don't block the UI with an empty picker.
        if (!(salons || []).length) {
          if (mounted) {
            setNeedsSelection(false)
            setChecking(false)
          }
          return
        }

        // Existing preferred branch: apply and skip the gate.
        if (preferred) {
          const match = (salons || []).find((s) => String(s.id) === String(preferred))
          if (match) selectSalon(match)
          if (mounted) {
            setNeedsSelection(false)
            setChecking(false)
          }
          return
        }

        // First login (or never saved a preferred branch): ask.
        // Do not treat SalonContext's auto-default localStorage value as a real choice.
        if (mounted) {
          clearPendingBookingDraft()
          setNeedsSelection(true)
          const storedId = getSelectedSalonId()
          const storedMatch = (salons || []).find(
            (s) => storedId && String(s.id) === String(storedId)
          )
          const fallback = resolveMainSalon(salons) || salons[0]
          setSelectedId(storedMatch?.id || fallback?.id || '')
          setChecking(false)
        }
      } catch (e) {
        console.error('SelectBranchGate check failed', e)
        if (mounted) setChecking(false)
      }
    }

    void run()
    return () => {
      mounted = false
    }
  }, [user, preferredFromProfile, authLoading, salonReady, salons, selectSalon])

  const applyAndClose = async (salonId) => {
    if (!salonId || saving) return
    setSaving(true)
    setError('')
    const result = await savePreferredSalon(salonId)
    if (!result.success) {
      setError(result.error || 'Could not save your branch.')
      setSaving(false)
      return
    }
    const match = branchOptions.find((s) => String(s.id) === String(salonId))
    if (match) selectSalon(match)
    if (!isDemoMode()) {
      try {
        await refreshProfile?.()
      } catch {
        // optional
      }
    }
    setNeedsSelection(false)
    clearPendingBookingDraft()
    setSaving(false)
  }

  const handleConfirm = async () => {
    if (!selectedId) {
      setError('Please choose a branch to continue.')
      return
    }
    await applyAndClose(selectedId)
  }

  const handleDismissToMain = async () => {
    const fallbackId = mainSalon?.id || selectedId || branchOptions[0]?.id
    if (!fallbackId) {
      setNeedsSelection(false)
      return
    }
    await applyAndClose(fallbackId)
  }

  useEffect(() => {
    if (!needsSelection) return undefined
    const onKeyDown = (e) => {
      if (e.key !== 'Escape' || saving) return
      e.preventDefault()
      void handleDismissToMain()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dismiss uses latest selected/main via closure when gate is open
  }, [needsSelection, saving])

  if (!user || checking || authLoading || salonLoading || !needsSelection || branchOptions.length === 0) {
    return null
  }

  return (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-900/60 px-4"
      onClick={() => {
        if (saving) return
        void handleDismissToMain()
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="select-branch-title"
        className="w-full max-w-md max-h-[90vh] overflow-hidden flex flex-col rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="select-branch-title" className="text-xl font-semibold text-slate-900 flex-shrink-0">
          Choose your branch
        </h2>
        <p className="mt-2 text-sm text-slate-600 flex-shrink-0">
          Pick the {business?.businessName || 'salon'} location you want to book at. You can change this later from the menu.
          Closing without a choice selects the headquarters branch.
        </p>

        <div className="mt-5 flex-1 min-h-0 max-h-72 space-y-2 overflow-y-auto">
          {branchOptions.length === 0 ? (
            <p className="text-sm text-slate-500">No branches available right now. Please try again shortly.</p>
          ) : (
            branchOptions.map((salon) => {
              const active = selectedId === salon.id
              return (
                <button
                  key={salon.id}
                  type="button"
                  onClick={() => setSelectedId(salon.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition ${
                    active
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-1 h-4 w-4 shrink-0 rounded-full border ${
                      active ? 'border-slate-900 bg-slate-900' : 'border-slate-300'
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{salon.name}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {salon.city || salon.location || 'Salon location'}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </div>

        {error ? <p className="mt-3 text-sm text-rose-600 flex-shrink-0">{error}</p> : null}

        <button
          type="button"
          disabled={saving || !selectedId || branchOptions.length === 0}
          onClick={() => void handleConfirm()}
          className="mt-5 w-full flex-shrink-0 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </div>
  )
}
