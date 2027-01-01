'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, RefreshCw } from 'lucide-react';
import common from '../styles/common.module.css';
import { formatMoney } from '../utils/formatters.js';
import { Modal } from './ui/Modal.jsx';
import {
  isProviderEligibleForService,
  resolveProviderServiceDuration,
  resolveProviderServicePrice,
} from './ServiceProviderModals.jsx';

function formatTimeFromIso(iso, timezone) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone || undefined,
    }).format(new Date(iso));
  } catch {
    return String(iso || '').slice(11, 16);
  }
}

/**
 * In-place Cart Item Editor Modal.
 * Rendered in a document.body portal strictly ABOVE DraftCartDrawer.
 *
 * Allows customers across all industry presets to edit a cart item's service,
 * add-ons, professional/detailer/provider, resource/bay/room, date, time slot,
 * and notes without closing the cart or restarting the booking wizard.
 *
 * Preserves unaffected selections and only requires choosing a new time when
 * backend availability shows the previous time is no longer valid.
 * On save, atomically swaps any active slot hold (acquiring the new hold
 * before releasing the old one) so canceling or failing never loses the
 * customer's original selection.
 */
export function CartItemEditorModal({
  open,
  draftBooking = null,
  item = null,
  focusSection = null, // 'service' | 'provider' | 'resource' | 'time' | null
  services = [],
  providers = [],
  canStaff = true,
  canResource = false,
  terms = {},
  currency = 'USD',
  timezone = null,
  participantCount = 1,
  api = null,
  existingHoldToken = null,
  onCancel,
  onSave,
}) {
  const [serviceId, setServiceId] = useState('');
  const [staffPreferenceMode, setStaffPreferenceMode] = useState('any');
  const [staffId, setStaffId] = useState('');
  const [resourceId, setResourceId] = useState('');
  const [addonIds, setAddonIds] = useState([]);
  const [date, setDate] = useState('');
  const [selectedStartAt, setSelectedStartAt] = useState('');
  const [selectedSlotMeta, setSelectedSlotMeta] = useState(null);
  const [notes, setNotes] = useState('');

  const [eligibleProviders, setEligibleProviders] = useState([]);
  const [eligibleResources, setEligibleResources] = useState([]);
  const [loadingOptions, setLoadingOptions] = useState(false);

  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [timeInvalidReason, setTimeInvalidReason] = useState('');
  const [liveQuoteTotal, setLiveQuoteTotal] = useState(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);

  const staffSingular = terms.staffSingular || 'Provider';
  const serviceSingular = terms.serviceSingular || 'Service';
  const resourceSingular = terms.resourceSingular || 'Resource';

  const branchId = draftBooking?.branchId || item?.branchId || null;
  const activeHoldToken = item?.holdToken || existingHoldToken || null;

  // Hydrate form state whenever opened with a new item (keeps original item untouched until Save)
  useEffect(() => {
    if (!open || !item) return;
    setServiceId(String(item.service?.id || ''));
    const prefMode = item.staffPreferenceMode || (item.staffId ? 'manual' : 'any');
    setStaffPreferenceMode(prefMode);
    setStaffId(prefMode === 'manual' && item.staffId ? String(item.staffId) : '');
    setResourceId(item.resourceIds?.[0] ? String(item.resourceIds[0]) : '');
    setAddonIds(Array.isArray(item.addonIds) ? item.addonIds.map(Number) : []);
    setDate(item.date || new Date(Date.now() + 86400000).toISOString().slice(0, 10));
    setSelectedStartAt(item.startAt || '');
    setSelectedSlotMeta(
      item.startAt
        ? {
            startAt: item.startAt,
            localTime: item.localTime || formatTimeFromIso(item.startAt, timezone),
            staffId: item.staffId || null,
            resourceId: item.resourceIds?.[0] || null,
          }
        : null
    );
    setNotes(item.notes || '');
    setTimeInvalidReason('');
    setError('');
    setLiveQuoteTotal(null);
    savingRef.current = false;
  }, [open, item, timezone]);

  const selectedService = useMemo(() => {
    if (!serviceId) return item?.service || null;
    return services.find((s) => Number(s.id) === Number(serviceId)) || item?.service || null;
  }, [serviceId, services, item]);

  const addonsExtraMin = useMemo(
    () =>
      addonIds.reduce((sum, id) => {
        const a = (selectedService?.addons || []).find((x) => Number(x.id) === Number(id));
        return sum + Number(a?.extra_duration_minutes || 0);
      }, 0),
    [addonIds, selectedService]
  );

  const addonsTotalMinor = useMemo(
    () =>
      addonIds.reduce((sum, id) => {
        const a = (selectedService?.addons || []).find((x) => Number(x.id) === Number(id));
        return sum + Number(a?.price_minor || 0);
      }, 0),
    [addonIds, selectedService]
  );

  const selectedProvider = useMemo(() => {
    if (staffPreferenceMode !== 'manual' || !staffId) return null;
    return (
      eligibleProviders.find((p) => Number(p.id) === Number(staffId)) ||
      providers.find((p) => Number(p.id) === Number(staffId)) ||
      null
    );
  }, [staffPreferenceMode, staffId, eligibleProviders, providers]);

  const basePriceMinor = resolveProviderServicePrice(selectedProvider, selectedService);
  const baseDurationMin = resolveProviderServiceDuration(selectedProvider, selectedService);
  const previewDurationMin = baseDurationMin + addonsExtraMin;
  const previewPriceMinor = basePriceMinor + addonsTotalMinor;

  // Load eligible staff & resources whenever the selected service changes
  useEffect(() => {
    if (!open || !selectedService?.id || !branchId || !api) return;
    let cancelled = false;
    setLoadingOptions(true);
    Promise.all([
      canStaff && selectedService.requires_staff !== false
        ? api.getStaff({ branchId, serviceId: selectedService.id }).catch(() => [])
        : Promise.resolve([]),
      canResource
        ? api.getResources({ branchId, serviceId: selectedService.id }).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([staffRes, resRes]) => {
        if (cancelled) return;
        const staffList =
          Array.isArray(staffRes) && staffRes.length > 0
            ? staffRes
            : providers.filter((p) => isProviderEligibleForService(p, selectedService.id));
        setEligibleProviders(staffList);
        const resList = Array.isArray(resRes) ? resRes : [];
        setEligibleResources(resList);

        // Only clear provider if previous selection is no longer eligible for the new service
        if (staffId && !staffList.some((p) => Number(p.id) === Number(staffId))) {
          setStaffId('');
          setStaffPreferenceMode('any');
        }
        // Only clear resource if previous selection is no longer eligible for the new service
        if (resourceId && resList.length > 0 && !resList.some((r) => Number(r.id) === Number(resourceId))) {
          setResourceId('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingOptions(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedService?.id, branchId, canStaff, canResource, api]);

  // Fetch live backend availability slots and check if current startAt stays valid
  useEffect(() => {
    if (!open || !selectedService?.id || !branchId || !date || !api) return;
    let cancelled = false;
    setLoadingSlots(true);
    setTimeInvalidReason('');

    const req = {
      branchId,
      serviceId: selectedService.id,
      date,
      staffId: staffPreferenceMode === 'manual' && staffId ? Number(staffId) : '',
      resourceId: resourceId ? Number(resourceId) : '',
      extraDurationMinutes: addonsExtraMin,
      partySize: participantCount,
      excludeHoldToken: activeHoldToken || '',
    };

    api
      .getAvailableSlots(req)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        setSlots(list);
        if (selectedStartAt) {
          const targetMs = new Date(selectedStartAt).getTime();
          const matched = list.find((s) => Math.abs(new Date(s.startAt).getTime() - targetMs) < 60000);
          if (matched) {
            setSelectedSlotMeta(matched);
            setTimeInvalidReason('');
          } else {
            setTimeInvalidReason(
              staffPreferenceMode === 'manual' && selectedProvider
                ? `${selectedProvider.display_name} is not available at the previous time on ${date}. Please choose an open slot below.`
                : `Your previous time is not available for the updated selection on ${date}. Please choose an open slot below.`
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSlots([]);
          if (selectedStartAt) {
            setTimeInvalidReason('Could not verify availability for this selection. Please try again or pick a different date.');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedService?.id, branchId, date, staffPreferenceMode, staffId, resourceId, addonsExtraMin, participantCount, activeHoldToken, api]);

  // Refresh live backend price quote preview for this item
  useEffect(() => {
    if (!open || !selectedService?.id || !branchId || !api?.calculateQuote) return;
    let cancelled = false;
    api
      .calculateQuote({
        branchId,
        items: [
          {
            serviceId: selectedService.id,
            staffId: staffPreferenceMode === 'manual' && staffId ? Number(staffId) : null,
            resourceIds: resourceId ? [Number(resourceId)] : [],
            addonIds,
            quantity: participantCount,
            startAt: selectedStartAt || undefined,
          },
        ],
        participantCount,
      })
      .then((q) => {
        if (!cancelled && q?.totalMinor != null) setLiveQuoteTotal(Number(q.totalMinor));
      })
      .catch(() => {
        if (!cancelled) setLiveQuoteTotal(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedService?.id, branchId, staffPreferenceMode, staffId, resourceId, addonIds, selectedStartAt, participantCount, api]);

  const isDirty = useMemo(() => {
    if (!item) return false;
    const origStaffMode = item.staffPreferenceMode || (item.staffId ? 'manual' : 'any');
    const origStaffId = origStaffMode === 'manual' && item.staffId ? String(item.staffId) : '';
    const origResId = item.resourceIds?.[0] ? String(item.resourceIds[0]) : '';
    const origAddons = [...(item.addonIds || [])].map(Number).sort((a, b) => a - b).join(',');
    const nextAddons = [...addonIds].map(Number).sort((a, b) => a - b).join(',');
    return (
      String(item.service?.id || '') !== String(serviceId) ||
      origStaffMode !== staffPreferenceMode ||
      origStaffId !== String(staffId || '') ||
      origResId !== String(resourceId || '') ||
      origAddons !== nextAddons ||
      String(item.date || '') !== String(date || '') ||
      String(item.startAt || '') !== String(selectedStartAt || '') ||
      String(item.notes || '') !== String(notes || '')
    );
  }, [item, serviceId, staffPreferenceMode, staffId, resourceId, addonIds, date, selectedStartAt, notes]);

  const handleToggleAddon = (id) => {
    const numId = Number(id);
    setAddonIds((prev) => (prev.includes(numId) ? prev.filter((x) => x !== numId) : [...prev, numId]));
  };

  const handleServiceChange = (nextId) => {
    setServiceId(nextId);
    const nextSvc = services.find((s) => Number(s.id) === Number(nextId));
    if (nextSvc) {
      // Keep only add-ons that exist on the newly selected service
      const validAddonIds = new Set((nextSvc.addons || []).map((a) => Number(a.id)));
      setAddonIds((prev) => prev.filter((id) => validAddonIds.has(Number(id))));
    }
    setError('');
  };

  const handleSave = async () => {
    if (savingRef.current || !selectedService) return;
    setError('');

    if (!date || !selectedStartAt) {
      setError('Please select an available date and time slot before saving.');
      return;
    }
    if (timeInvalidReason) {
      setError('Your previous time slot is no longer available. Please choose one of the open slots above.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const targetMs = new Date(selectedStartAt).getTime();
      const matchedSlot = slots.find((s) => Math.abs(new Date(s.startAt).getTime() - targetMs) < 60000) || selectedSlotMeta;
      const effectiveStaffId =
        staffPreferenceMode === 'manual' && staffId
          ? Number(staffId)
          : matchedSlot?.staffId
          ? Number(matchedSlot.staffId)
          : null;
      const effectiveResourceId = resourceId
        ? Number(resourceId)
        : matchedSlot?.resourceId
        ? Number(matchedSlot.resourceId)
        : null;

      // Check whether we need to swap a slot hold safely (acquire new hold BEFORE releasing old hold)
      let nextHold = null;
      let nextHoldToken = activeHoldToken;
      const timeChanged =
        String(item.startAt || '') !== String(selectedStartAt) ||
        Number(item.service?.id) !== Number(selectedService.id) ||
        Number(item.staffId || 0) !== Number(effectiveStaffId || 0) ||
        Number(item.resourceIds?.[0] || 0) !== Number(effectiveResourceId || 0);

      if (api?.replaceHold && (activeHoldToken || timeChanged) && branchId) {
        try {
          nextHold = await api.replaceHold({
            oldHoldToken: activeHoldToken || null,
            branchId,
            serviceId: selectedService.id,
            staffId: effectiveStaffId,
            resourceId: effectiveResourceId,
            startAt: selectedStartAt,
            extraDurationMinutes: addonsExtraMin,
            quantity: participantCount,
          });
          nextHoldToken = nextHold?.hold_token || nextHoldToken;
        } catch (holdErr) {
          // Original hold & cart item remain untouched on conflict!
          setError(holdErr.message || 'That slot was just reserved. Please pick another open time.');
          return;
        }
      }

      const endIso = new Date(targetMs + previewDurationMin * 60000).toISOString();
      const manualProv =
        staffPreferenceMode === 'manual' && staffId
          ? eligibleProviders.find((p) => Number(p.id) === Number(staffId)) ||
            providers.find((p) => Number(p.id) === Number(staffId)) ||
            null
          : null;
      const autoProv =
        staffPreferenceMode === 'any' && effectiveStaffId
          ? eligibleProviders.find((p) => Number(p.id) === Number(effectiveStaffId)) ||
            providers.find((p) => Number(p.id) === Number(effectiveStaffId)) ||
            null
          : null;
      const resolvedProv = manualProv || autoProv;
      const isAuto = staffPreferenceMode === 'any' && Boolean(effectiveStaffId);

      const updatedItem = {
        ...item,
        service: selectedService,
        category: selectedService.category_name || item.category || '',
        staffId: effectiveStaffId,
        staffPreferenceMode: canStaff ? staffPreferenceMode : 'any',
        staffName: resolvedProv?.display_name || (staffPreferenceMode === 'manual' ? item.staffName : null),
        staffTitle: resolvedProv?.title || '',
        autoAssigned: isAuto,
        resourceIds: effectiveResourceId ? [effectiveResourceId] : [],
        addonIds,
        baseDurationMinutes: baseDurationMin,
        durationMinutes: previewDurationMin,
        basePriceMinor,
        priceMinor: previewPriceMinor,
        date,
        startAt: selectedStartAt,
        endAt: endIso,
        localTime: matchedSlot?.localTime || formatTimeFromIso(selectedStartAt, timezone),
        notes: notes.trim(),
        holdToken: nextHoldToken || null,
        availabilityStatus: isAuto ? 'auto_assigned' : 'scheduled',
        unavailableReason: null,
      };

      await onSave(updatedItem, { hold: nextHold, holdToken: nextHoldToken, oldHoldToken: activeHoldToken });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!open || !item) return null;

  const titleLabel =
    focusSection === 'provider'
      ? `Change ${staffSingular}`
      : focusSection === 'time'
      ? 'Change Date & Time'
      : `Edit Cart ${serviceSingular}`;

  const footer = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, width: '100%', flexWrap: 'wrap' }}>
      <div style={{ fontSize: '0.8125rem' }}>
        <span style={{ color: 'var(--ub-text-muted)' }}>Updated item: </span>
        <strong className={common.mono}>{formatMoney(liveQuoteTotal ?? previewPriceMinor, selectedService?.currency || currency)}</strong>
        <span style={{ color: 'var(--ub-text-subtle)', marginLeft: 8 }}>{previewDurationMin} min</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className={common.btnSecondary} onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className={common.btnPrimary}
          onClick={handleSave}
          disabled={saving || loadingSlots || Boolean(timeInvalidReason) || !selectedStartAt}
        >
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={titleLabel}
      subtitle={`${selectedService?.name || item.service?.name || serviceSingular} · Editing in place without leaving your cart`}
      size="lg"
      isDirty={isDirty && !saving}
      dirtyTitle="Discard cart item edits?"
      dirtyMessage="Canceling will keep your original cart selection and reserved time untouched."
      closeDisabled={saving}
      footer={footer}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 'var(--ub-radius-sm)',
              border: '1px solid var(--ub-danger)',
              background: 'rgba(220, 38, 38, 0.06)',
              color: 'var(--ub-danger)',
              fontSize: '0.84rem',
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Service selector */}
        {services.length > 0 && (
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="ub-cie-service">
              {serviceSingular}
            </label>
            <select
              id="ub-cie-service"
              className={common.select}
              value={serviceId}
              onChange={(e) => handleServiceChange(e.target.value)}
            >
              {services
                .filter((s) => s.status !== 'archived' && s.status !== 'inactive')
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {formatMoney(s.effective_price_minor ?? s.price_minor ?? 0, s.currency || currency)} ({s.duration_minutes || 30} min)
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* Provider & Resource selectors */}
        {(canStaff && selectedService?.requires_staff !== false) || (canResource && eligibleResources.length > 0) ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {canStaff && selectedService?.requires_staff !== false && (
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="ub-cie-staff">
                  {staffSingular}
                </label>
                <select
                  id="ub-cie-staff"
                  className={common.select}
                  disabled={loadingOptions}
                  value={staffPreferenceMode === 'manual' ? staffId : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setStaffPreferenceMode('any');
                      setStaffId('');
                    } else {
                      setStaffPreferenceMode('manual');
                      setStaffId(val);
                    }
                    setError('');
                  }}
                >
                  <option value="">Any Available {staffSingular}</option>
                  {eligibleProviders.map((prov) => (
                    <option key={prov.id} value={prov.id}>
                      {prov.display_name}{prov.title ? ` (${prov.title})` : ''} — {formatMoney(resolveProviderServicePrice(prov, selectedService), selectedService?.currency || currency)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {canResource && eligibleResources.length > 0 && (
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="ub-cie-resource">
                  {resourceSingular}
                </label>
                <select
                  id="ub-cie-resource"
                  className={common.select}
                  disabled={loadingOptions}
                  value={resourceId}
                  onChange={(e) => {
                    setResourceId(e.target.value);
                    setError('');
                  }}
                >
                  <option value="">Automatic Assignment</option>
                  {eligibleResources.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}{r.capacity ? ` (Cap ${r.capacity})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ) : null}

        {/* Optional add-ons */}
        {Array.isArray(selectedService?.addons) && selectedService.addons.length > 0 && (
          <div>
            <div className={common.label} style={{ marginBottom: 8 }}>Add-ons</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {selectedService.addons.map((addon) => {
                const checked = addonIds.includes(Number(addon.id));
                return (
                  <label
                    key={addon.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 'var(--ub-radius-sm)',
                      border: `1px solid ${checked ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                      background: checked ? 'var(--ub-accent-soft)' : 'var(--ub-surface)',
                      cursor: 'pointer',
                      fontSize: '0.84rem',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={checked} onChange={() => handleToggleAddon(addon.id)} />
                      <span style={{ fontWeight: 500 }}>{addon.name}</span>
                      {addon.extra_duration_minutes > 0 && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>+{addon.extra_duration_minutes} min</span>
                      )}
                    </span>
                    <span className={common.mono} style={{ fontSize: '0.8125rem' }}>
                      +{formatMoney(addon.price_minor || 0, addon.currency || currency)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Date & live time slots */}
        <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div className={common.fieldGroup} style={{ minWidth: 200 }}>
              <label className={common.label} htmlFor="ub-cie-date">Date</label>
              <input
                id="ub-cie-date"
                type="date"
                className={common.input}
                value={date}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => {
                  setDate(e.target.value);
                  setError('');
                }}
              />
            </div>
            {selectedStartAt && !timeInvalidReason && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', color: 'var(--ub-success)', fontWeight: 600, paddingBottom: 10 }}>
                <Check size={15} />
                Current time valid: {selectedSlotMeta?.localTime || formatTimeFromIso(selectedStartAt, timezone)}
              </div>
            )}
          </div>

          {timeInvalidReason && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '9px 12px',
                borderRadius: 'var(--ub-radius-sm)',
                border: '1px solid rgba(217, 119, 6, 0.4)',
                background: 'rgba(217, 119, 6, 0.08)',
                color: '#92400e',
                fontSize: '0.8125rem',
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{timeInvalidReason}</span>
            </div>
          )}

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span className={common.label}>
                <Clock size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                Available Times ({date})
              </span>
              {loadingSlots && (
                <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <RefreshCw size={12} /> Checking availability...
                </span>
              )}
            </div>

            {loadingSlots ? (
              <div className={common.skeleton} style={{ height: 64 }} />
            ) : slots.length === 0 ? (
              <div style={{ padding: 14, borderRadius: 'var(--ub-radius-sm)', border: '1px dashed var(--ub-border-strong)', color: 'var(--ub-text-muted)', fontSize: '0.84rem', textAlign: 'center' }}>
                No open time slots on {date} for this selection. Try another date or switch {staffSingular.toLowerCase()} to Any Available.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))', gap: 8, maxHeight: 200, overflowY: 'auto', paddingRight: 4 }}>
                {slots.map((slot) => {
                  const isSelected =
                    selectedStartAt && Math.abs(new Date(slot.startAt).getTime() - new Date(selectedStartAt).getTime()) < 60000;
                  return (
                    <button
                      key={slot.startAt}
                      type="button"
                      className={isSelected ? common.btnPrimary : common.btnSecondary}
                      style={{ minHeight: 36, padding: '6px 10px', fontSize: '0.8125rem', width: '100%' }}
                      onClick={() => {
                        setSelectedStartAt(slot.startAt);
                        setSelectedSlotMeta(slot);
                        setTimeInvalidReason('');
                        setError('');
                      }}
                    >
                      {slot.localTime || formatTimeFromIso(slot.startAt, timezone)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Optional Notes */}
        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-cie-notes">Item Notes (Optional)</label>
          <input
            id="ub-cie-notes"
            className={common.input}
            maxLength={500}
            placeholder="Special requests, preferences, vehicle/room note..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
}
