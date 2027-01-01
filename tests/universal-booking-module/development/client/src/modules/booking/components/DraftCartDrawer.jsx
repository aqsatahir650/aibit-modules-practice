'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Edit3, RefreshCw, Trash2, X } from 'lucide-react';
import common from '../styles/common.module.css';
import wizard from '../styles/wizard.module.css';
import { formatMoney } from '../utils/formatters.js';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { OverlayPortal, useOverlayLayer } from './ui/OverlayPortal.jsx';

/**
 * Persistent Shared Draft Cart & Review/Confirm Cart Drawer.
 * Includes bulk Select All / Deselect All / Remove Selected / Clear Cart controls
 * backed by ConfirmDialog, hides deposits when no policy requires one, removes
 * generic Pay Later, and clearly distinguishes unconfigured live card payments.
 */
export function DraftCartDrawer({
  open,
  draftBookings = [],
  canStaff = true,
  canDeposits = false,
  canPackages = false,
  paymentConfigured = false,
  paymentPolicy = null,
  features = {},
  terms = {},
  currency = 'USD',
  policy = null,
  customerDefaults = {},
  myPackages = [],
  onClose,
  onToggleSelect,
  onSelectAll,
  onDeselectAll,
  onRemoveBooking,
  onRemoveSelected,
  onClearCart,
  onEditBooking,
  onEditItem = null,
  onChangeItemProvider,
  onChangeItemTime,
  onCheckAvailability,
  onConfirmSelected,
  validating = false,
  submitting = false,
}) {
  const [expandedIds, setExpandedIds] = useState({});
  const [view, setView] = useState('cart'); // 'cart' | 'review'
  const [paymentMode, setPaymentMode] = useState('pay_at_location');
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [confirmState, setConfirmState] = useState(null); // { type: 'clear' | 'removeOne' | 'removeSelected', draftId? }
  const panelRef = useRef(null);

  const { zIndex } = useOverlayLayer({
    open,
    onEscape: confirmState ? null : () => {
      setView('cart');
      onClose?.();
    },
    lockScroll: true,
    containerRef: panelRef,
  });

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const selectedBookings = useMemo(
    () => draftBookings.filter((b) => b.selected !== false),
    [draftBookings]
  );

  const selectedTotalMinor = useMemo(
    () => selectedBookings.reduce((sum, b) => sum + Number(b.totalMinor || 0), 0),
    [selectedBookings]
  );

  const selectedDepositMinor = useMemo(
    () => selectedBookings.reduce((sum, b) => sum + Number(b.depositDueMinor || 0), 0),
    [selectedBookings]
  );

  const depositRequired = Boolean(canDeposits && selectedDepositMinor > 0);
  const allowCashForDeposit = Boolean(paymentPolicy?.allowCashForDeposit);
  const allowPayAtLocation = paymentPolicy?.allowPayAtLocation !== false && (!depositRequired || allowCashForDeposit);
  const effectivePaymentMode = !allowPayAtLocation && paymentMode === 'pay_at_location' ? 'card_online' : paymentMode;

  const hasConflicts = selectedBookings.some((b) =>
    (b.items || []).some((it) => it.availabilityStatus === 'unavailable' || !it.startAt || it.availabilityStatus === 'needs_time')
  );

  if (!open) return null;

  const staffSingular = terms.staffSingular || 'Provider';
  const allSelected = draftBookings.length > 0 && selectedBookings.length === draftBookings.length;

  const handleConfirmAction = () => {
    if (!confirmState) return;
    if (confirmState.type === 'clear' && onClearCart) {
      onClearCart();
      setView('cart');
    } else if (confirmState.type === 'removeOne' && confirmState.draftId) {
      onRemoveBooking(confirmState.draftId);
    } else if (confirmState.type === 'removeSelected' && onRemoveSelected) {
      onRemoveSelected();
    }
    setConfirmState(null);
  };

  return (
    <>
      <OverlayPortal open={open}>
        <div
          className={common.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label="Draft booking cart"
          style={{ justifyContent: 'flex-end', alignItems: 'stretch', padding: 0, zIndex }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setView('cart');
              onClose();
            }
          }}
        >
          <div
            ref={panelRef}
            tabIndex={-1}
            style={{
              width: '100%',
              maxWidth: 520,
              background: 'var(--ub-surface)',
              color: 'var(--ub-text)',
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              borderLeft: '1px solid var(--ub-border)',
              boxShadow: 'var(--ub-shadow-md)',
              outline: 'none',
            }}
          >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 20px', borderBottom: '1px solid var(--ub-border)' }}>
          <div>
            <h3 className={common.title} style={{ fontSize: '1.1875rem', margin: 0 }}>
              {view === 'review' ? 'Review & Confirm Cart' : `Booking Cart (${draftBookings.length})`}
            </h3>
            <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 2 }}>
              Draft only — times are not permanently reserved until confirmed.
            </div>
          </div>
          <button
            type="button"
            className={common.btnGhost}
            onClick={() => {
              setView('cart');
              onClose();
            }}
            aria-label="Close cart"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {draftBookings.length === 0 ? (
            <div className={common.emptyBox}>
              <div style={{ fontWeight: 600, color: 'var(--ub-text)', marginBottom: 6 }}>Your draft cart is empty</div>
              <p style={{ margin: 0, fontSize: '0.875rem' }}>
                Add {terms.servicePlural?.toLowerCase() || 'services'} from any discovery view and save them as a draft booking to review together.
              </p>
            </div>
          ) : view === 'cart' ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                  {selectedBookings.length} of {draftBookings.length} selected
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {draftBookings.length > 1 && (
                    <button
                      type="button"
                      className={common.btnGhost}
                      style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.75rem' }}
                      onClick={() => (allSelected ? onDeselectAll?.() : onSelectAll?.())}
                    >
                      {allSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={common.btnSecondary}
                    style={{ minHeight: 32, padding: '5px 10px', fontSize: '0.75rem' }}
                    disabled={validating}
                    onClick={onCheckAvailability}
                  >
                    <RefreshCw size={13} />
                    {validating ? 'Checking...' : 'Check Availability'}
                  </button>
                </div>
              </div>

              {selectedBookings.length > 0 && (onRemoveSelected || onClearCart) && (
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  {onRemoveSelected && selectedBookings.length > 0 && selectedBookings.length < draftBookings.length && (
                    <button
                      type="button"
                      className={common.btnGhost}
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                      onClick={() => setConfirmState({ type: 'removeSelected' })}
                    >
                      Remove Selected ({selectedBookings.length})
                    </button>
                  )}
                  {onClearCart && (
                    <button
                      type="button"
                      className={common.btnGhost}
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                      onClick={() => setConfirmState({ type: 'clear' })}
                    >
                      <Trash2 size={13} />
                      Clear Cart
                    </button>
                  )}
                </div>
              )}

              {draftBookings.map((bk) => {
                const isExpanded = expandedIds[bk.draftId] !== false;
                const items = bk.items || [];
                const bkConflicts = items.filter((it) => it.availabilityStatus === 'unavailable');
                const bkNeedsTime = items.filter((it) => !it.startAt || it.availabilityStatus === 'needs_time');
                return (
                  <div
                    key={bk.draftId}
                    style={{
                      border: `1px solid ${bkConflicts.length > 0 ? 'var(--ub-danger)' : bk.selected !== false ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                      borderRadius: 'var(--ub-radius-md)',
                      background: 'var(--ub-surface)',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, background: 'var(--ub-surface-subtle)' }}>
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer', flex: 1, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={bk.selected !== false}
                          onChange={() => onToggleSelect(bk.draftId)}
                          style={{ marginTop: 3 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>
                            {items.length} {items.length === 1 ? (terms.serviceSingular || 'Service') : (terms.servicePlural || 'Services')}
                            {bk.branchName ? ` · ${bk.branchName}` : ''}
                          </div>
                          <div className={common.metaLine} style={{ marginTop: 2 }}>
                            <span>{bk.schedulingMode === 'independent' ? 'By Service' : 'Together'}</span>
                            <span aria-hidden="true">·</span>
                            <span className={common.mono}>{formatMoney(bk.totalMinor || 0, bk.currency || currency)}</span>
                            {bkConflicts.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span style={{ color: 'var(--ub-danger)', fontWeight: 600 }}>Unavailable item</span>
                              </>
                            )}
                            {bkConflicts.length === 0 && bkNeedsTime.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  style={{
                                    color: 'var(--ub-warning)',
                                    fontWeight: 700,
                                    fontSize: '0.72rem',
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                    border: '1px solid rgba(217,119,6,0.4)',
                                    background: 'rgba(217,119,6,0.08)',
                                  }}
                                >
                                  Needs Scheduling
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </label>
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ minHeight: 30, padding: '4px 6px' }}
                        onClick={() => toggleExpand(bk.draftId)}
                        aria-label={isExpanded ? 'Collapse booking items' : 'Expand booking items'}
                      >
                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                    </div>

                    {isExpanded && (
                      <div style={{ padding: '8px 14px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {items.map((it) => {
                          const isUnavailable = it.availabilityStatus === 'unavailable';
                          const missingTime = !it.startAt || it.availabilityStatus === 'needs_time';
                          return (
                            <div key={it.uid} style={{ paddingTop: 8, borderTop: '1px solid var(--ub-border)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{it.service?.name || 'Service'}</div>
                                  {isUnavailable ? (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'rgba(220,38,38,0.1)', color: 'var(--ub-danger)' }}>
                                      Unavailable
                                    </span>
                                  ) : missingTime ? (
                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'rgba(217,119,6,0.12)', color: 'var(--ub-warning)' }}>
                                      Needs Scheduling
                                    </span>
                                  ) : null}
                                </div>
                                <span className={common.mono} style={{ fontSize: '0.8125rem' }}>
                                  {formatMoney(it.priceMinor || 0, bk.currency || currency)}
                                </span>
                              </div>
                              <div className={common.metaLine} style={{ marginTop: 2 }}>
                                <span>{it.date && it.localTime ? `${it.date} · ${it.localTime}` : 'Needs Scheduling'}</span>
                                {canStaff && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {it.staffName || `Any Available ${staffSingular}`}
                                      {it.autoAssigned ? ' (Auto Assigned)' : ''}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{it.durationMinutes} min</span>
                              </div>
                              {(isUnavailable || missingTime) && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
                                  <span style={{ fontSize: '0.75rem', color: isUnavailable ? 'var(--ub-danger)' : 'var(--ub-warning)' }}>
                                    {it.unavailableReason || 'Select a date and time to continue.'}
                                  </span>
                                  <button
                                    type="button"
                                    className={common.btnGhost}
                                    style={{ minHeight: 26, padding: '2px 6px', fontSize: '0.75rem', color: 'var(--ub-accent)', whiteSpace: 'nowrap' }}
                                    onClick={() => (onEditItem ? onEditItem(bk.draftId, it.uid, 'time') : onChangeItemTime(bk.draftId, it.uid))}
                                  >
                                    Resolve Issue
                                  </button>
                                </div>
                              )}
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
                                {onEditItem && (
                                  <button
                                    type="button"
                                    className={common.btnGhost}
                                    style={{ minHeight: 28, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                                    onClick={() => onEditItem(bk.draftId, it.uid, 'service')}
                                  >
                                    <Edit3 size={12} />
                                    Edit item
                                  </button>
                                )}
                                {canStaff && (
                                  <button
                                    type="button"
                                    className={common.btnGhost}
                                    style={{ minHeight: 28, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                                    onClick={() => (onEditItem ? onEditItem(bk.draftId, it.uid, 'provider') : onChangeItemProvider(bk.draftId, it.uid))}
                                  >
                                    Change {staffSingular.toLowerCase()}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={common.btnGhost}
                                  style={{ minHeight: 28, padding: '2px 0', fontSize: '0.75rem', color: 'var(--ub-accent)' }}
                                  onClick={() => (onEditItem ? onEditItem(bk.draftId, it.uid, 'time') : onChangeItemTime(bk.draftId, it.uid))}
                                >
                                  Change time
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--ub-border)', gap: 8 }}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 34, padding: '6px 12px', fontSize: '0.8125rem' }}
                            onClick={() => onEditBooking(bk.draftId)}
                          >
                            Edit booking
                          </button>
                          <button
                            type="button"
                            className={common.btnGhost}
                            style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.8125rem', color: 'var(--ub-danger)' }}
                            onClick={() => setConfirmState({ type: 'removeOne', draftId: bk.draftId, count: items.length })}
                          >
                            <Trash2 size={14} />
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {selectedBookings.map((bk, bIdx) => (
                <div key={bk.draftId} style={{ padding: 14, border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)' }}>
                  <div style={{ fontWeight: 600, marginBottom: 8 }}>
                    Booking {bIdx + 1}{bk.branchName ? ` · ${bk.branchName}` : ''}
                  </div>
                  {(bk.items || []).map((it) => (
                    <div key={it.uid} className={wizard.summaryRow} style={{ padding: '6px 0' }}>
                      <div>
                        <div style={{ fontWeight: 500, fontSize: '0.875rem' }}>{it.service?.name}</div>
                        <div className={common.metaLine}>
                          <span>{it.date && it.localTime ? `${it.date} · ${it.localTime}` : 'Unscheduled'}</span>
                          {canStaff && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {it.staffName || `Any Available ${staffSingular}`}
                                {it.autoAssigned ? ' (Auto Assigned)' : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className={common.mono} style={{ fontSize: '0.8125rem' }}>
                        {formatMoney(it.priceMinor || 0, bk.currency || currency)}
                      </span>
                    </div>
                  ))}
                  <div className={wizard.summaryRow} style={{ borderBottom: 'none', paddingBottom: 0, fontWeight: 600 }}>
                    <span>Booking Total</span>
                    <span className={common.mono}>{formatMoney(bk.totalMinor || 0, bk.currency || currency)}</span>
                  </div>
                </div>
              ))}

              {canPackages && myPackages.filter((p) => p.remaining_credits > 0 && p.status === 'active').length > 0 && (
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="ub-cart-pkg">Redeem Package Credit (Optional)</label>
                  <select
                    id="ub-cart-pkg"
                    className={common.select}
                    value={selectedPackageId}
                    onChange={(e) => setSelectedPackageId(e.target.value)}
                  >
                    <option value="">Pay standard price</option>
                    {myPackages
                      .filter((p) => p.remaining_credits > 0 && p.status === 'active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.package_name} ({p.remaining_credits} credits left)
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {features['payment-integration'] !== false && (
                <div>
                  <div className={common.label} style={{ marginBottom: 8 }}>Payment Method</div>
                  <div className={common.segmented}>
                    {[
                      ...(allowPayAtLocation ? [{ id: 'pay_at_location', label: 'Cash / Pay at Location' }] : []),
                      { id: 'card_online', label: 'Card / Online Payment' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`${common.segmentBtn} ${effectivePaymentMode === opt.id ? common.segmentBtnActive : ''}`}
                        onClick={() => setPaymentMode(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {effectivePaymentMode === 'card_online' && !paymentConfigured && (
                    <div style={{ marginTop: 8, fontSize: '0.78rem', color: 'var(--ub-warning)', padding: '8px 10px', border: '1px solid rgba(217,119,6,0.35)', borderRadius: 6, background: 'rgba(217,119,6,0.06)' }}>
                      Live online card payments are not yet connected to the Payment Module. Choose Cash / Pay at Location if permitted to confirm immediately.
                    </div>
                  )}
                </div>
              )}

              <div style={{ padding: 12, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-sm)', fontSize: '0.8125rem' }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Customer</div>
                <div style={{ color: 'var(--ub-text-muted)' }}>
                  {customerDefaults.firstName || 'Guest'} {customerDefaults.lastName || ''}
                  {customerDefaults.email ? ` · ${customerDefaults.email}` : ' (Complete contact info in wizard)'}
                </div>
              </div>

              <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-subtle)', padding: '10px 12px', border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)' }}>
                <strong style={{ color: 'var(--ub-text)' }}>Policy Summary:</strong>{' '}
                {policy?.cancellation_deadline_hours != null
                  ? `Free cancellation or reschedule up to ${policy.cancellation_deadline_hours} hours before your scheduled time.`
                  : 'Standard cancellation and reschedule policy applies.'}
              </div>

              {hasConflicts && (
                <div className={wizard.alertBox} style={{ borderColor: 'var(--ub-danger)', color: 'var(--ub-danger)' }}>
                  One or more selected items need a date/time or are unavailable. Return to the cart to resolve highlighted items or deselect them.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {draftBookings.length > 0 && (
          <div style={{ padding: '16px 20px', borderTop: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontWeight: 600 }}>Total Booking Amount ({selectedBookings.length})</span>
              <span className={common.mono} style={{ fontWeight: 700, fontSize: '1.0625rem' }}>
                {formatMoney(selectedTotalMinor, currency)}
              </span>
            </div>
            {depositRequired && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--ub-text)' }}>
                  <span>Deposit Due Now</span>
                  <span className={common.mono}>{formatMoney(selectedDepositMinor, currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                  <span>Remaining Balance (Due at Location)</span>
                  <span className={common.mono}>{formatMoney(Math.max(0, selectedTotalMinor - selectedDepositMinor), currency)}</span>
                </div>
              </>
            )}

            {view === 'cart' && hasConflicts && (
              <div style={{ fontSize: '0.78rem', color: 'var(--ub-danger)', background: 'rgba(220,38,38,0.06)', border: '1px solid rgba(220,38,38,0.28)', borderRadius: 6, padding: '7px 10px' }}>
                Resolve unavailable or unscheduled items (marked <strong>Needs Scheduling</strong>) or deselect them before continuing.
              </div>
            )}

            {view === 'cart' ? (
              <button
                type="button"
                className={common.btnPrimary}
                disabled={selectedBookings.length === 0 || hasConflicts}
                title={hasConflicts ? 'Resolve unavailable or unscheduled items before booking.' : undefined}
                onClick={() => setView('review')}
              >
                Book Selected ({selectedBookings.length})
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className={common.btnSecondary} onClick={() => setView('cart')} disabled={submitting}>
                  Back to Cart
                </button>
                <button
                  type="button"
                  className={common.btnPrimary}
                  style={{ flex: 1 }}
                  disabled={
                    submitting ||
                    hasConflicts ||
                    selectedBookings.length === 0 ||
                    (effectivePaymentMode === 'card_online' && !paymentConfigured)
                  }
                  onClick={() => onConfirmSelected({ paymentMode: effectivePaymentMode, customerPackageId: selectedPackageId || null })}
                >
                  {submitting
                    ? 'Confirming...'
                    : depositRequired && effectivePaymentMode === 'card_online'
                    ? `Pay Deposit & Confirm`
                    : `Confirm Selected (${selectedBookings.length})`}
                </button>
              </div>
            )}
          </div>
        )}
          </div>
        </div>
      </OverlayPortal>

      <ConfirmDialog
        open={Boolean(confirmState)}
        tone="danger"
        title={
          confirmState?.type === 'clear'
            ? 'Remove all booking drafts from your cart?'
            : confirmState?.type === 'removeSelected'
            ? `Remove ${selectedBookings.length} selected draft${selectedBookings.length === 1 ? '' : 's'}?`
            : 'Remove this booking draft?'
        }
        message={
          confirmState?.type === 'clear'
            ? 'All saved drafts in your cart and any temporary slot holds will be cleared. Your confirmed bookings and account details are not affected.'
            : 'This will remove the selected draft booking from your cart and release any temporary slot holds.'
        }
        affectedCount={
          confirmState?.type === 'clear'
            ? draftBookings.length
            : confirmState?.type === 'removeSelected'
            ? selectedBookings.length
            : 1
        }
        confirmLabel={confirmState?.type === 'clear' ? 'Clear Cart' : 'Remove Draft'}
        cancelLabel="Keep Cart"
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmState(null)}
      />
    </>
  );
}
