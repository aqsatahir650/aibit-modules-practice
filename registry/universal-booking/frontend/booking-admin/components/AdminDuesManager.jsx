'use client';

import React, { useMemo, useState } from 'react';
import { CreditCard, Search, ShieldAlert } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';

const DUE_TYPE_LABELS = {
  unpaid_balance: 'Unpaid Balance',
  cancellation_fee: 'Cancellation Fee',
  no_show_fee: 'No-Show Fee',
};

export function AdminDuesManager({
  dues = { items: [], totalDueMinor: 0, count: 0 },
  waivers = [],
  duesPolicy = {},
  currency = 'USD',
  branches = [],
  showBranchColumn = false,
  onCollectPayment,
  onWaiveDue,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [view, setView] = useState('outstanding'); // outstanding | waivers

  const [collectTarget, setCollectTarget] = useState(null);
  const [collectForm, setCollectForm] = useState({ amountMajor: '', paymentMethod: 'cash', reference: '', notes: '' });

  const [waiveTarget, setWaiveTarget] = useState(null);
  const [waiveForm, setWaiveForm] = useState({ amountMajor: '', reason: '' });
  const [waiveError, setWaiveError] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleDues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (dues.items || []).filter((d) => {
      if (typeFilter && d.dueType !== typeFilter) return false;
      if (q) {
        const hay = `${d.referenceCode} ${d.customerName} ${d.customerEmail} ${d.customerPhone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dues.items, search, typeFilter]);

  const openCollect = (row) => {
    setCollectTarget(row);
    setCollectForm({
      amountMajor: (Number(row.dueMinor || 0) / 100).toFixed(2),
      paymentMethod: 'cash',
      reference: '',
      notes: 'Collected from Outstanding Dues desk',
    });
  };

  const openWaive = (row) => {
    setWaiveTarget(row);
    setWaiveError('');
    setWaiveForm({
      amountMajor: (Number(row.dueMinor || 0) / 100).toFixed(2),
      reason: '',
    });
  };

  return (
    <div>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Outstanding Dues & Waivers</h2>
          <p className={common.subtitle}>
            Track unpaid balances, late cancellation fees, and no-show charges. Every waiver requires an auditable reason.
          </p>
        </div>
        <div className={common.segmented} role="tablist" aria-label="Dues view">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'outstanding'}
            className={`${common.segmentBtn} ${view === 'outstanding' ? common.segmentBtnActive : ''}`}
            onClick={() => setView('outstanding')}
          >
            Outstanding ({dues.count || 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'waivers'}
            className={`${common.segmentBtn} ${view === 'waivers' ? common.segmentBtnActive : ''}`}
            onClick={() => setView('waivers')}
          >
            Waiver History ({waivers.length})
          </button>
        </div>
      </div>

      {/* Policy Summary Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: 12,
          marginBottom: 18,
          padding: 14,
          border: '1px solid var(--ub-border)',
          borderRadius: 'var(--ub-radius-md)',
          background: 'var(--ub-surface)',
        }}
      >
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Total Outstanding</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>
            {formatMoney(dues.totalDueMinor || 0, currency)}
          </div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Open Accounts</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{dues.count || 0}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Online Restriction Policy</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, marginTop: 2 }}>
            {duesPolicy?.restrictEnabled
              ? `Active · Max ${duesPolicy.maxUnpaidBookings ?? '∞'} bookings`
              : 'Advisory Only (Not Blocking)'}
          </div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Waivers Recorded</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{waivers.length}</div>
        </div>
      </div>

      {view === 'outstanding' ? (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }}
              />
              <input
                className={common.input}
                style={{ width: 260, paddingLeft: 32 }}
                placeholder="Search reference, customer, email..."
                aria-label="Search outstanding dues"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className={common.select}
              style={{ width: 200 }}
              aria-label="Filter by due type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All Due Types</option>
              <option value="unpaid_balance">Unpaid Balance</option>
              <option value="cancellation_fee">Cancellation Fee</option>
              <option value="no_show_fee">No-Show Fee</option>
            </select>
          </div>

          {visibleDues.length === 0 ? (
            <EmptyState
              title="No outstanding dues"
              description="All active balances, cancellation fees, and no-show charges are settled or waived."
            />
          ) : (
            <div className={common.tableWrap}>
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Customer</th>
                    {showBranchColumn && <th>Branch</th>}
                    <th>Type</th>
                    <th>Booking Status</th>
                    <th className={common.numCol}>Paid</th>
                    <th className={common.numCol}>Waived</th>
                    <th className={common.numCol}>Balance Due</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDues.map((row) => (
                    <tr key={row.bookingId}>
                      <td>
                        <div className={common.mono} style={{ fontWeight: 600 }}>{row.referenceCode}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                          {formatDateTime(row.startAt)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{row.customerName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                          {row.customerEmail || row.customerPhone}
                        </div>
                      </td>
                      {showBranchColumn && (
                        <td>
                          <BranchBadge branchId={row.branchId} branches={branches} />
                        </td>
                      )}
                      <td>{DUE_TYPE_LABELS[row.dueType] || row.dueType}</td>
                      <td>{statusDisplay(row.bookingStatus).label}</td>
                      <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.paidMinor, row.currency)}</td>
                      <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.waivedMinor, row.currency)}</td>
                      <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 700 }}>
                        {formatMoney(row.dueMinor, row.currency)}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className={common.btnPrimary}
                            style={{ minHeight: 34, padding: '6px 12px', fontSize: '0.8125rem' }}
                            onClick={() => openCollect(row)}
                          >
                            <CreditCard size={14} />
                            Collect
                          </button>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 34, padding: '6px 12px', fontSize: '0.8125rem' }}
                            onClick={() => openWaive(row)}
                          >
                            Waive
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : waivers.length === 0 ? (
        <EmptyState
          title="No waivers recorded"
          description="Approved fee waivers and mandatory audit reasons will appear here."
        />
      ) : (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Customer</th>
                {showBranchColumn && <th>Branch</th>}
                <th>Fee Type</th>
                <th>Mandatory Reason</th>
                <th>Approved By</th>
                <th className={common.numCol}>Amount Waived</th>
              </tr>
            </thead>
            <tbody>
              {waivers.map((w) => (
                <tr key={w.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(w.created_at)}</td>
                  <td>{w.customer_email || `Booking #${w.booking_id}`}</td>
                  {showBranchColumn && (
                    <td>
                      <BranchBadge branchId={w.branch_id} branches={branches} />
                    </td>
                  )}
                  <td>{DUE_TYPE_LABELS[w.fee_type] || w.fee_type}</td>
                  <td>{w.reason}</td>
                  <td>{w.approved_by || 'admin'}</td>
                  <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                    {formatMoney(w.waived_amount_minor, w.currency || currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Collect Payment Modal (portaled) */}
      <Modal
        open={Boolean(collectTarget)}
        onClose={() => setCollectTarget(null)}
        closeDisabled={busy}
        title={collectTarget ? `Collect Balance · ${collectTarget.referenceCode}` : 'Collect Balance'}
        subtitle={collectTarget ? `Balance due: ${formatMoney(collectTarget.dueMinor, collectTarget.currency)}` : ''}
        size="sm"
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setCollectTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" form="ub-dues-collect-form" className={common.btnPrimary} disabled={busy}>
              {busy ? 'Recording...' : 'Record Payment'}
            </button>
          </>
        }
      >
        {collectTarget && (
          <form
            id="ub-dues-collect-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const amountMinor = Math.round(Number(collectForm.amountMajor || 0) * 100);
                await onCollectPayment(collectTarget.bookingId, {
                  amountMinor,
                  paymentMethod: collectForm.paymentMethod,
                  reference: collectForm.reference.trim() || undefined,
                  notes: collectForm.notes.trim() || undefined,
                });
                setCollectTarget(null);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="due-amt">Amount ({collectTarget.currency})</label>
                <input
                  id="due-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={(Number(collectTarget.dueMinor || 0) / 100).toFixed(2)}
                  className={common.input}
                  value={collectForm.amountMajor}
                  onChange={(e) => setCollectForm((p) => ({ ...p, amountMajor: e.target.value }))}
                  required
                />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="due-method">Method</label>
                <select
                  id="due-method"
                  className={common.select}
                  value={collectForm.paymentMethod}
                  onChange={(e) => setCollectForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card (POS)</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="other">Other Manual</option>
                </select>
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="due-ref">Receipt / Reference</label>
                <input
                  id="due-ref"
                  className={common.input}
                  placeholder="Optional receipt number"
                  value={collectForm.reference}
                  onChange={(e) => setCollectForm((p) => ({ ...p, reference: e.target.value }))}
                />
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Waive Fee Modal (portaled) */}
      <Modal
        open={Boolean(waiveTarget)}
        onClose={() => setWaiveTarget(null)}
        closeDisabled={busy}
        title={waiveTarget ? `Waive Balance · ${waiveTarget.referenceCode}` : 'Waive Balance'}
        subtitle="A mandatory written reason is recorded in the immutable audit trail."
        size="sm"
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setWaiveTarget(null)} disabled={busy}>Cancel</button>
            <button type="submit" form="ub-dues-waive-form" className={common.btnPrimary} disabled={busy}>
              {busy ? 'Saving...' : 'Approve Waiver'}
            </button>
          </>
        }
      >
        {waiveTarget && (
          <form
            id="ub-dues-waive-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!waiveForm.reason.trim()) {
                setWaiveError('A written reason is mandatory for all waivers.');
                return;
              }
              setBusy(true);
              setWaiveError('');
              try {
                const amountMinor = Math.round(Number(waiveForm.amountMajor || 0) * 100);
                await onWaiveDue(waiveTarget.bookingId, {
                  amountMinor,
                  feeType: waiveTarget.dueType,
                  reason: waiveForm.reason.trim(),
                });
                setWaiveTarget(null);
              } catch (err) {
                setWaiveError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {waiveError && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', marginBottom: 12, borderRadius: 'var(--ub-radius-sm)', border: '1px solid var(--ub-danger)', color: 'var(--ub-danger)', fontSize: '0.8125rem' }}>
                <ShieldAlert size={14} />
                {waiveError}
              </div>
            )}
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="wv-amt">Waiver Amount ({waiveTarget.currency})</label>
                <input
                  id="wv-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={(Number(waiveTarget.dueMinor || 0) / 100).toFixed(2)}
                  className={common.input}
                  value={waiveForm.amountMajor}
                  onChange={(e) => setWaiveForm((p) => ({ ...p, amountMajor: e.target.value }))}
                  required
                />
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="wv-reason">
                  Mandatory Reason <span className={common.requiredMark}>*</span>
                </label>
                <textarea
                  id="wv-reason"
                  rows={3}
                  className={common.textarea}
                  placeholder="Document why this balance or fee is being waived..."
                  value={waiveForm.reason}
                  onChange={(e) => setWaiveForm((p) => ({ ...p, reason: e.target.value }))}
                  required
                />
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
