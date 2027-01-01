'use client';

import React from 'react';
import { ArrowUpRight, Check, CreditCard, X } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';

function statusToneClass(tone) {
  if (tone === 'confirmed') return common.statusConfirmed;
  if (tone === 'pending') return common.statusPending;
  if (tone === 'cancelled') return common.statusCancelled;
  return common.statusNeutral;
}

/**
 * Reusable right-side Drill-Down Drawer displaying server-paginated records
 * matching any clicked KPI card, chart bar/segment, or Action Center bucket.
 */
export function DashboardDrilldownDrawer({
  open,
  onClose,
  data = null,
  loading = false,
  error = null,
  branches = [],
  onLoadMore = null,
  onRetry = null,
  onViewAll = null,
  onQuickApprove = null,
  onQuickReject = null,
  onQuickCollectPayment = null,
  onQuickNotifyWaitlist = null,
}) {
  const items = data?.items || [];
  const total = data?.total ?? items.length;
  const summary = data?.summary || {};
  const itemKind = data?.itemKind || 'bookings';

  const renderContent = () => {
    if (loading && items.length === 0) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className={common.skeleton} style={{ height: 52 }} />
          <div className={common.skeleton} style={{ height: 180 }} />
        </div>
      );
    }

    if (error) {
      return (
        <div className={common.card} style={{ padding: 20, textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px', color: 'var(--ub-danger)', fontWeight: 600 }}>{error}</p>
          {onRetry && (
            <button type="button" className={common.btnSecondary} onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      );
    }

    return (
      <>
        <div className={adminStyles.drilldownSummary}>
          <div>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ub-text-subtle)', fontWeight: 600 }}>
              Matching records
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--ub-text)' }}>
              {total} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--ub-text-subtle)' }}>showing {items.length}</span>
            </div>
          </div>
          {!summary.hasMixedCurrencies && Number(summary.totalAmountMinor || 0) > 0 && (
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ub-text-subtle)', fontWeight: 600 }}>
                Total value
              </div>
              <div className={common.mono} style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--ub-text)' }}>
                {formatMoney(summary.totalAmountMinor, summary.currency || 'USD')}
              </div>
            </div>
          )}
          {summary.hasMixedCurrencies && (
            <span className={`${adminStyles.kpiBadge} ${adminStyles.kpiBadgeWarn}`}>
              Mixed currencies ({(summary.currencies || []).join(', ')})
            </span>
          )}
        </div>

        {items.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--ub-text-subtle)', fontSize: '0.875rem' }}>
            No matching records found for the current filters.
          </div>
        ) : (
          <div className={common.tableWrap}>
            {itemKind === 'bookings' || itemKind === 'dues' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Reference &amp; Customer</th>
                    <th>Schedule &amp; Branch</th>
                    <th>Status</th>
                    <th className={common.numCol}>{itemKind === 'dues' ? 'Due' : 'Total'}</th>
                    <th className={common.numCol}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((b) => {
                    const st = statusDisplay(b.status);
                    const due = b.due_minor ?? Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0));
                    const isPending = ['pending', 'pending_approval', 'awaiting_payment', 'pending_payment'].includes(b.status);
                    return (
                      <tr key={b.id}>
                        <td>
                          <div className={common.mono} style={{ fontWeight: 600, fontSize: '0.8rem' }}>{b.reference_code}</div>
                          <div style={{ fontSize: '0.8rem' }}>{b.customer_first_name} {b.customer_last_name}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                            {(b.items || []).map((i) => i.service_name_snapshot).join(', ') || '—'}
                          </div>
                        </td>
                        <td style={{ fontSize: '0.78rem' }}>
                          <div>{b.start_at ? formatDateTime(b.start_at, b.timezone) : '—'}</div>
                          <div style={{ marginTop: 4 }}>
                            <BranchBadge branchId={b.branch_id} branches={branches} />
                          </div>
                        </td>
                        <td>
                          <span className={`${common.statusText} ${statusToneClass(st.tone)}`}>{st.label}</span>
                        </td>
                        <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                          {formatMoney(itemKind === 'dues' ? due : b.total_minor, b.currency)}
                        </td>
                        <td className={common.numCol}>
                          <div style={{ display: 'inline-flex', gap: 4 }}>
                            {isPending && onQuickApprove && (
                              <button type="button" className={common.btnPrimary} style={{ minHeight: 28, padding: '0 8px' }} title="Approve" onClick={() => onQuickApprove(b)}>
                                <Check size={13} />
                              </button>
                            )}
                            {isPending && onQuickReject && (
                              <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '0 8px' }} title="Reject" onClick={() => onQuickReject(b)}>
                                <X size={13} />
                              </button>
                            )}
                            {due > 0 && !['cancelled', 'rejected'].includes(b.status) && onQuickCollectPayment && (
                              <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }} title="Collect payment" onClick={() => onQuickCollectPayment({ ...b, due_minor: due })}>
                                <CreditCard size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : itemKind === 'payments' || itemKind === 'refunds' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Customer / Branch</th>
                    <th>{itemKind === 'payments' ? 'Method' : 'Reason'}</th>
                    <th>Date</th>
                    <th className={common.numCol}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.id}>
                      <td className={common.mono} style={{ fontWeight: 600 }}>{row.reference_code}</td>
                      <td>
                        <div>{row.customer_name || '—'}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{row.branch_name || '—'}</div>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{itemKind === 'payments' ? (row.method || 'manual') : (row.reason || 'Refund')}</td>
                      <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                        {formatDateTime(row.paid_at || row.created_at)}
                      </td>
                      <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                        {formatMoney(row.amount_minor, row.currency || 'USD')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : itemKind === 'staff' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Professional</th>
                    <th>Branches</th>
                    <th>Today</th>
                    <th className={common.numCol}>Appointments</th>
                    <th className={common.numCol}>Minutes</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.display_name}</div>
                        {s.title && <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{s.title}</div>}
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>{(s.branchNames || []).join(', ') || 'Unassigned'}</td>
                      <td>
                        <span className={`${common.statusText} ${s.isAvailableToday ? common.statusConfirmed : common.statusPending}`}>
                          {s.isAvailableToday ? 'Available' : 'Scheduled'}
                        </span>
                      </td>
                      <td className={`${common.numCol} ${common.tabular}`}>{s.appointments}</td>
                      <td className={`${common.numCol} ${common.tabular}`}>{s.bookedMinutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : itemKind === 'resources' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Category</th>
                    <th>Branch</th>
                    <th className={common.numCol}>Capacity</th>
                    <th className={common.numCol}>Uses</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>{r.name}</td>
                      <td style={{ fontSize: '0.8rem' }}>{r.category}</td>
                      <td style={{ fontSize: '0.8rem' }}>{r.branch_name || '—'}</td>
                      <td className={`${common.numCol} ${common.tabular}`}>{r.capacity}</td>
                      <td className={`${common.numCol} ${common.tabular}`}>{r.usage_count} ({r.booked_minutes}m)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : itemKind === 'customers' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Contact</th>
                    <th className={common.numCol}>Visits</th>
                    <th className={common.numCol}>Total Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={c.key}>
                      <td style={{ fontWeight: 600 }}>{c.fullName}</td>
                      <td style={{ fontSize: '0.78rem' }}>
                        <div>{c.email || '—'}</div>
                        <div style={{ color: 'var(--ub-text-subtle)' }}>{c.phone || ''}</div>
                      </td>
                      <td className={`${common.numCol} ${common.tabular}`}>{c.visits}</td>
                      <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                        {formatMoney(c.totalSpentMinor, c.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : itemKind === 'waitlist' ? (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Desired Date</th>
                    <th>Branch</th>
                    <th className={common.numCol}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{w.customer_name || w.customer_email || `Entry #${w.id}`}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{w.status || 'waiting'}</div>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{w.desired_date || '—'}</td>
                      <td style={{ fontSize: '0.8rem' }}>{w.branch_name || '—'}</td>
                      <td className={common.numCol}>
                        {onQuickNotifyWaitlist && (
                          <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '0 10px', fontSize: '0.74rem' }} onClick={() => onQuickNotifyWaitlist(w)}>
                            Notify
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Details</th>
                    <th>Branch</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row, idx) => (
                    <tr key={row.id || idx}>
                      <td style={{ fontWeight: 600 }}>{row.title || row.name || row.reason || `#${row.id || idx + 1}`}</td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>
                        {row.start_at ? formatDateTime(row.start_at) : row.expires_at ? `Expires ${formatDateTime(row.expires_at)}` : row.status || row.customer_email || '—'}
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{row.branch_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {data?.hasMore && onLoadMore && (
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center' }}>
            <button type="button" className={common.btnSecondary} onClick={onLoadMore} disabled={loading}>
              {loading ? 'Loading…' : `Load more (${total - items.length} remaining)`}
            </button>
          </div>
        )}
      </>
    );
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      title={data?.title || (loading ? 'Loading details…' : 'Dashboard Details')}
      subtitle="Filtered operational records matching your active dashboard scope."
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 10 }}>
          <button type="button" className={common.btnSecondary} onClick={onClose}>
            Close
          </button>
          {data?.viewAllTarget && onViewAll && (
            <button type="button" className={common.btnPrimary} onClick={() => onViewAll(data.viewAllTarget)}>
              View All in {data.viewAllTarget.tab}
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      }
    >
      {renderContent()}
    </Drawer>
  );
}
