'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import common from '../styles/common.module.css';
import wizard from '../styles/wizard.module.css';
import { formatMoney } from '../utils/formatters.js';
import { MediaFrame } from './ui/MediaFrame.jsx';
import { OverlayPortal, useOverlayLayer } from './ui/OverlayPortal.jsx';

/**
 * Helper to resolve provider custom price for a service if configured.
 */
export function resolveProviderServicePrice(provider, service) {
  if (!provider || !service) return Number(service?.effective_price_minor ?? service?.price_minor ?? 0);
  const link = (provider.services || []).find(
    (sv) => Number(sv.service_id ?? sv.id ?? sv) === Number(service.id)
  );
  if (link && link.custom_price_minor != null && Number(link.custom_price_minor) > 0) {
    return Number(link.custom_price_minor);
  }
  return Number(service.effective_price_minor ?? service.price_minor ?? 0);
}

/**
 * Helper to resolve provider custom duration for a service if configured.
 */
export function resolveProviderServiceDuration(provider, service) {
  if (!provider || !service) return Number(service?.duration_minutes ?? 30);
  const link = (provider.services || []).find(
    (sv) => Number(sv.service_id ?? sv.id ?? sv) === Number(service.id)
  );
  if (link && link.custom_duration_minutes != null && Number(link.custom_duration_minutes) > 0) {
    return Number(link.custom_duration_minutes);
  }
  return Number(service.duration_minutes ?? 30);
}

/**
 * Helper to check if a provider is eligible to perform a given service.
 */
export function isProviderEligibleForService(provider, serviceId) {
  if (!provider) return false;
  if (!Array.isArray(provider.services) || provider.services.length === 0) return true;
  return provider.services.some((sv) => Number(sv.service_id ?? sv.id ?? sv) === Number(serviceId));
}

function extractSpecialties(provider) {
  if (!provider) return [];
  if (Array.isArray(provider.specialties) && provider.specialties.length > 0) {
    return provider.specialties.filter(Boolean);
  }
  if (typeof provider.specialties === 'string' && provider.specialties.trim()) {
    return provider.specialties.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (Array.isArray(provider.skills) && provider.skills.length > 0) {
    return provider.skills.filter(Boolean);
  }
  return [];
}

/**
 * Service Detail & Provider Selection Modal (Service-first entry point).
 * Adapts automatically when canStaff is false (hotels, rentals, rooms, events).
 */
export function ServiceDetailModal({
  open,
  service,
  existingItem = null,
  conflictNotice = null,
  eligibleProviders = [],
  resources = [],
  canStaff = true,
  canResource = false,
  terms = {},
  currency = 'USD',
  formatUnitLabel,
  loadingProviders = false,
  onClose,
  onConfirm,
}) {
  const [staffId, setStaffId] = useState(null); // null means "Any Available"
  const [staffPreferenceMode, setStaffPreferenceMode] = useState('any');
  const [resourceId, setResourceId] = useState(null);
  const [addonIds, setAddonIds] = useState([]);

  useEffect(() => {
    if (!open || !service) return;
    if (existingItem) {
      setStaffId(existingItem.staffPreferenceMode === 'manual' ? existingItem.staffId : null);
      setStaffPreferenceMode(existingItem.staffPreferenceMode || (existingItem.staffId ? 'manual' : 'any'));
      setResourceId(existingItem.resourceIds?.[0] || null);
      setAddonIds(Array.isArray(existingItem.addonIds) ? existingItem.addonIds : []);
    } else {
      setStaffId(null);
      setStaffPreferenceMode('any');
      setResourceId(null);
      setAddonIds([]);
    }
  }, [open, service, existingItem]);

  const dialogRef = useRef(null);
  const { zIndex } = useOverlayLayer({
    open: Boolean(open && service),
    onEscape: onClose,
    lockScroll: true,
    containerRef: dialogRef,
  });

  if (!open || !service) return null;

  const selectedProvider = staffId
    ? eligibleProviders.find((p) => Number(p.id) === Number(staffId)) || null
    : null;

  const basePriceMinor = resolveProviderServicePrice(selectedProvider, service);
  const baseDurationMin = resolveProviderServiceDuration(selectedProvider, service);
  const addonsTotalMinor = addonIds.reduce((sum, id) => {
    const a = (service.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.price_minor || 0);
  }, 0);
  const addonsExtraMin = addonIds.reduce((sum, id) => {
    const a = (service.addons || []).find((x) => Number(x.id) === Number(id));
    return sum + Number(a?.extra_duration_minutes || 0);
  }, 0);

  const staffSingular = terms.staffSingular || 'Provider';
  const resourceSingular = terms.resourceSingular || 'Resource';

  const handleToggleAddon = (id) => {
    setAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = () => {
    onConfirm({
      service,
      staffId: canStaff && staffPreferenceMode === 'manual' ? staffId : null,
      staffPreferenceMode: canStaff ? staffPreferenceMode : 'any',
      staffName: canStaff && staffPreferenceMode === 'manual' && selectedProvider ? selectedProvider.display_name : null,
      staffTitle: canStaff && staffPreferenceMode === 'manual' && selectedProvider ? selectedProvider.title || '' : '',
      resourceIds: resourceId ? [Number(resourceId)] : [],
      addonIds,
      priceMinor: basePriceMinor + addonsTotalMinor,
      durationMinutes: baseDurationMin + addonsExtraMin,
    });
  };

  return (
    <OverlayPortal open={Boolean(open && service)}>
      <div
        className={common.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label={`${service.name} details`}
        style={{ zIndex }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div ref={dialogRef} tabIndex={-1} className={common.modalPanel} style={{ maxWidth: 680, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', outline: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid var(--ub-border)' }}>
          <div style={{ minWidth: 0 }}>
            <div className={common.metaLine} style={{ marginBottom: 2 }}>
              <span>{service.category_name || terms.serviceSingular || 'Service'}</span>
              {service.booking_mode !== 'overnight' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{service.delivery_type === 'online' ? 'Online' : service.delivery_type === 'hybrid' ? 'In-person / Online' : 'In-person'}</span>
                </>
              )}
            </div>
            <h3 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>{service.name}</h3>
          </div>
          <button type="button" className={common.btnGhost} onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
          {service.image_url && (
            <div style={{ borderRadius: 'var(--ub-radius-md)', overflow: 'hidden', border: '1px solid var(--ub-border)' }}>
              <MediaFrame src={service.image_url} alt={service.name} fallbackLabel={service.name} height={170} />
            </div>
          )}

          {service.description && (
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--ub-text-muted)', lineHeight: 1.55 }}>
              {service.description}
            </p>
          )}

          <div className={common.metaLine} style={{ fontSize: '0.875rem', color: 'var(--ub-text)', fontWeight: 600 }}>
            <span className={common.mono}>{formatMoney(basePriceMinor, service.currency || currency)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {service.booking_mode === 'overnight'
                ? 'Per night'
                : formatUnitLabel
                ? formatUnitLabel({ ...service, duration_minutes: baseDurationMin })
                : `${baseDurationMin} min`}
            </span>
          </div>

          {!existingItem && conflictNotice && (
            <div style={{ padding: '10px 12px', borderRadius: 'var(--ub-radius-sm)', border: '1px solid var(--ub-border-strong)', background: 'var(--ub-surface-subtle)', fontSize: '0.8125rem', color: 'var(--ub-text)' }}>
              {conflictNotice}
            </div>
          )}

          {Array.isArray(service.addons) && service.addons.length > 0 && (
            <div>
              <div className={common.label} style={{ marginBottom: 8 }}>Optional Add-ons</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {service.addons.map((addon) => {
                  const checked = addonIds.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '10px 12px',
                        borderRadius: 'var(--ub-radius-sm)',
                        border: `1px solid ${checked ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                        background: checked ? 'var(--ub-accent-soft)' : 'var(--ub-surface)',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleAddon(addon.id)}
                        />
                        <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>{addon.name}</span>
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

          {canStaff && service.requires_staff !== false && service.booking_mode !== 'overnight' && service.booking_mode !== 'group' && (
            <div>
              <div className={common.label} style={{ marginBottom: 8 }}>
                Select Eligible {staffSingular}
              </div>
              {loadingProviders ? (
                <div className={common.skeleton} style={{ height: 84 }} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    type="button"
                    className={`${wizard.optionCard} ${staffPreferenceMode === 'any' ? wizard.optionCardSelected : ''}`}
                    style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12 }}
                    onClick={() => {
                      setStaffPreferenceMode('any');
                      setStaffId(null);
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 'var(--ub-radius-sm)',
                        background: 'var(--ub-surface-subtle)',
                        border: '1px solid var(--ub-border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        fontSize: '0.8125rem',
                        flexShrink: 0,
                      }}
                    >
                      ANY
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>Any Available {staffSingular}</div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                        Fastest availability — we automatically match an eligible {staffSingular.toLowerCase()}.
                      </div>
                    </div>
                    {staffPreferenceMode === 'any' && <Check size={18} style={{ color: 'var(--ub-accent)', flexShrink: 0 }} />}
                  </button>

                  {eligibleProviders.length === 0 ? (
                    <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', padding: '8px 4px' }}>
                      No specific {staffSingular.toLowerCase()} profiles listed for this item. We will auto-assign at scheduling.
                    </div>
                  ) : (
                    eligibleProviders.map((prov) => {
                      const active = staffPreferenceMode === 'manual' && Number(staffId) === Number(prov.id);
                      const provPrice = resolveProviderServicePrice(prov, service);
                      const provDur = resolveProviderServiceDuration(prov, service);
                      const specs = extractSpecialties(prov);
                      return (
                        <button
                          key={prov.id}
                          type="button"
                          className={`${wizard.optionCard} ${active ? wizard.optionCardSelected : ''}`}
                          style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12 }}
                          onClick={() => {
                            setStaffPreferenceMode('manual');
                            setStaffId(prov.id);
                          }}
                        >
                          <div style={{ width: 48, height: 48, borderRadius: 'var(--ub-radius-sm)', overflow: 'hidden', flexShrink: 0 }}>
                            <MediaFrame
                              src={prov.avatar_url}
                              alt={prov.display_name}
                              fallbackLabel={prov.display_name}
                              variant="avatar"
                              objectPosition="top center"
                              height={48}
                            />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{prov.display_name}</span>
                              <span className={common.mono} style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                                {formatMoney(provPrice, service.currency || currency)}
                              </span>
                            </div>
                            <div className={common.metaLine} style={{ marginTop: 2 }}>
                              {prov.title && <span>{prov.title}</span>}
                              {prov.title && <span aria-hidden="true">·</span>}
                              <span>{provDur} min</span>
                              {prov.is_active !== 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span style={{ color: 'var(--ub-success)' }}>Accepting bookings</span>
                                </>
                              )}
                            </div>
                            {(prov.bio || specs.length > 0) && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', marginTop: 4 }}>
                                {prov.bio || specs.join(' · ')}
                              </div>
                            )}
                          </div>
                          {active && <Check size={18} style={{ color: 'var(--ub-accent)', flexShrink: 0 }} />}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {canResource && service.requires_resource && resources.length > 0 && (
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="ub-svc-modal-resource">
                Preferred {resourceSingular} (Optional)
              </label>
              <select
                id="ub-svc-modal-resource"
                className={common.select}
                value={resourceId || ''}
                onChange={(e) => setResourceId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Automatic Assignment</option>
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}{r.capacity ? ` (Cap ${r.capacity})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '14px 20px', borderTop: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Selected total</div>
            <div className={common.mono} style={{ fontWeight: 700, fontSize: '1rem' }}>
              {formatMoney(basePriceMinor + addonsTotalMinor, service.currency || currency)}
              <span style={{ fontWeight: 400, color: 'var(--ub-text-muted)', fontSize: '0.8125rem', marginLeft: 8 }}>
                {baseDurationMin + addonsExtraMin} min
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={common.btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={common.btnPrimary} onClick={handleSubmit}>
              {existingItem ? 'Update in Booking' : 'Add to Booking'}
            </button>
          </div>
        </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/**
 * Provider Detail Modal (Provider-first entry point).
 * Shows provider bio, specialties, categories, and multi-selectable eligible services.
 * Adding services appends into the SAME shared booking state without wiping existing items.
 */
export function ProviderDetailModal({
  open,
  provider,
  allServices = [],
  existingBookingItems = [],
  canMultiService = true,
  terms = {},
  currency = 'USD',
  formatUnitLabel,
  onClose,
  onAddServices,
}) {
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [checkedServiceIds, setCheckedServiceIds] = useState([]);

  const eligibleServices = useMemo(() => {
    if (!provider) return [];
    return allServices.filter((svc) => isProviderEligibleForService(provider, svc.id));
  }, [provider, allServices]);

  const categories = useMemo(() => {
    const map = new Map();
    for (const svc of eligibleServices) {
      const cat = svc.category_name || terms.servicePlural || 'Services';
      if (!map.has(cat)) map.set(cat, cat);
    }
    return Array.from(map.keys());
  }, [eligibleServices, terms.servicePlural]);

  useEffect(() => {
    if (!open || !provider) return;
    setSelectedCategory('ALL');
    setCheckedServiceIds([]);
  }, [open, provider]);

  const dialogRef = useRef(null);
  const { zIndex } = useOverlayLayer({
    open: Boolean(open && provider),
    onEscape: onClose,
    lockScroll: true,
    containerRef: dialogRef,
  });

  if (!open || !provider) return null;

  const specialties = extractSpecialties(provider);
  const visibleServices = selectedCategory === 'ALL'
    ? eligibleServices
    : eligibleServices.filter((s) => (s.category_name || terms.servicePlural || 'Services') === selectedCategory);

  const toggleService = (svcId) => {
    if (!canMultiService) {
      setCheckedServiceIds((prev) => (prev.includes(svcId) ? [] : [svcId]));
      return;
    }
    setCheckedServiceIds((prev) => (prev.includes(svcId) ? prev.filter((id) => id !== svcId) : [...prev, svcId]));
  };

  const selectedList = eligibleServices.filter((s) => checkedServiceIds.includes(s.id));
  const newOnlyList = selectedList.filter(
    (s) => !existingBookingItems.some((it) => Number(it.service?.id) === Number(s.id))
  );
  const reassignCount = selectedList.length - newOnlyList.length;
  const selectedNewTotalMinor = newOnlyList.reduce((sum, s) => sum + resolveProviderServicePrice(provider, s), 0);

  const handleConfirmAdd = () => {
    if (selectedList.length === 0) return;
    onAddServices(
      selectedList.map((svc) => ({
        service: svc,
        staffId: provider.id,
        staffPreferenceMode: 'manual',
        staffName: provider.display_name,
        staffTitle: provider.title || '',
        priceMinor: resolveProviderServicePrice(provider, svc),
        durationMinutes: resolveProviderServiceDuration(provider, svc),
      }))
    );
  };

  return (
    <OverlayPortal open={Boolean(open && provider)}>
      <div
        className={common.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label={`${provider.display_name} profile`}
        style={{ zIndex }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div ref={dialogRef} tabIndex={-1} className={common.modalPanel} style={{ maxWidth: 720, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '90vh', outline: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, padding: '18px 20px', borderBottom: '1px solid var(--ub-border)' }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
            <div style={{ width: 64, height: 64, borderRadius: 'var(--ub-radius-md)', overflow: 'hidden', flexShrink: 0, border: '1px solid var(--ub-border)' }}>
              <MediaFrame
                src={provider.avatar_url}
                alt={provider.display_name}
                fallbackLabel={provider.display_name}
                variant="avatar"
                objectPosition="top center"
                height={64}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className={common.title} style={{ fontSize: '1.25rem', margin: 0 }}>{provider.display_name}</h3>
              <div className={common.metaLine} style={{ marginTop: 3 }}>
                {provider.title && <span>{provider.title}</span>}
                {provider.title && <span aria-hidden="true">·</span>}
                <span>{eligibleServices.length} eligible {eligibleServices.length === 1 ? 'service' : 'services'}</span>
              </div>
              {specialties.length > 0 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 4 }}>
                  {specialties.join(' · ')}
                </div>
              )}
            </div>
          </div>
          <button type="button" className={common.btnGhost} onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {provider.bio && (
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--ub-text-muted)', lineHeight: 1.55 }}>
              {provider.bio}
            </p>
          )}

          {categories.length > 1 && (
            <div className={common.segmented}>
              <button
                type="button"
                className={`${common.segmentBtn} ${selectedCategory === 'ALL' ? common.segmentBtnActive : ''}`}
                onClick={() => setSelectedCategory('ALL')}
              >
                All ({eligibleServices.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`${common.segmentBtn} ${selectedCategory === cat ? common.segmentBtnActive : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          <div>
            <div className={common.label} style={{ marginBottom: 8 }}>
              Select {canMultiService ? 'one or more services' : 'a service'} from {provider.display_name}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {visibleServices.length === 0 ? (
                <div style={{ fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
                  No eligible services available in this category.
                </div>
              ) : (
                visibleServices.map((svc) => {
                  const checked = checkedServiceIds.includes(svc.id);
                  const priceMinor = resolveProviderServicePrice(provider, svc);
                  const durationMin = resolveProviderServiceDuration(provider, svc);
                  const existingMatches = existingBookingItems.filter((it) => Number(it.service.id) === Number(svc.id));
                  const alreadyWithThisProvider = existingMatches.some((it) => Number(it.staffId) === Number(provider.id));
                  const alreadyWithAny = existingMatches.some((it) => !it.staffId || it.staffPreferenceMode === 'any');
                  const alreadyWithOther = existingMatches.some((it) => it.staffId && Number(it.staffId) !== Number(provider.id));
                  const otherName = existingMatches.find((it) => it.staffId && Number(it.staffId) !== Number(provider.id))?.staffName;

                  return (
                    <label
                      key={svc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '12px 14px',
                        borderRadius: 'var(--ub-radius-md)',
                        border: `1px solid ${checked ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                        background: checked ? 'var(--ub-accent-soft)' : 'var(--ub-surface)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleService(svc.id)}
                          style={{ marginTop: 3 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{svc.name}</div>
                          <div className={common.metaLine} style={{ marginTop: 2 }}>
                            <span>{svc.category_name || terms.serviceSingular || 'Service'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatUnitLabel ? formatUnitLabel({ ...svc, duration_minutes: durationMin }) : `${durationMin} min`}</span>
                            {alreadyWithThisProvider && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span style={{ color: 'var(--ub-success)', fontWeight: 600 }}>Already assigned to {provider.display_name}</span>
                              </>
                            )}
                            {!alreadyWithThisProvider && alreadyWithOther && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span style={{ color: 'var(--ub-warning)', fontWeight: 600 }}>
                                  In booking with {otherName || `another ${(terms.staffSingular || 'provider').toLowerCase()}`}
                                </span>
                              </>
                            )}
                            {!alreadyWithThisProvider && !alreadyWithOther && alreadyWithAny && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span style={{ color: 'var(--ub-warning)', fontWeight: 600 }}>
                                  In booking with Any Available {terms.staffSingular || 'Provider'}
                                </span>
                              </>
                            )}
                          </div>
                          {svc.description && (
                            <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', marginTop: 4 }}>
                              {svc.description}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className={common.mono} style={{ fontWeight: 600, fontSize: '0.875rem', whiteSpace: 'nowrap' }}>
                        {formatMoney(priceMinor, svc.currency || currency)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {existingBookingItems.length > 0 && (
            <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-subtle)', padding: '10px 12px', border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)' }}>
              Your existing {existingBookingItems.length} selected {existingBookingItems.length === 1 ? 'item' : 'items'} will remain in the same booking.
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '14px 20px', borderTop: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)' }}>
          <div style={{ fontSize: '0.875rem' }}>
            {selectedList.length > 0 ? (
              <span>
                <strong>
                  {newOnlyList.length > 0
                    ? `${newOnlyList.length} new`
                    : `${reassignCount} already in booking`}
                </strong>
                {newOnlyList.length > 0 && reassignCount > 0 && (
                  <span style={{ color: 'var(--ub-text-muted)' }}> · {reassignCount} to reassign</span>
                )}
                {newOnlyList.length > 0 && (
                  <span className={common.mono}> · +{formatMoney(selectedNewTotalMinor, currency)}</span>
                )}
              </span>
            ) : (
              <span style={{ color: 'var(--ub-text-muted)' }}>Check services to add them to your booking</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={common.btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={common.btnPrimary}
              disabled={selectedList.length === 0}
              onClick={handleConfirmAdd}
            >
              Add selected services{selectedList.length > 0 ? ` (${selectedList.length})` : ''}
            </button>
          </div>
        </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/**
 * Lightweight Provider Switcher Modal for recovery flows and Draft Cart item editing.
 */
export function ProviderQuickPickerModal({
  open,
  title = 'Choose Provider',
  service,
  currentStaffId = null,
  currentPreferenceMode = 'any',
  providers = [],
  terms = {},
  currency = 'USD',
  onClose,
  onSelect,
}) {
  const dialogRef = useRef(null);
  const { zIndex } = useOverlayLayer({
    open: Boolean(open && service),
    onEscape: onClose,
    lockScroll: true,
    containerRef: dialogRef,
  });

  if (!open || !service) return null;
  const eligible = providers.filter((p) => isProviderEligibleForService(p, service.id));
  const staffSingular = terms.staffSingular || 'Provider';

  return (
    <OverlayPortal open={Boolean(open && service)}>
      <div
        className={common.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ zIndex }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div ref={dialogRef} tabIndex={-1} className={common.modalPanel} style={{ maxWidth: 520, outline: 'none' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 className={common.title} style={{ fontSize: '1.125rem', margin: 0 }}>{title}</h3>
            <div className={common.metaLine} style={{ marginTop: 2 }}>{service.name}</div>
          </div>
          <button type="button" className={common.btnGhost} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className={`${wizard.optionCard} ${currentPreferenceMode === 'any' ? wizard.optionCardSelected : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12 }}
            onClick={() => onSelect({ staffId: null, staffPreferenceMode: 'any', staffName: null, staffTitle: '' })}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>Any Available {staffSingular}</div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>Automatically assign earliest eligible match</div>
            </div>
            {currentPreferenceMode === 'any' && <Check size={18} style={{ color: 'var(--ub-accent)' }} />}
          </button>

          {eligible.map((prov) => {
            const active = currentPreferenceMode === 'manual' && Number(currentStaffId) === Number(prov.id);
            return (
              <button
                key={prov.id}
                type="button"
                className={`${wizard.optionCard} ${active ? wizard.optionCardSelected : ''}`}
                style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12 }}
                onClick={() =>
                  onSelect({
                    staffId: prov.id,
                    staffPreferenceMode: 'manual',
                    staffName: prov.display_name,
                    staffTitle: prov.title || '',
                  })
                }
              >
                <div style={{ width: 42, height: 42, borderRadius: 'var(--ub-radius-sm)', overflow: 'hidden', flexShrink: 0 }}>
                  <MediaFrame src={prov.avatar_url} alt={prov.display_name} fallbackLabel={prov.display_name} variant="avatar" height={42} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{prov.display_name}</div>
                  <div className={common.metaLine}>
                    {prov.title && <span>{prov.title}</span>}
                    {prov.title && <span aria-hidden="true">·</span>}
                    <span className={common.mono}>{formatMoney(resolveProviderServicePrice(prov, service), service.currency || currency)}</span>
                  </div>
                </div>
                {active && <Check size={18} style={{ color: 'var(--ub-accent)' }} />}
              </button>
            );
          })}
        </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
