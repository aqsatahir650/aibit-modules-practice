'use client';

import React, { useMemo, useState } from 'react';
import { Copy, Eye, Plus, X } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';

function bpsToPct(bps) {
  const n = Number(bps || 0) / 100;
  return Number.isFinite(n) ? String(Number(n.toFixed(2))) : '0';
}

function pctToBps(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return 0;
  return Math.min(10000, Math.max(0, Math.round(n * 100)));
}

function emptyPolicyForm() {
  return {
    id: null,
    name: '',
    branch_id: '',
    service_id: '',
    is_default: false,
    auto_confirm: true,
    min_notice_minutes: '60',
    max_advance_days: '90',
    slot_interval_minutes: '15',
    hold_ttl_seconds: '600',
    allow_cancellation: true,
    cancellation_deadline_hours: '24',
    late_cancellation_fee_pct: '0',
    require_cancel_approval: false,
    restore_package_credit_on_cancel: true,
    allow_reschedule: true,
    reschedule_deadline_hours: '12',
    max_reschedules: '3',
    allow_simultaneous_multi_service: false,
    advance_payment_mode: 'none',
    deposit_pct: '0',
    deposit_fixed_major: '0',
    deposit_calculation_base: 'after_tax_discount',
    deposit_min_major: '',
    deposit_max_major: '',
    allow_pay_at_location: true,
    allow_cash_for_deposit: false,
    deposit_refundable: true,
    no_show_fee_pct: '0',
    reschedule_fee_major: '0',
    refund_deadline_hours: '24',
    tax_pct: '0',
  };
}

function inferAdvanceMode(pol) {
  const mode = pol.advance_payment_mode;
  if (['none', 'percentage', 'fixed', 'full'].includes(mode)) return mode;
  if (Number(pol.deposit_fixed_minor || 0) > 0) return 'fixed';
  if (Number(pol.deposit_bps || 0) >= 10000) return 'full';
  if (Number(pol.deposit_bps || 0) > 0) return 'percentage';
  return 'none';
}

function formatAdvanceSummary(pol) {
  const mode = inferAdvanceMode(pol);
  if (mode === 'none') return 'No advance';
  if (mode === 'full') return '100% upfront';
  if (mode === 'fixed') {
    const amt = (Number(pol.deposit_fixed_minor || 0) / 100).toFixed(2);
    return `$${amt} fixed`;
  }
  return `${bpsToPct(pol.deposit_bps)}% deposit`;
}

function policyToForm(pol) {
  return {
    id: pol.id,
    name: pol.name || '',
    branch_id: pol.branch_id ? String(pol.branch_id) : '',
    service_id: pol.service_id ? String(pol.service_id) : '',
    is_default: Boolean(pol.is_default),
    auto_confirm: pol.auto_confirm !== undefined ? Boolean(pol.auto_confirm) : true,
    min_notice_minutes: String(pol.min_notice_minutes ?? 60),
    max_advance_days: String(pol.max_advance_days ?? 90),
    slot_interval_minutes: String(pol.slot_interval_minutes ?? 15),
    hold_ttl_seconds: String(pol.hold_ttl_seconds ?? 600),
    allow_cancellation: pol.allow_cancellation !== undefined ? Boolean(pol.allow_cancellation) : true,
    cancellation_deadline_hours: String(pol.cancellation_deadline_hours ?? 24),
    late_cancellation_fee_pct: bpsToPct(pol.late_cancellation_fee_bps ?? pol.late_cancel_fee_bps ?? 0),
    require_cancel_approval: Boolean(pol.require_cancel_approval),
    restore_package_credit_on_cancel: pol.restore_package_credit_on_cancel !== undefined ? Boolean(pol.restore_package_credit_on_cancel) : true,
    allow_reschedule: pol.allow_reschedule !== undefined ? Boolean(pol.allow_reschedule) : true,
    reschedule_deadline_hours: String(pol.reschedule_deadline_hours ?? 12),
    max_reschedules: String(pol.max_reschedules ?? 3),
    allow_simultaneous_multi_service: Boolean(pol.allow_simultaneous_multi_service),
    advance_payment_mode: inferAdvanceMode(pol),
    deposit_pct: bpsToPct(pol.deposit_bps ?? 0),
    deposit_fixed_major: String(Number((Number(pol.deposit_fixed_minor || 0) / 100).toFixed(2))),
    deposit_calculation_base: pol.deposit_calculation_base || 'after_tax_discount',
    deposit_min_major: pol.deposit_min_minor != null ? String(Number((Number(pol.deposit_min_minor) / 100).toFixed(2))) : '',
    deposit_max_major: pol.deposit_max_minor != null ? String(Number((Number(pol.deposit_max_minor) / 100).toFixed(2))) : '',
    allow_pay_at_location: pol.allow_pay_at_location !== undefined ? Boolean(pol.allow_pay_at_location) : true,
    allow_cash_for_deposit: Boolean(pol.allow_cash_for_deposit),
    deposit_refundable: pol.deposit_refundable !== undefined ? Boolean(pol.deposit_refundable) : true,
    no_show_fee_pct: bpsToPct(pol.no_show_fee_bps ?? 0),
    reschedule_fee_major: String(Number((Number(pol.reschedule_fee_minor || 0) / 100).toFixed(2))),
    refund_deadline_hours: String(pol.refund_deadline_hours ?? pol.cancellation_deadline_hours ?? 24),
    tax_pct: bpsToPct(pol.tax_bps ?? 0),
  };
}

function majorToMinorOrNull(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function AdminPoliciesManager({
  policies = [],
  branches = [],
  services = [],
  onSavePolicy,
  onDeletePolicy,
  isSuperAdmin = true,
  defaultBranchId = '',
  allowGlobalPolicies = true,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyPolicyForm);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmSavePayload, setConfirmSavePayload] = useState(null);
  const [confirmDefaultTarget, setConfirmDefaultTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [detailPolicy, setDetailPolicy] = useState(null);

  const branchMap = useMemo(() => new Map(branches.map((b) => [Number(b.id), b.name])), [branches]);
  const serviceMap = useMemo(() => new Map(services.map((s) => [Number(s.id), s.name])), [services]);

  const openCreate = () => {
    setForm({
      ...emptyPolicyForm(),
      branch_id: defaultBranchId ? String(defaultBranchId) : '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (pol) => {
    setForm(policyToForm(pol));
    setFormError('');
    setModalOpen(true);
  };

  const openDuplicate = (pol) => {
    const cloned = policyToForm(pol);
    setForm({
      ...cloned,
      id: null,
      name: `${cloned.name} (Copy)`,
      is_default: false,
    });
    setFormError('');
    setModalOpen(true);
  };

  const buildPayload = () => {
    const mode = form.advance_payment_mode || 'none';
    const depositBps = mode === 'percentage' ? pctToBps(form.deposit_pct) : mode === 'full' ? 10000 : 0;
    const depositFixedMinor = mode === 'fixed' ? (majorToMinorOrNull(form.deposit_fixed_major) || 0) : 0;
    return {
      id: form.id || undefined,
      name: form.name.trim(),
      branch_id: form.branch_id ? Number(form.branch_id) : null,
      service_id: form.service_id ? Number(form.service_id) : null,
      is_default: Boolean(form.is_default),
      auto_confirm: Boolean(form.auto_confirm),
      min_notice_minutes: Number(form.min_notice_minutes || 0),
      max_advance_days: Number(form.max_advance_days || 90),
      slot_interval_minutes: Number(form.slot_interval_minutes || 15),
      hold_ttl_seconds: Number(form.hold_ttl_seconds || 600),
      allow_cancellation: Boolean(form.allow_cancellation),
      cancellation_deadline_hours: Number(form.cancellation_deadline_hours || 0),
      late_cancellation_fee_bps: pctToBps(form.late_cancellation_fee_pct),
      require_cancel_approval: Boolean(form.require_cancel_approval),
      restore_package_credit_on_cancel: Boolean(form.restore_package_credit_on_cancel),
      allow_reschedule: Boolean(form.allow_reschedule),
      reschedule_deadline_hours: Number(form.reschedule_deadline_hours || 0),
      max_reschedules: Number(form.max_reschedules || 0),
      allow_simultaneous_multi_service: Boolean(form.allow_simultaneous_multi_service),
      advance_payment_mode: mode,
      deposit_bps: depositBps,
      deposit_fixed_minor: depositFixedMinor,
      deposit_calculation_base: form.deposit_calculation_base || 'after_tax_discount',
      deposit_min_minor: mode === 'none' ? null : majorToMinorOrNull(form.deposit_min_major),
      deposit_max_minor: mode === 'none' ? null : majorToMinorOrNull(form.deposit_max_major),
      allow_pay_at_location: Boolean(form.allow_pay_at_location),
      allow_cash_for_deposit: Boolean(form.allow_cash_for_deposit),
      deposit_refundable: Boolean(form.deposit_refundable),
      no_show_fee_bps: pctToBps(form.no_show_fee_pct),
      reschedule_fee_minor: majorToMinorOrNull(form.reschedule_fee_major) || 0,
      refund_deadline_hours: Number(form.refund_deadline_hours ?? form.cancellation_deadline_hours ?? 24),
      tax_bps: pctToBps(form.tax_pct),
    };
  };

  const commitSavePolicy = async (payload) => {
    setBusy(true);
    try {
      await onSavePolicy(payload);
      setConfirmSavePayload(null);
      setModalOpen(false);
    } catch (err) {
      setFormError(err.message || 'Failed to save policy.');
      setConfirmSavePayload(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setFormError('Policy name is required.');
      return;
    }
    const payload = buildPayload();
    setFormError('');
    if (form.id || form.is_default) {
      setConfirmSavePayload(payload);
      return;
    }
    await commitSavePolicy(payload);
  };

  const handleConfirmSetDefault = async () => {
    if (!confirmDefaultTarget) return;
    setBusy(true);
    try {
      await onSavePolicy({
        ...confirmDefaultTarget,
        branch_id: null,
        service_id: null,
        is_default: true,
      });
      setConfirmDefaultTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await onDeletePolicy(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const lateFeePreview = Number(form.late_cancellation_fee_pct || 0);
  const refundOnLate = Math.max(0, 100 - Math.min(100, lateFeePreview));

  // Sample advance payment preview on a $120.00 service
  const sampleSubtotal = 120;
  const sampleTaxPct = Number(form.tax_pct || 0);
  const sampleTax = sampleSubtotal * (sampleTaxPct / 100);
  const sampleTotal = sampleSubtotal + sampleTax;
  const sampleBase = form.deposit_calculation_base === 'before_tax_discount' ? sampleSubtotal : sampleTotal;
  let sampleDeposit = 0;
  if (form.advance_payment_mode === 'full') {
    sampleDeposit = sampleTotal;
  } else if (form.advance_payment_mode === 'percentage') {
    sampleDeposit = sampleBase * (Math.min(100, Math.max(0, Number(form.deposit_pct || 0))) / 100);
  } else if (form.advance_payment_mode === 'fixed') {
    sampleDeposit = Math.max(0, Number(form.deposit_fixed_major || 0));
  }
  if (form.advance_payment_mode !== 'none' && sampleDeposit > 0) {
    const minCap = form.deposit_min_major !== '' ? Number(form.deposit_min_major) : null;
    const maxCap = form.deposit_max_major !== '' ? Number(form.deposit_max_major) : null;
    if (minCap != null && Number.isFinite(minCap)) sampleDeposit = Math.max(sampleDeposit, minCap);
    if (maxCap != null && Number.isFinite(maxCap)) sampleDeposit = Math.min(sampleDeposit, maxCap);
    sampleDeposit = Math.min(sampleDeposit, sampleTotal);
  }
  const sampleRemaining = Math.max(0, sampleTotal - sampleDeposit);
  const sampleLateCancelFee = sampleTotal * (Math.min(100, Math.max(0, lateFeePreview)) / 100);
  const noShowFeePreview = Math.min(100, Math.max(0, Number(form.no_show_fee_pct || 0)));
  const sampleNoShowFee = sampleTotal * (noShowFeePreview / 100);
  const sampleRescheduleFee = Math.max(0, Number(form.reschedule_fee_major || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className={common.sectionHeader} style={{ marginBottom: 0 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>Cancellation, Advance Payment & Refund Policies</h3>
          <p className={common.subtitle} style={{ marginTop: 4 }}>
            Define global or branch/service-specific rules for advance deposits, free cancellation windows, late fees, refunds, and rescheduling.
          </p>
        </div>
        <button type="button" className={common.btnPrimary} onClick={openCreate}>
          <Plus size={16} />
          Add Policy
        </button>
      </div>

      {policies.length === 0 ? (
        <EmptyState
          title="No policies configured"
          description="Create your first cancellation, advance payment, and refund policy to govern booking rules."
          actionLabel="Add Policy"
          onAction={openCreate}
        />
      ) : (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Policy</th>
                <th>Scope</th>
                <th className={common.numCol}>Cancel Window</th>
                <th className={common.numCol}>Late Fee / Refund</th>
                <th className={common.numCol}>Advance Payment</th>
                <th className={common.numCol}>Default Tax</th>
                <th className={common.numCol}>Reschedule</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((pol) => {
                const latePct = Number((Number(pol.late_cancellation_fee_bps ?? pol.late_cancel_fee_bps ?? 0) / 100).toFixed(2));
                const refundPct = Math.max(0, 100 - latePct);
                const scopeParts = [];
                if (pol.branch_id) scopeParts.push(branchMap.get(Number(pol.branch_id)) || `Branch #${pol.branch_id}`);
                if (pol.service_id) scopeParts.push(serviceMap.get(Number(pol.service_id)) || `Service #${pol.service_id}`);
                const scopeLabel = scopeParts.length ? scopeParts.join(' · ') : 'All Locations & Services';
                return (
                  <tr key={pol.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{pol.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', marginTop: 2 }}>
                        {pol.is_default ? 'Active Default · ' : ''}
                        {pol.auto_confirm ? 'Auto-confirm' : 'Manual approval'} · {pol.min_notice_minutes}m notice
                      </div>
                    </td>
                    <td style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>{scopeLabel}</td>
                    <td className={`${common.numCol} ${common.tabular}`}>
                      {pol.allow_cancellation === false ? 'Disabled' : `${pol.cancellation_deadline_hours} hr`}
                    </td>
                    <td className={`${common.numCol} ${common.tabular}`}>
                      {pol.allow_cancellation === false ? '—' : `${latePct}% fee · ${refundPct}% refund`}
                    </td>
                    <td className={`${common.numCol} ${common.tabular}`}>
                      {formatAdvanceSummary(pol)}
                    </td>
                    <td className={`${common.numCol} ${common.tabular}`}>
                      {bpsToPct(pol.tax_bps)}%
                    </td>
                    <td className={`${common.numCol} ${common.tabular}`}>
                      {pol.allow_reschedule === false ? 'Disabled' : `${pol.reschedule_deadline_hours} hr (max ${pol.max_reschedules ?? 3})`}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className={common.btnSecondary}
                          style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                          onClick={() => setDetailPolicy(pol)}
                        >
                          <Eye size={13} /> Details
                        </button>
                        <ActionMenu
                          ariaLabel={`Actions for ${pol.name}`}
                          items={[
                            ...((isSuperAdmin || pol.branch_id)
                              ? [{ label: 'Edit Policy', onClick: () => openEdit(pol) }]
                              : []),
                            { label: 'Duplicate Policy', onClick: () => openDuplicate(pol) },
                            ...(isSuperAdmin && !pol.is_default && !pol.branch_id && !pol.service_id
                              ? [{ label: 'Set as Default', disabled: busy, onClick: () => setConfirmDefaultTarget(pol) }]
                              : []),
                            ...((isSuperAdmin || pol.branch_id) && !pol.is_default && policies.length > 1
                              ? [{ label: 'Delete Policy', destructive: true, onClick: () => setDeleteTarget(pol) }]
                              : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={form.id ? 'Edit Booking Policy' : 'Create Booking Policy'}>
          <form className={common.modalPanel} style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }} onSubmit={handleSubmit}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 className={common.title} style={{ fontSize: '1.2rem' }}>{form.id ? 'Edit Policy' : 'Add New Policy'}</h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
                  Existing confirmed bookings retain their original policy snapshot.
                </p>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            {formError && (
              <p className={common.errorText} style={{ marginBottom: 12, fontSize: '0.8125rem' }}>{formError}</p>
            )}

            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="pol-name">Policy Name <span className={common.requiredMark}>*</span></label>
                <input
                  id="pol-name"
                  className={common.input}
                  placeholder="e.g., Standard Flexible, Peak Weekend, Non-Refundable"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-branch">Location Scope</label>
                <select id="pol-branch" className={common.select} value={form.branch_id} onChange={(e) => setForm((p) => ({ ...p, branch_id: e.target.value }))} disabled={!allowGlobalPolicies && branches.length <= 1}>
                  {allowGlobalPolicies && <option value="">All Locations (Global)</option>}
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-service">Service Scope</label>
                <select id="pol-service" className={common.select} value={form.service_id} onChange={(e) => setForm((p) => ({ ...p, service_id: e.target.value }))}>
                  <option value="">All Services</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>

              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--ub-border)', paddingTop: 12 }}>
                <label className={common.label} htmlFor="pol-adv-mode">Advance Payment / Deposit Mode</label>
                <select
                  id="pol-adv-mode"
                  className={common.select}
                  value={form.advance_payment_mode}
                  onChange={(e) => setForm((p) => ({ ...p, advance_payment_mode: e.target.value }))}
                >
                  <option value="none">No Advance Payment (Default)</option>
                  <option value="percentage">Percentage Deposit</option>
                  <option value="fixed">Fixed Deposit Amount</option>
                  <option value="full">Full Payment Upfront (100%)</option>
                </select>
              </div>

              {form.advance_payment_mode === 'percentage' && (
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pol-deposit">Deposit Percentage (%)</label>
                  <input id="pol-deposit" type="number" min="0" max="100" step="0.5" className={common.input} value={form.deposit_pct} onChange={(e) => setForm((p) => ({ ...p, deposit_pct: e.target.value }))} />
                </div>
              )}

              {form.advance_payment_mode === 'fixed' && (
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pol-deposit-fixed">Fixed Deposit Amount</label>
                  <input id="pol-deposit-fixed" type="number" min="0" step="0.5" className={common.input} value={form.deposit_fixed_major} onChange={(e) => setForm((p) => ({ ...p, deposit_fixed_major: e.target.value }))} />
                </div>
              )}

              {form.advance_payment_mode !== 'none' && form.advance_payment_mode !== 'full' && (
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pol-calc-base">Calculation Base</label>
                  <select id="pol-calc-base" className={common.select} value={form.deposit_calculation_base} onChange={(e) => setForm((p) => ({ ...p, deposit_calculation_base: e.target.value }))}>
                    <option value="after_tax_discount">After tax & discounts (Final Total)</option>
                    <option value="after_discount">After discounts (before tax)</option>
                    <option value="before_tax_discount">Subtotal (before tax & discounts)</option>
                  </select>
                </div>
              )}

              {form.advance_payment_mode !== 'none' && (
                <>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pol-dep-min">Minimum Deposit Cap (Optional)</label>
                    <input id="pol-dep-min" type="number" min="0" step="0.5" placeholder="No minimum" className={common.input} value={form.deposit_min_major} onChange={(e) => setForm((p) => ({ ...p, deposit_min_major: e.target.value }))} />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pol-dep-max">Maximum Deposit Cap (Optional)</label>
                    <input id="pol-dep-max" type="number" min="0" step="0.5" placeholder="No maximum" className={common.input} value={form.deposit_max_major} onChange={(e) => setForm((p) => ({ ...p, deposit_max_major: e.target.value }))} />
                  </div>
                </>
              )}

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-cancel-hrs">Free Cancellation Window (hours)</label>
                <input id="pol-cancel-hrs" type="number" min="0" max="720" className={common.input} value={form.cancellation_deadline_hours} onChange={(e) => setForm((p) => ({ ...p, cancellation_deadline_hours: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-late-fee">Late Cancellation Fee (%)</label>
                <input id="pol-late-fee" type="number" min="0" max="100" step="0.5" className={common.input} value={form.late_cancellation_fee_pct} onChange={(e) => setForm((p) => ({ ...p, late_cancellation_fee_pct: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-noshow-fee">No-Show Fee (%)</label>
                <input id="pol-noshow-fee" type="number" min="0" max="100" step="0.5" className={common.input} value={form.no_show_fee_pct} onChange={(e) => setForm((p) => ({ ...p, no_show_fee_pct: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-refund-hrs">Refund Request Deadline (hours)</label>
                <input id="pol-refund-hrs" type="number" min="0" max="720" className={common.input} value={form.refund_deadline_hours} onChange={(e) => setForm((p) => ({ ...p, refund_deadline_hours: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-tax">Default Policy Tax (%)</label>
                <input id="pol-tax" type="number" min="0" max="100" step="0.25" className={common.input} value={form.tax_pct} onChange={(e) => setForm((p) => ({ ...p, tax_pct: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-resched-fee">Reschedule Fee Amount</label>
                <input id="pol-resched-fee" type="number" min="0" step="0.5" className={common.input} value={form.reschedule_fee_major} onChange={(e) => setForm((p) => ({ ...p, reschedule_fee_major: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-resched-hrs">Reschedule Cutoff (hours before start)</label>
                <input id="pol-resched-hrs" type="number" min="0" max="720" className={common.input} value={form.reschedule_deadline_hours} onChange={(e) => setForm((p) => ({ ...p, reschedule_deadline_hours: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-resched-max">Max Reschedules Allowed</label>
                <input id="pol-resched-max" type="number" min="0" max="100" className={common.input} value={form.max_reschedules} onChange={(e) => setForm((p) => ({ ...p, max_reschedules: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-notice">Minimum Booking Notice (minutes)</label>
                <input id="pol-notice" type="number" min="0" max="43200" className={common.input} value={form.min_notice_minutes} onChange={(e) => setForm((p) => ({ ...p, min_notice_minutes: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-adv">Max Advance Booking (days)</label>
                <input id="pol-adv" type="number" min="1" max="730" className={common.input} value={form.max_advance_days} onChange={(e) => setForm((p) => ({ ...p, max_advance_days: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-interval">Slot Interval (minutes)</label>
                <input id="pol-interval" type="number" min="5" max="240" step="5" className={common.input} value={form.slot_interval_minutes} onChange={(e) => setForm((p) => ({ ...p, slot_interval_minutes: e.target.value }))} />
              </div>

              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="pol-hold">Checkout Slot Hold (seconds)</label>
                <input id="pol-hold" type="number" min="60" max="3600" step="30" className={common.input} value={form.hold_ttl_seconds} onChange={(e) => setForm((p) => ({ ...p, hold_ttl_seconds: e.target.value }))} />
              </div>

              <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, paddingTop: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.is_default} onChange={(e) => setForm((p) => ({ ...p, is_default: e.target.checked }))} />
                  Set as active default policy
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.auto_confirm} onChange={(e) => setForm((p) => ({ ...p, auto_confirm: e.target.checked }))} />
                  Auto-confirm new bookings
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.allow_pay_at_location} onChange={(e) => setForm((p) => ({ ...p, allow_pay_at_location: e.target.checked }))} />
                  Allow Cash / Pay at Location
                </label>
                {form.advance_payment_mode !== 'none' && (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                      <input type="checkbox" checked={form.allow_cash_for_deposit} onChange={(e) => setForm((p) => ({ ...p, allow_cash_for_deposit: e.target.checked }))} />
                      Allow cash to settle deposit
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                      <input type="checkbox" checked={form.deposit_refundable} onChange={(e) => setForm((p) => ({ ...p, deposit_refundable: e.target.checked }))} />
                      Deposit is refundable
                    </label>
                  </>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.allow_cancellation} onChange={(e) => setForm((p) => ({ ...p, allow_cancellation: e.target.checked }))} />
                  Allow customer cancellations
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.require_cancel_approval} onChange={(e) => setForm((p) => ({ ...p, require_cancel_approval: e.target.checked }))} />
                  Require approval for cancellations
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.restore_package_credit_on_cancel} onChange={(e) => setForm((p) => ({ ...p, restore_package_credit_on_cancel: e.target.checked }))} />
                  Restore package credits on cancel
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.allow_reschedule} onChange={(e) => setForm((p) => ({ ...p, allow_reschedule: e.target.checked }))} />
                  Allow self-service rescheduling
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={form.allow_simultaneous_multi_service} onChange={(e) => setForm((p) => ({ ...p, allow_simultaneous_multi_service: e.target.checked }))} />
                  Allow simultaneous multi-service
                </label>
              </div>
            </div>

            <div style={{ marginTop: 14, padding: 12, border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)', fontSize: '0.8125rem', color: 'var(--ub-text-muted)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>
                <strong>Sample $120.00 Booking Preview:</strong> Total{' '}
                <strong className={common.tabular}>${sampleTotal.toFixed(2)}</strong>
                {sampleTax > 0 ? ` (incl. $${sampleTax.toFixed(2)} tax)` : ''} ·{' '}
                {sampleDeposit > 0 ? (
                  <>
                    Advance Due Now <strong className={common.tabular}>${sampleDeposit.toFixed(2)}</strong> · Remaining at Location{' '}
                    <strong className={common.tabular}>${sampleRemaining.toFixed(2)}</strong>
                  </>
                ) : (
                  <span>No advance payment required (pay full amount at location).</span>
                )}
              </div>
              <div>
                {form.allow_cancellation ? (
                  <>
                    <strong>Refund Summary:</strong> Free cancellation up to{' '}
                    <span className={common.tabular}>{form.cancellation_deadline_hours || 0}h</span> before start. Later cancellations incur{' '}
                    <strong className={common.tabular}>{lateFeePreview}% fee (${sampleLateCancelFee.toFixed(2)})</strong> (up to{' '}
                    <strong className={common.tabular}>{refundOnLate}% eligible refund</strong>).
                  </>
                ) : (
                  <><strong>Refund Summary:</strong> Self-service cancellations are disabled under this policy.</>
                )}
              </div>
              <div>
                <strong>No-Show &amp; Reschedule:</strong> No-show fee{' '}
                <strong className={common.tabular}>{noShowFeePreview}% (${sampleNoShowFee.toFixed(2)})</strong> ·{' '}
                {form.allow_reschedule ? (
                  <>
                    Reschedule fee <strong className={common.tabular}>${sampleRescheduleFee.toFixed(2)}</strong> up to{' '}
                    <span className={common.tabular}>{form.reschedule_deadline_hours || 0}h</span> before start (max{' '}
                    <span className={common.tabular}>{form.max_reschedules ?? 0}</span>).
                  </>
                ) : (
                  <span>Self-service rescheduling disabled.</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="submit" className={common.btnPrimary} disabled={busy}>
                {busy ? 'Saving...' : form.id ? 'Save Policy Changes' : 'Create Policy'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmSavePayload)}
        title={`Apply policy changes to "${confirmSavePayload?.name || ''}"?`}
        message="Updated rules apply to all future bookings created under this policy scope. Existing confirmed bookings keep their stored snapshot."
        confirmLabel="Apply Policy Changes"
        tone="warning"
        loading={busy}
        onConfirm={() => commitSavePolicy(confirmSavePayload)}
        onCancel={() => setConfirmSavePayload(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmDefaultTarget)}
        title={`Set "${confirmDefaultTarget?.name || ''}" as default policy?`}
        message="All locations and services without a specific override will use this policy for future bookings."
        confirmLabel="Set as Default"
        tone="warning"
        loading={busy}
        onConfirm={handleConfirmSetDefault}
        onCancel={() => setConfirmDefaultTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete policy "${deleteTarget?.name || ''}"?`}
        message="Bookings previously created under this policy keep their stored policy snapshot. Future bookings will fall back to the next matching or default policy."
        confirmLabel="Delete Policy"
        tone="danger"
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      <Drawer
        open={Boolean(detailPolicy)}
        onClose={() => setDetailPolicy(null)}
        title={detailPolicy?.name || 'Policy'}
        subtitle={detailPolicy?.is_default ? 'Active Default Policy' : 'Scoped Booking Policy'}
        size="md"
        footer={
          detailPolicy && (
            <>
              <button
                type="button"
                className={common.btnSecondary}
                onClick={() => {
                  const target = detailPolicy;
                  setDetailPolicy(null);
                  openDuplicate(target);
                }}
              >
                <Copy size={14} /> Duplicate
              </button>
              <button
                type="button"
                className={common.btnPrimary}
                onClick={() => {
                  const target = detailPolicy;
                  setDetailPolicy(null);
                  openEdit(target);
                }}
              >
                Edit Policy
              </button>
            </>
          )
        }
      >
        {detailPolicy && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Location Scope:</strong> {detailPolicy.branch_id ? (branchMap.get(Number(detailPolicy.branch_id)) || `Branch #${detailPolicy.branch_id}`) : 'All Locations'}</div>
            <div><strong>Service Scope:</strong> {detailPolicy.service_id ? (serviceMap.get(Number(detailPolicy.service_id)) || `Service #${detailPolicy.service_id}`) : 'All Services'}</div>
            <div><strong>Confirmation:</strong> {detailPolicy.auto_confirm ? 'Auto-confirm' : 'Manual approval'}</div>
            <div><strong>Advance Payment:</strong> {formatAdvanceSummary(detailPolicy)}</div>
            <div><strong>Default Tax:</strong> {bpsToPct(detailPolicy.tax_bps)}%</div>
            <div><strong>Cancellation Window:</strong> {detailPolicy.allow_cancellation === false ? 'Disabled' : `${detailPolicy.cancellation_deadline_hours} hr`}</div>
            <div><strong>Late Cancel Fee:</strong> {bpsToPct(detailPolicy.late_cancellation_fee_bps ?? detailPolicy.late_cancel_fee_bps ?? 0)}%</div>
            <div><strong>No-Show Fee:</strong> {bpsToPct(detailPolicy.no_show_fee_bps ?? 0)}%</div>
            <div><strong>Rescheduling:</strong> {detailPolicy.allow_reschedule === false ? 'Disabled' : `${detailPolicy.reschedule_deadline_hours} hr (max ${detailPolicy.max_reschedules ?? 3})`}</div>
            <div><strong>Notice / Max Advance:</strong> {detailPolicy.min_notice_minutes}m min / {detailPolicy.max_advance_days}d max</div>
            <div><strong>Slot Interval / Hold:</strong> {detailPolicy.slot_interval_minutes}m / {detailPolicy.hold_ttl_seconds}s</div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
