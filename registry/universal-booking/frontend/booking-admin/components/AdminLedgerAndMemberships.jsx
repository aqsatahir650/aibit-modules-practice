'use client';

import React, { useState } from 'react';
import { Eye, Plus, X } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney } from '../../booking/utils/formatters.js';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';

export function AdminLedgerView({ entries = [], currency = 'USD', branches = [], showBranchColumn = false }) {
  const [typeFilter, setTypeFilter] = useState('');
  const [detailEntry, setDetailEntry] = useState(null);
  const filtered = typeFilter ? entries.filter((e) => e.entry_type === typeFilter) : entries;
  const totalDebit = filtered.filter((e) => e.direction === 'debit').reduce((s, e) => s + Number(e.amount_minor || 0), 0);
  const totalCredit = filtered.filter((e) => e.direction === 'credit').reduce((s, e) => s + Number(e.amount_minor || 0), 0);

  return (
    <div>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Financial Ledger</h2>
          <p className={common.subtitle}>
            Append-only audit trail of charges, deposits, balance payments, adjustments, refunds, and waivers.
          </p>
        </div>
        <select
          className={common.select}
          style={{ width: 200 }}
          aria-label="Filter ledger entry type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="">All Entry Types</option>
          <option value="charge">Charge</option>
          <option value="additional_charge">Additional Charge</option>
          <option value="deposit">Deposit</option>
          <option value="balance_payment">Balance Payment</option>
          <option value="refund">Refund</option>
          <option value="waiver">Waiver</option>
          <option value="credit">Credit</option>
        </select>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
          marginBottom: 16,
          padding: 14,
          border: '1px solid var(--ub-border)',
          borderRadius: 'var(--ub-radius-md)',
          background: 'var(--ub-surface)',
        }}
      >
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Entries Shown</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{filtered.length}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Total Charges (Debits)</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{formatMoney(totalDebit, currency)}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Payments / Credits / Waivers</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{formatMoney(totalCredit, currency)}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Net Open Exposure</div>
          <div className={common.mono} style={{ fontSize: '1.25rem', fontWeight: 700 }}>{formatMoney(Math.max(0, totalDebit - totalCredit), currency)}</div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No ledger entries yet"
          description="Every new booking, payment, modification delta, refund, or waiver writes an immutable ledger row here."
        />
      ) : (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Type</th>
                <th>Booking / Ref</th>
                <th>Customer</th>
                {showBranchColumn && <th>Branch</th>}
                <th>Reason</th>
                <th>Actor</th>
                <th className={common.numCol}>Amount</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(e.created_at)}</td>
                  <td style={{ textTransform: 'capitalize' }}>{String(e.entry_type || '').replace(/_/g, ' ')}</td>
                  <td className={common.mono}>{e.reference || (e.booking_id ? `#${e.booking_id}` : '—')}</td>
                  <td>{e.customer_email || '—'}</td>
                  {showBranchColumn && (
                    <td>
                      <BranchBadge branchId={e.branch_id} branches={branches} />
                    </td>
                  )}
                  <td>{e.reason || '—'}</td>
                  <td>{e.actor_role || e.actor_user_id || 'system'}</td>
                  <td
                    className={`${common.numCol} ${common.mono}`}
                    style={{ fontWeight: 600, color: e.direction === 'credit' ? 'var(--ub-success)' : 'var(--ub-text)' }}
                  >
                    {e.direction === 'credit' ? '-' : '+'}
                    {formatMoney(e.amount_minor, e.currency || currency)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                      onClick={() => setDetailEntry(e)}
                    >
                      <Eye size={13} /> Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={Boolean(detailEntry)}
        onClose={() => setDetailEntry(null)}
        title={`Ledger Entry #${detailEntry?.id || ''}`}
        subtitle="Immutable Append-Only Financial Record"
        size="md"
      >
        {detailEntry && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Type:</strong> <span style={{ textTransform: 'capitalize' }}>{String(detailEntry.entry_type || '').replace(/_/g, ' ')}</span></div>
            <div><strong>Direction:</strong> {detailEntry.direction}</div>
            <div><strong>Amount:</strong> <span className={common.mono}>{detailEntry.direction === 'credit' ? '-' : '+'}{formatMoney(detailEntry.amount_minor, detailEntry.currency || currency)}</span></div>
            <div><strong>Reference / Booking:</strong> <span className={common.mono}>{detailEntry.reference || (detailEntry.booking_id ? `#${detailEntry.booking_id}` : '—')}</span></div>
            <div><strong>Customer:</strong> {detailEntry.customer_email || '—'}</div>
            {detailEntry.branch_id ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong>Branch:</strong> <BranchBadge branchId={detailEntry.branch_id} branches={branches} />
              </div>
            ) : null}
            <div><strong>Actor:</strong> {detailEntry.actor_role || detailEntry.actor_user_id || 'system'}</div>
            <div><strong>Timestamp:</strong> {formatDateTime(detailEntry.created_at)}</div>
            <div><strong>Reason:</strong> {detailEntry.reason || '—'}</div>
            <div className={common.card} style={{ padding: 10, fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
              Financial ledger records are append-only and cannot be edited or deleted. Record a refund, waiver, or adjustment entry instead.
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}

export function AdminMembershipsView({
  plans = [],
  customerMemberships = [],
  currency = 'USD',
  onSavePlan,
  onAssignCustomer,
}) {
  const [planOpen, setPlanOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [planForm, setPlanForm] = useState({ id: null, name: '', code: '', priceMajor: '49', durationDays: '30', discountBps: '1000', benefits: '', is_active: true });
  const [assignForm, setAssignForm] = useState({ membershipId: '', customerEmail: '' });
  const [detailPlan, setDetailPlan] = useState(null);
  const [detailEnrollment, setDetailEnrollment] = useState(null);

  const openEditPlan = (p) => {
    const benefitsArr = Array.isArray(p.benefits_json)
      ? p.benefits_json
      : typeof p.benefits_json === 'string'
      ? (() => { try { return JSON.parse(p.benefits_json); } catch { return []; } })()
      : [];
    setPlanForm({
      id: p.id,
      name: p.name || '',
      code: p.code || '',
      priceMajor: (Number(p.price_minor || 0) / 100).toFixed(2),
      durationDays: String(p.duration_days ?? 30),
      discountBps: String(p.discount_bps ?? 0),
      benefits: Array.isArray(benefitsArr) ? benefitsArr.join(', ') : '',
      is_active: p.is_active !== 0 && p.is_active !== false,
    });
    setPlanOpen(true);
  };

  return (
    <div>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Memberships & Recurring Plans</h2>
          <p className={common.subtitle}>
            Configure universal subscription tiers, member discount rates, and customer enrollments across any industry preset.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={common.btnSecondary}
            disabled={!plans.length}
            onClick={() => {
              setAssignForm({ membershipId: String(plans[0]?.id || ''), customerEmail: '' });
              setAssignOpen(true);
            }}
          >
            Enroll Customer
          </button>
          <button type="button" className={common.btnPrimary} onClick={() => setPlanOpen(true)}>
            <Plus size={15} />
            New Plan
          </button>
        </div>
      </div>

      {plans.length === 0 ? (
        <EmptyState
          title="No membership plans configured"
          description="Create a monthly or annual plan with optional member discounts and service benefits."
          actionLabel="New Plan"
          onAction={() => setPlanOpen(true)}
        />
      ) : (
        <div className={common.tableWrap} style={{ marginBottom: 20 }}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Plan Name</th>
                <th>Code</th>
                <th>Cycle</th>
                <th className={common.numCol}>Discount</th>
                <th className={common.numCol}>Price</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td className={common.mono}>{p.code}</td>
                  <td>{p.duration_days} days</td>
                  <td className={`${common.numCol} ${common.mono}`}>{(Number(p.discount_bps || 0) / 100).toFixed(1)}%</td>
                  <td className={`${common.numCol} ${common.mono}`}>{formatMoney(p.price_minor, p.currency || currency)}</td>
                  <td>{p.is_active ? 'Active' : 'Inactive'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                        onClick={() => setDetailPlan(p)}
                      >
                        <Eye size={13} /> Details
                      </button>
                      <ActionMenu
                        ariaLabel={`Actions for ${p.name}`}
                        items={[
                          { label: 'Edit Plan', onClick: () => openEditPlan(p) },
                          {
                            label: p.is_active ? 'Deactivate' : 'Activate',
                            onClick: () => onSavePlan({ ...p, id: p.id, is_active: p.is_active ? 0 : 1 }),
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {customerMemberships.length > 0 && (
        <div>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', fontWeight: 700 }}>Enrolled Members</h3>
          <div className={common.tableWrap}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Plan</th>
                  <th>Started</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {customerMemberships.map((cm) => (
                  <tr key={cm.id}>
                    <td>{cm.customer_email}</td>
                    <td>{plans.find((p) => Number(p.id) === Number(cm.membership_id))?.name || `Plan #${cm.membership_id}`}</td>
                    <td>{formatDateTime(cm.starts_at)}</td>
                    <td>{cm.expires_at ? formatDateTime(cm.expires_at) : '—'}</td>
                    <td style={{ textTransform: 'capitalize' }}>{cm.status}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                        onClick={() => setDetailEnrollment(cm)}
                      >
                        <Eye size={13} /> Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Drawer
        open={Boolean(detailPlan)}
        onClose={() => setDetailPlan(null)}
        title={detailPlan?.name || 'Membership Plan'}
        subtitle={detailPlan?.code || ''}
        size="md"
        footer={
          detailPlan && (
            <button
              type="button"
              className={common.btnPrimary}
              onClick={() => {
                const target = detailPlan;
                setDetailPlan(null);
                openEditPlan(target);
              }}
            >
              Edit Plan
            </button>
          )
        }
      >
        {detailPlan && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Price:</strong> <span className={common.mono}>{formatMoney(detailPlan.price_minor, detailPlan.currency || currency)}</span></div>
            <div><strong>Cycle:</strong> {detailPlan.duration_days} days</div>
            <div><strong>Discount:</strong> {(Number(detailPlan.discount_bps || 0) / 100).toFixed(1)}%</div>
            <div><strong>Status:</strong> {detailPlan.is_active ? 'Active' : 'Inactive'}</div>
            <div><strong>Enrolled Members:</strong> {customerMemberships.filter((c) => Number(c.membership_id) === Number(detailPlan.id)).length}</div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={Boolean(detailEnrollment)}
        onClose={() => setDetailEnrollment(null)}
        title={detailEnrollment?.customer_email || 'Member Enrollment'}
        subtitle="Membership Enrollment Details"
        size="md"
      >
        {detailEnrollment && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div><strong>Plan:</strong> {plans.find((p) => Number(p.id) === Number(detailEnrollment.membership_id))?.name || `Plan #${detailEnrollment.membership_id}`}</div>
            <div><strong>Status:</strong> <span style={{ textTransform: 'capitalize' }}>{detailEnrollment.status}</span></div>
            <div><strong>Started:</strong> {formatDateTime(detailEnrollment.starts_at)}</div>
            <div><strong>Expires:</strong> {detailEnrollment.expires_at ? formatDateTime(detailEnrollment.expires_at) : 'No expiry'}</div>
          </div>
        )}
      </Drawer>

      {planOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={planForm.id ? 'Edit Membership Plan' : 'Create Membership Plan'}>
          <form
            className={common.modalPanel}
            style={{ maxWidth: 480 }}
            onSubmit={async (e) => {
              e.preventDefault();
              await onSavePlan({
                id: planForm.id || undefined,
                name: planForm.name.trim(),
                code: planForm.code.trim() || undefined,
                price_minor: Math.round(Number(planForm.priceMajor || 0) * 100),
                currency,
                duration_days: Number(planForm.durationDays || 30),
                discount_bps: Number(planForm.discountBps || 0),
                benefits_json: planForm.benefits.split(',').map((s) => s.trim()).filter(Boolean),
                is_active: planForm.is_active ? 1 : 0,
              });
              setPlanOpen(false);
              setPlanForm({ id: null, name: '', code: '', priceMajor: '49', durationDays: '30', discountBps: '1000', benefits: '', is_active: true });
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className={common.title} style={{ fontSize: '1.15rem' }}>{planForm.id ? 'Edit Membership Plan' : 'New Membership Plan'}</h3>
              <button type="button" className={common.btnGhost} onClick={() => setPlanOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mp-name">Plan Name <span className={common.requiredMark}>*</span></label>
                <input id="mp-name" className={common.input} value={planForm.name} onChange={(e) => setPlanForm((p) => ({ ...p, name: e.target.value }))} required />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mp-code">Code</label>
                <input id="mp-code" className={common.input} placeholder="Auto-generated" value={planForm.code} onChange={(e) => setPlanForm((p) => ({ ...p, code: e.target.value }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mp-price">Price ({currency})</label>
                <input id="mp-price" type="number" step="0.01" min="0" className={common.input} value={planForm.priceMajor} onChange={(e) => setPlanForm((p) => ({ ...p, priceMajor: e.target.value }))} required />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mp-days">Duration (Days)</label>
                <input id="mp-days" type="number" min="1" className={common.input} value={planForm.durationDays} onChange={(e) => setPlanForm((p) => ({ ...p, durationDays: e.target.value }))} required />
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="mp-disc">Member Discount (bps, 1000 = 10%)</label>
                <input id="mp-disc" type="number" min="0" max="10000" className={common.input} value={planForm.discountBps} onChange={(e) => setPlanForm((p) => ({ ...p, discountBps: e.target.value }))} />
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="mp-ben">Benefits (comma-separated)</label>
                <input id="mp-ben" className={common.input} placeholder="Priority booking, 10% off add-ons" value={planForm.benefits} onChange={(e) => setPlanForm((p) => ({ ...p, benefits: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setPlanOpen(false)}>Cancel</button>
              <button type="submit" className={common.btnPrimary}>Save Plan</button>
            </div>
          </form>
        </div>
      )}

      {assignOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Enroll Customer">
          <form
            className={common.modalPanel}
            style={{ maxWidth: 420 }}
            onSubmit={async (e) => {
              e.preventDefault();
              await onAssignCustomer({
                membership_id: Number(assignForm.membershipId),
                customer_email: assignForm.customerEmail.trim(),
              });
              setAssignOpen(false);
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className={common.title} style={{ fontSize: '1.15rem' }}>Enroll Customer</h3>
              <button type="button" className={common.btnGhost} onClick={() => setAssignOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="enr-plan">Plan</label>
                <select id="enr-plan" className={common.select} value={assignForm.membershipId} onChange={(e) => setAssignForm((p) => ({ ...p, membershipId: e.target.value }))}>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="enr-email">Customer Email <span className={common.requiredMark}>*</span></label>
                <input id="enr-email" type="email" className={common.input} value={assignForm.customerEmail} onChange={(e) => setAssignForm((p) => ({ ...p, customerEmail: e.target.value }))} required />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setAssignOpen(false)}>Cancel</button>
              <button type="submit" className={common.btnPrimary}>Enroll</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
