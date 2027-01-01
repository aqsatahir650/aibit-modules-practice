'use client';

import React from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  Clock,
  CreditCard,
  ShieldAlert,
  UserX,
  Wrench,
  X,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney } from '../../booking/utils/formatters.js';

/**
 * Centralized Action Center highlighting tasks that require immediate administrative attention.
 * Only renders enabled buckets; triggers quick actions through parent confirmation dialogs.
 */
export function DashboardActionCenter({
  actionCenter = null,
  onOpenDrilldown,
  onQuickApprove = null,
  onQuickReject = null,
  onQuickCollectPayment = null,
  onQuickNotifyWaitlist = null,
  onNavigateTab = null,
}) {
  if (!actionCenter) return null;

  const buckets = [];

  if (actionCenter.pendingApprovals?.enabled && actionCenter.pendingApprovals.count > 0) {
    buckets.push({
      id: 'pendingApprovals',
      title: 'Pending Approvals',
      count: actionCenter.pendingApprovals.count,
      icon: Clock,
      tone: adminStyles.kpiBadgeWarn,
      drilldown: 'pending_approvals',
      items: actionCenter.pendingApprovals.items,
      renderItem: (b) => (
        <div key={b.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {b.reference_code} · {b.customer_first_name} {b.customer_last_name}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
              {b.start_at ? formatDateTime(b.start_at, b.timezone) : 'Scheduled'}
            </div>
          </div>
          <div style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
            {onQuickApprove && (
              <button
                type="button"
                className={common.btnPrimary}
                style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }}
                title="Approve booking"
                onClick={() => onQuickApprove(b)}
              >
                <Check size={13} aria-hidden="true" />
              </button>
            )}
            {onQuickReject && (
              <button
                type="button"
                className={common.btnSecondary}
                style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }}
                title="Reject booking"
                onClick={() => onQuickReject(b)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ),
    });
  }

  if (actionCenter.unpaidBookings?.count > 0) {
    buckets.push({
      id: 'unpaidBookings',
      title: 'Unpaid Bookings',
      count: actionCenter.unpaidBookings.count,
      icon: CreditCard,
      tone: adminStyles.kpiBadgeWarn,
      drilldown: 'dues',
      items: actionCenter.unpaidBookings.items,
      renderItem: (b) => {
        const due = Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0));
        return (
          <div key={b.id} className={adminStyles.actionBucketItem}>
            <div style={{ minWidth: 0, flex: '1 1 auto' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {b.reference_code} · {formatMoney(due, b.currency)}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                {b.customer_first_name} {b.customer_last_name}
              </div>
            </div>
            {onQuickCollectPayment && (
              <button
                type="button"
                className={common.btnSecondary}
                style={{ minHeight: 28, padding: '0 9px', fontSize: '0.72rem' }}
                onClick={() => onQuickCollectPayment({ ...b, due_minor: due })}
              >
                Collect
              </button>
            )}
          </div>
        );
      },
    });
  }

  if (actionCenter.unassignedAppointments?.enabled && actionCenter.unassignedAppointments.count > 0) {
    buckets.push({
      id: 'unassignedAppointments',
      title: 'Unassigned Appointments',
      count: actionCenter.unassignedAppointments.count,
      icon: UserX,
      tone: adminStyles.kpiBadgeWarn,
      drilldown: 'unassigned',
      items: actionCenter.unassignedAppointments.items,
      renderItem: (b) => (
        <div key={b.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {b.reference_code} · {b.customer_first_name}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
              {(b.items || []).map((i) => i.service_name_snapshot).join(', ') || 'Needs assignment'}
            </div>
          </div>
          <button
            type="button"
            className={common.btnSecondary}
            style={{ minHeight: 28, padding: '0 9px', fontSize: '0.72rem' }}
            onClick={() => onOpenDrilldown('unassigned')}
          >
            Assign
          </button>
        </div>
      ),
    });
  }

  if (actionCenter.waitlistRequests?.enabled && actionCenter.waitlistRequests.count > 0) {
    buckets.push({
      id: 'waitlistRequests',
      title: 'Waiting List Requests',
      count: actionCenter.waitlistRequests.count,
      icon: Bell,
      tone: adminStyles.kpiBadgeMuted,
      drilldown: 'waitlist',
      items: actionCenter.waitlistRequests.items,
      renderItem: (w) => (
        <div key={w.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {w.customer_name || w.customer_email || `Entry #${w.id}`}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
              Desired: {w.desired_date || 'Next opening'}
            </div>
          </div>
          {onQuickNotifyWaitlist && (
            <button
              type="button"
              className={common.btnSecondary}
              style={{ minHeight: 28, padding: '0 9px', fontSize: '0.72rem' }}
              onClick={() => onQuickNotifyWaitlist(w)}
            >
              Notify
            </button>
          )}
        </div>
      ),
    });
  }

  if (actionCenter.expiringHolds?.count > 0) {
    buckets.push({
      id: 'expiringHolds',
      title: 'Active Slot Holds',
      count: actionCenter.expiringHolds.count,
      icon: ShieldAlert,
      tone: adminStyles.kpiBadgeMuted,
      drilldown: 'holds',
      items: actionCenter.expiringHolds.items,
      renderItem: (h) => (
        <div key={h.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Hold #{h.id}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
              Expires {h.expires_at ? formatDateTime(h.expires_at) : 'soon'}
            </div>
          </div>
          <button
            type="button"
            className={common.btnGhost}
            style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }}
            onClick={() => onOpenDrilldown('holds')}
          >
            Inspect
          </button>
        </div>
      ),
    });
  }

  if (actionCenter.maintenanceAlerts?.count > 0) {
    buckets.push({
      id: 'maintenanceAlerts',
      title: 'Maintenance Blocks',
      count: actionCenter.maintenanceAlerts.count,
      icon: Wrench,
      tone: adminStyles.kpiBadgeMuted,
      drilldown: 'blocks',
      items: actionCenter.maintenanceAlerts.items,
      renderItem: (bl) => (
        <div key={bl.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {bl.reason || 'Blocked Window'}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
              {bl.start_at ? formatDateTime(bl.start_at) : 'Scheduled'}
            </div>
          </div>
          <button
            type="button"
            className={common.btnGhost}
            style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }}
            onClick={() => onOpenDrilldown('blocks')}
          >
            View
          </button>
        </div>
      ),
    });
  }

  if (actionCenter.recentRefunds?.count > 0) {
    buckets.push({
      id: 'recentRefunds',
      title: 'Recent Refunds',
      count: actionCenter.recentRefunds.count,
      icon: AlertCircle,
      tone: adminStyles.kpiBadgeMuted,
      drilldown: 'refunds',
      items: actionCenter.recentRefunds.items,
      renderItem: (r) => (
        <div key={r.id} className={adminStyles.actionBucketItem}>
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
              {formatMoney(r.amount_minor, r.currency || 'USD')}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.reason || `Booking #${r.booking_id}`}
            </div>
          </div>
          <button
            type="button"
            className={common.btnGhost}
            style={{ minHeight: 28, padding: '0 8px', fontSize: '0.72rem' }}
            onClick={() => onOpenDrilldown('refunds')}
          >
            View
          </button>
        </div>
      ),
    });
  }

  return (
    <section className={adminStyles.panelCard} aria-label="Action center">
      <div className={adminStyles.panelHeaderRow} style={{ marginBottom: buckets.length > 0 ? 14 : 0 }}>
        <div>
          <h2 className={adminStyles.panelTitle}>Action center</h2>
          <p className={adminStyles.panelSubtitle}>
            {buckets.length > 0
              ? 'Tasks requiring administrative attention across your current filter scope.'
              : 'All caught up — no pending approvals, unpaid balances, or alerts in this scope.'}
          </p>
        </div>
        {onNavigateTab && (
          <button type="button" className={adminStyles.panelLinkBtn} onClick={() => onNavigateTab('bookings')}>
            Open bookings desk
          </button>
        )}
      </div>

      {buckets.length > 0 && (
        <div className={adminStyles.actionCenterGrid}>
          {buckets.map((bucket) => {
            const Icon = bucket.icon;
            return (
              <div key={bucket.id} className={adminStyles.actionBucket}>
                <div className={adminStyles.actionBucketHeader}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <Icon size={15} style={{ color: 'var(--ub-accent)', flexShrink: 0 }} aria-hidden="true" />
                    <h3 className={adminStyles.actionBucketTitle}>{bucket.title}</h3>
                  </div>
                  <span className={`${adminStyles.kpiBadge} ${bucket.tone}`}>{bucket.count}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {bucket.items.slice(0, 3).map((item) => bucket.renderItem(item))}
                </div>
                {bucket.count > 0 && (
                  <button
                    type="button"
                    className={adminStyles.panelLinkBtn}
                    style={{ alignSelf: 'flex-start', fontSize: '0.75rem' }}
                    onClick={() => onOpenDrilldown(bucket.drilldown)}
                  >
                    Inspect all {bucket.count}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
