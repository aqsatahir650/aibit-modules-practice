'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Eye, Search } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import {
  bookingSourceDisplay,
  formatDateTime,
  formatMoney,
  initialsOf,
  paymentStatusDisplay,
  statusDisplay,
} from '../../booking/utils/formatters.js';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';

const PAGE_SIZE = 20;

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'dues', label: 'Outstanding Dues' },
  { id: 'registered', label: 'Registered / Online' },
  { id: 'walkin', label: 'Walk-ins' },
];

export function AdminCustomers({
  customers = [],
  bookings = [],
  memberships = [],
  terminology = {},
  branches = [],
  showBranchColumn = false,
  onRefresh,
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sortBy, setSortBy] = useState('recent'); // recent | spend | balance | name
  const [page, setPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const customerSingular = terminology.customerSingular || 'Customer';
  const customerPlural = terminology.customerPlural || 'Customers';

  const matchesCustomer = (booking, c) => {
    const emailMatch = c.email && booking.customer_email && String(booking.customer_email).toLowerCase() === String(c.email).toLowerCase();
    const phoneMatch = !c.email && c.phone && booking.customer_phone && String(booking.customer_phone) === String(c.phone);
    const nameMatch = !c.email && !c.phone && `${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim().toLowerCase() === String(c.fullName || '').toLowerCase();
    return Boolean(emailMatch || phoneMatch || nameMatch);
  };

  const { filtered, totalPages, paged, totals } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const next = customers
      .filter((c) => {
        const sources = Array.isArray(c.sources) ? c.sources : [];
        const isWalkInOnly = sources.length > 0 && sources.every((s) => s === 'walk_in');
        if (filter === 'active' && c.is_active === 0) return false;
        if (filter === 'dues' && Number(c.outstandingMinor || 0) <= 0) return false;
        if (filter === 'walkin' && !sources.includes('walk_in')) return false;
        if (filter === 'registered' && isWalkInOnly) return false;
        if (q) {
          const hay = `${c.id || ''} ${c.fullName || ''} ${c.email || ''} ${c.phone || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'spend') return Number(b.totalPaidMinor || 0) - Number(a.totalPaidMinor || 0);
        if (sortBy === 'balance') return Number(b.outstandingMinor || 0) - Number(a.outstandingMinor || 0);
        if (sortBy === 'name') return String(a.fullName || '').localeCompare(String(b.fullName || ''));
        return new Date(b.lastBookingAt || 0).getTime() - new Date(a.lastBookingAt || 0).getTime();
      });

    const summary = customers.reduce(
      (acc, c) => {
        if (c.is_active !== 0) acc.active += 1;
        acc.bookings += Number(c.totalBookings || 0);
        acc.paid += Number(c.totalPaidMinor || 0);
        acc.outstanding += Number(c.outstandingMinor || 0);
        if (Number(c.outstandingMinor || 0) > 0) acc.withDues += 1;
        if (c.duplicatePhone) acc.duplicates += 1;
        return acc;
      },
      { active: 0, bookings: 0, paid: 0, outstanding: 0, withDues: 0, duplicates: 0 }
    );

    const pages = Math.max(1, Math.ceil(next.length / PAGE_SIZE));
    const safePage = Math.min(page, pages);
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return {
      filtered: next,
      totalPages: pages,
      paged: next.slice(startIdx, startIdx + PAGE_SIZE),
      totals: summary,
    };
  }, [customers, search, filter, sortBy, page]);

  const detailBookings = useMemo(() => {
    if (!selectedCustomer) return [];
    return (bookings || [])
      .filter((b) => matchesCustomer(b, selectedCustomer))
      .sort((a, b) => new Date(b.start_at || b.created_at || 0).getTime() - new Date(a.start_at || a.created_at || 0).getTime());
  }, [selectedCustomer, bookings]);

  const detailMemberships = useMemo(() => {
    if (!selectedCustomer || !Array.isArray(memberships)) return [];
    return memberships.filter((m) => {
      if (selectedCustomer.email && m.customer_email) {
        return String(m.customer_email).toLowerCase() === String(selectedCustomer.email).toLowerCase();
      }
      return false;
    });
  }, [selectedCustomer, memberships]);

  const nowMs = Date.now();
  const detailUpcoming = detailBookings.filter((b) => new Date(b.start_at || 0).getTime() >= nowMs && !['cancelled', 'rejected', 'completed', 'no_show'].includes(b.status));
  const detailCompleted = detailBookings.filter((b) => b.status === 'completed');
  const detailCancelled = detailBookings.filter((b) => ['cancelled', 'rejected', 'no_show'].includes(b.status));

  return (
    <div>
      <PageHeader
        title={customerPlural}
        description="Unified directory aggregated from booking history with spending, balances, duplicate detection, and visit details."
        actions={
          onRefresh ? (
            <button type="button" className={common.btnSecondary} onClick={onRefresh}>
              Refresh
            </button>
          ) : null
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 18 }}>
        <div className={common.card} style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Total {customerPlural}</div>
          <div className={common.tabular} style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: 2 }}>{customers.length}</div>
          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{totals.active} active</div>
        </div>
        <div className={common.card} style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Collected Spending</div>
          <div className={common.mono} style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: 2 }}>
            {formatMoney(totals.paid, customers[0]?.currency || 'USD')}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{totals.bookings} total bookings</div>
        </div>
        <div className={common.card} style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Outstanding Balance</div>
          <div className={common.mono} style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: 2 }}>
            {formatMoney(totals.outstanding, customers[0]?.currency || 'USD')}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{totals.withDues} with open balance</div>
        </div>
        <div className={common.card} style={{ padding: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Duplicate Phones</div>
          <div className={common.tabular} style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: 2, color: totals.duplicates > 0 ? 'var(--ub-warning)' : undefined }}>
            {totals.duplicates}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <div className={common.segmented} role="tablist" aria-label="Customer filter">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`${common.segmentBtn} ${filter === f.id ? common.segmentBtnActive : ''}`}
              onClick={() => {
                setFilter(f.id);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }}
            />
            <input
              className={common.input}
              style={{ paddingLeft: 32, width: 240 }}
              placeholder="Search name, ID, email, phone..."
              aria-label="Search customers"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className={common.select}
            style={{ width: 170 }}
            aria-label="Sort customers"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="recent">Most Recent</option>
            <option value="spend">Highest Spend</option>
            <option value="balance">Highest Balance</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={`No ${customerPlural.toLowerCase()} found`}
          description={search || filter !== 'all' ? 'Try adjusting your search or filter.' : 'Customer profiles appear automatically as bookings are created.'}
        />
      ) : (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>{customerSingular}</th>
                <th>Contact</th>
                {showBranchColumn && <th>Branches</th>}
                <th className={common.numCol}>Bookings</th>
                <th className={common.numCol}>Cancelled / No-show</th>
                <th className={common.numCol}>Collected</th>
                <th className={common.numCol}>Balance Due</th>
                <th>Last Activity</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((c) => (
                <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedCustomer(c)}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div
                        aria-hidden="true"
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: 'var(--ub-accent-soft)',
                          color: 'var(--ub-accent)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '0.75rem',
                          flexShrink: 0,
                        }}
                      >
                        {initialsOf(c.fullName)}
                      </div>
                      <div>
                        <div style={{ fontWeight: 600 }}>{c.fullName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                          {(c.sources || []).map((s) => bookingSourceDisplay(s)).join(', ') || customerSingular}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.8125rem' }}>{c.email || '—'}</div>
                    <div style={{ fontSize: '0.75rem', color: c.duplicatePhone ? 'var(--ub-warning)' : 'var(--ub-text-subtle)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {c.duplicatePhone && <AlertTriangle size={12} />}
                      {c.phone || 'No phone'}
                      {c.duplicatePhone ? ' (duplicate)' : ''}
                    </div>
                  </td>
                  {showBranchColumn && (
                    <td>
                      {Array.isArray(c.visitedBranchIds) && c.visitedBranchIds.length > 0 ? (
                        <BranchBadge branchIds={c.visitedBranchIds} branches={branches} />
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                  <td className={`${common.numCol} ${common.tabular}`}>
                    <div style={{ fontWeight: 600 }}>{c.totalBookings}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{c.completedCount} done</div>
                  </td>
                  <td className={`${common.numCol} ${common.tabular}`}>
                    {c.cancelledCount} / {c.noShowCount}
                  </td>
                  <td className={`${common.numCol} ${common.mono}`}>{formatMoney(c.totalPaidMinor, c.currency)}</td>
                  <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: c.outstandingMinor > 0 ? 600 : 400, color: c.outstandingMinor > 0 ? 'var(--ub-danger)' : undefined }}>
                    {formatMoney(c.outstandingMinor, c.currency)}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                    {formatDateTime(c.lastBookingAt)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className={common.btnGhost}
                      style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.8rem' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCustomer(c);
                      }}
                    >
                      <Eye size={14} /> Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, fontSize: '0.82rem', color: 'var(--ub-text-muted)' }}>
          <span>
            Showing {(Math.min(page, totalPages) - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={common.btnSecondary} style={{ minHeight: 32, padding: '4px 12px' }} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Previous
            </button>
            <button type="button" className={common.btnSecondary} style={{ minHeight: 32, padding: '4px 12px' }} disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
              Next
            </button>
          </div>
        </div>
      )}

      {/* Right-Side Customer Details Drawer */}
      <Drawer
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        size="lg"
        title={selectedCustomer?.fullName || customerSingular}
        subtitle={selectedCustomer ? `${selectedCustomer.email || 'No email'} · ${selectedCustomer.phone || 'No phone'}` : ''}
      >
        {selectedCustomer && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
              <div className={common.card} style={{ padding: 12 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Collected Spend</div>
                <div className={common.mono} style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 2 }}>
                  {formatMoney(selectedCustomer.totalPaidMinor, selectedCustomer.currency)}
                </div>
              </div>
              <div className={common.card} style={{ padding: 12 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Balance Due</div>
                <div className={common.mono} style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 2, color: selectedCustomer.outstandingMinor > 0 ? 'var(--ub-danger)' : undefined }}>
                  {formatMoney(selectedCustomer.outstandingMinor, selectedCustomer.currency)}
                </div>
              </div>
              <div className={common.card} style={{ padding: 12 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Upcoming / Done</div>
                <div className={common.tabular} style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 2 }}>
                  {detailUpcoming.length} / {detailCompleted.length || selectedCustomer.completedCount || 0}
                </div>
              </div>
              <div className={common.card} style={{ padding: 12 }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Cancelled / No-show</div>
                <div className={common.tabular} style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 2 }}>
                  {detailCancelled.length || (Number(selectedCustomer.cancelledCount || 0) + Number(selectedCustomer.noShowCount || 0))}
                </div>
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 'var(--ub-radius-md)', background: 'var(--ub-surface-subtle)', fontSize: '0.84rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Customer Since</div>
                <div style={{ fontWeight: 600 }}>{selectedCustomer.firstBookingAt ? formatDateTime(selectedCustomer.firstBookingAt) : '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Last Activity</div>
                <div style={{ fontWeight: 600 }}>{selectedCustomer.lastBookingAt ? formatDateTime(selectedCustomer.lastBookingAt) : '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Booking Channels</div>
                <div>{(selectedCustomer.sources || []).map((s) => bookingSourceDisplay(s)).join(', ') || 'Direct'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Customer Key</div>
                <div className={common.mono} style={{ fontSize: '0.75rem', wordBreak: 'break-all' }}>{selectedCustomer.id}</div>
              </div>
            </div>

            {detailMemberships.length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: '0.9rem' }}>Active Packages & Memberships</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {detailMemberships.map((m) => (
                    <div key={m.id} className={common.card} style={{ padding: 10, display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span style={{ fontWeight: 600 }}>{m.plan_name || m.package_name || `Plan #${m.plan_id || m.id}`}</span>
                      <span style={{ color: 'var(--ub-text-muted)' }}>
                        {m.remaining_credits != null ? `${m.remaining_credits} credits left` : m.status || 'active'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 style={{ margin: '0 0 8px', fontSize: '0.9rem' }}>Booking History ({detailBookings.length})</h4>
              {detailBookings.length === 0 ? (
                <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>
                  No individual bookings loaded for the current branch scope.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detailBookings.map((b) => {
                    const st = statusDisplay(b.status);
                    const ps = paymentStatusDisplay(b.payment_status);
                    return (
                      <div key={b.id} className={common.card} style={{ padding: 12, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0 }}>
                          <div className={common.mono} style={{ fontSize: '0.8rem', fontWeight: 700 }}>{b.reference_code}</div>
                          <div style={{ fontSize: '0.84rem', fontWeight: 500, marginTop: 2 }}>
                            {(b.items || []).map((i) => i.service_name_snapshot).join(', ') || 'Service'}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--ub-text-subtle)', marginTop: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                            <span>{formatDateTime(b.start_at, b.timezone)} · {bookingSourceDisplay(b.booking_source)}</span>
                            {showBranchColumn && b.branch_id ? <BranchBadge branchId={b.branch_id} branches={branches} /> : null}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div className={common.mono} style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                            {formatMoney(b.total_minor, b.currency)}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                            {st.label} · {ps.label}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
