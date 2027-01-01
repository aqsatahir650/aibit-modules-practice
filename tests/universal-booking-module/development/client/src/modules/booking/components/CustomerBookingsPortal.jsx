'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import common from '../styles/common.module.css';
import portal from '../styles/portal.module.css';
import { useBookingContext } from '../context/BookingProvider.jsx';
import { useBookingRouter } from '../adapters/RouterAdapterContext.jsx';
import { formatDateTime, formatMoney, statusDisplay } from '../utils/formatters.js';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { EmptyState } from './ui/MediaFrame.jsx';
import { ActionMenu } from './ui/ActionMenu.jsx';
import { PageHeader } from './ui/PageHeader.jsx';

function computeBookingDueMinor(b) {
  if (!b) return 0;
  const totalMinor = Number(b.total_minor || 0);
  const cancelFeeMinor = Number(b.cancellation_fee_minor || 0);
  const paidMinor = Number(b.paid_minor || 0);
  const waivedMinor = Number(b.waived_fee_minor || 0);
  const basisMinor = ['cancelled', 'rejected', 'no_show'].includes(b.status) ? cancelFeeMinor : totalMinor;
  return Math.max(0, basisMinor - paidMinor - waivedMinor);
}

export function CustomerBookingsPortal() {
  const { api, auth, config, notify, routes } = useBookingContext();
  const { navigate } = useBookingRouter();
  const currentUser = auth.getCurrentUser();
  const features = config?.features || {};
  const capabilities = config?.capabilities || {};
  const terms = config?.settings?.terminology || {};

  const bookingNoun = terms.booking || 'Booking';
  const bookingPlural = terms.bookingPlural || (bookingNoun === 'Booking' ? 'Bookings' : `${bookingNoun}s`);
  const canPackages = Boolean(capabilities.supportsPackages ?? features['package-booking']);
  const canRecurring = Boolean(capabilities.supportsRecurring ?? features['recurring-bookings']);
  const canWaitlist = Boolean(features['waiting-list']);
  const canMemberships = Boolean(capabilities.supportsMemberships);
  const canFavorites = Boolean(features['customer-favorites']);
  const canReviews = Boolean(features['booking-reviews']);
  const currency = config?.settings?.currency || 'USD';
  const businessProfile = config?.settings?.businessProfile && typeof config.settings.businessProfile === 'object'
    ? config.settings.businessProfile
    : {};

  const [tab, setTab] = useState('upcoming'); // upcoming | completed | cancelled | missed | packages | memberships | waitlist | recurring | favorites | notifications
  const [bookings, setBookings] = useState([]);
  const [packages, setPackages] = useState([]);
  const [catalogPackages, setCatalogPackages] = useState([]);
  const [myMemberships, setMyMemberships] = useState([]);
  const [publicMemberships, setPublicMemberships] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [recurringSeries, setRecurringSeries] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [myReviews, setMyReviews] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Details & Invoice modal state
  const [detailBooking, setDetailBooking] = useState(null);
  const [detailInvoice, setDetailInvoice] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);

  // Guest lookup state
  const [guestRef, setGuestRef] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestToken, setGuestToken] = useState('');

  // Reschedule modal state (supports full booking or single visit itemId)
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleItem, setRescheduleItem] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [rescheduleDiagnosis, setRescheduleDiagnosis] = useState(null);
  const [selectedNewSlot, setSelectedNewSlot] = useState(null);

  // Cancel modal state (supports full booking or single visit itemId)
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelPreview, setCancelPreview] = useState(null);
  const [cancelPreviewLoading, setCancelPreviewLoading] = useState(false);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [busy, setBusy] = useState(false);

  const showMembershipsTab = Boolean(canMemberships || myMemberships.length > 0 || publicMemberships.length > 0);

  // Reset active tab if preset switched to one that hides it
  useEffect(() => {
    if (tab === 'packages' && !canPackages) setTab('upcoming');
    if (tab === 'memberships' && !showMembershipsTab) setTab('upcoming');
    if (tab === 'waitlist' && !canWaitlist) setTab('upcoming');
    if (tab === 'recurring' && !canRecurring) setTab('upcoming');
    if (tab === 'favorites' && !canFavorites) setTab('upcoming');
  }, [tab, canPackages, showMembershipsTab, canWaitlist, canRecurring, canFavorites]);

  const loadAuthenticatedData = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const [bkRes, pkgRes, catPkgRes, myMemRes, pubMemRes, wlRes, recRes, favRes, revRes, notifRes] = await Promise.all([
        api.listMyBookings({ search, status: statusFilter }),
        canPackages ? api.listMyPackages().catch(() => []) : Promise.resolve([]),
        canPackages ? api.listPackages().catch(() => []) : Promise.resolve([]),
        canMemberships && api.listMyMemberships ? api.listMyMemberships().catch(() => []) : Promise.resolve([]),
        canMemberships && api.listMemberships ? api.listMemberships().catch(() => []) : Promise.resolve([]),
        canWaitlist ? api.listMyWaitlist().catch(() => []) : Promise.resolve([]),
        canRecurring ? api.listMySeries().catch(() => []) : Promise.resolve([]),
        canFavorites && api.listMyFavorites ? api.listMyFavorites().catch(() => []) : Promise.resolve([]),
        canReviews && api.listMyReviews ? api.listMyReviews().catch(() => []) : Promise.resolve([]),
        api.listMyNotifications().catch(() => []),
      ]);
      setBookings(bkRes?.items || []);
      setPackages(Array.isArray(pkgRes) ? pkgRes : []);
      setCatalogPackages(Array.isArray(catPkgRes) ? catPkgRes : []);
      setMyMemberships(Array.isArray(myMemRes) ? myMemRes : []);
      setPublicMemberships(Array.isArray(pubMemRes) ? pubMemRes : []);
      setWaitlist(Array.isArray(wlRes) ? wlRes : []);
      setRecurringSeries(Array.isArray(recRes) ? recRes : []);
      setFavorites(Array.isArray(favRes) ? favRes : []);
      setMyReviews(Array.isArray(revRes) ? revRes : []);
      setNotifications(Array.isArray(notifRes) ? notifRes : notifRes?.items || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, currentUser, search, statusFilter, canPackages, canMemberships, canWaitlist, canRecurring, canFavorites, canReviews, notify]);

  useEffect(() => {
    loadAuthenticatedData();
  }, [loadAuthenticatedData]);

  // Load invoice when details modal opens
  useEffect(() => {
    if (!detailBooking || !api.getBookingInvoice) {
      setDetailInvoice(null);
      return;
    }
    let cancelled = false;
    setInvoiceLoading(true);
    setDetailInvoice(null);
    api
      .getBookingInvoice(detailBooking.id, guestToken || null)
      .then((inv) => {
        if (!cancelled) setDetailInvoice(inv);
      })
      .catch(() => {
        if (!cancelled) setDetailInvoice(null);
      })
      .finally(() => {
        if (!cancelled) setInvoiceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, detailBooking, guestToken]);

  // Load cancellation policy preview when cancel dialog opens
  useEffect(() => {
    if (!cancelTarget || !api.getCancellationPreview) {
      setCancelPreview(null);
      return;
    }
    let cancelled = false;
    setCancelPreviewLoading(true);
    setCancelPreview(null);
    api
      .getCancellationPreview(cancelTarget.id, guestToken || null)
      .then((prev) => {
        if (!cancelled) setCancelPreview(prev);
      })
      .catch(() => {
        if (!cancelled) setCancelPreview(null);
      })
      .finally(() => {
        if (!cancelled) setCancelPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, cancelTarget, guestToken]);

  // Load reschedule slots and diagnose when empty
  useEffect(() => {
    if (!rescheduleTarget) return;
    const item = rescheduleItem || rescheduleTarget.items?.find((i) => i.status !== 'cancelled') || rescheduleTarget.items?.[0];
    if (!item) return;
    let cancelled = false;
    setRescheduleLoading(true);
    setRescheduleDiagnosis(null);
    api
      .getAvailableSlots({
        branchId: rescheduleTarget.branch_id,
        serviceId: item.service_id,
        date: rescheduleDate,
        staffId: item.staff_id || '',
      })
      .then(async (slots) => {
        if (cancelled) return;
        const list = Array.isArray(slots) ? slots : [];
        setRescheduleSlots(list);
        if (list.length === 0 && api.diagnoseAvailability) {
          try {
            const diag = await api.diagnoseAvailability({
              branchId: rescheduleTarget.branch_id,
              serviceId: item.service_id,
              date: rescheduleDate,
              staffId: item.staff_id || '',
            });
            if (!cancelled) setRescheduleDiagnosis(diag);
          } catch {
            if (!cancelled) setRescheduleDiagnosis(null);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setRescheduleSlots([]);
      })
      .finally(() => {
        if (!cancelled) setRescheduleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, rescheduleTarget, rescheduleItem, rescheduleDate]);

  const handleGuestLookup = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (guestToken.trim()) {
        const bk = await api.verifyGuest({ token: guestToken.trim() });
        setBookings([bk]);
        notify(`Guest ${bookingNoun.toLowerCase()} verified.`, 'success');
      } else {
        const res = await api.verifyGuest({ referenceCode: guestRef.trim(), email: guestEmail.trim() });
        if (res.guestAccessToken) {
          setGuestToken(res.guestAccessToken);
          const bk = await api.verifyGuest({ token: res.guestAccessToken });
          setBookings([bk]);
          notify('Verification token issued for this session.', 'success');
        }
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !selectedNewSlot) return;
    setBusy(true);
    try {
      await api.rescheduleBooking(
        rescheduleTarget.id,
        {
          itemId: rescheduleItem?.id || null,
          newStartAt: selectedNewSlot.startAt,
          reason: rescheduleItem ? `Customer rescheduled ${rescheduleItem.service_name_snapshot}` : 'Customer rescheduled',
        },
        guestToken || null
      );
      notify(rescheduleItem ? `${rescheduleItem.service_name_snapshot} rescheduled.` : `${bookingNoun} rescheduled.`, 'success');
      setRescheduleTarget(null);
      setRescheduleItem(null);
      setSelectedNewSlot(null);
      if (currentUser) loadAuthenticatedData();
      else if (guestToken) {
        const bk = await api.verifyGuest({ token: guestToken });
        setBookings([bk]);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await api.cancelBooking(
        cancelTarget.id,
        {
          itemId: cancelItem?.id || null,
          reason: cancelReason || (cancelItem ? `Customer cancelled ${cancelItem.service_name_snapshot}` : 'Customer cancelled'),
        },
        guestToken || null
      );
      notify(cancelItem ? `${cancelItem.service_name_snapshot} cancelled.` : `${bookingNoun} cancelled.`, 'success');
      setCancelTarget(null);
      setCancelItem(null);
      setCancelReason('');
      setCancelPreview(null);
      if (currentUser) loadAuthenticatedData();
      else if (guestToken) {
        const bk = await api.verifyGuest({ token: guestToken });
        setBookings([bk]);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.is_read);
    if (!unread.length) return;
    setBusy(true);
    try {
      await Promise.all(unread.map((n) => api.markNotificationRead(n.id)));
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: 1 })));
      notify('All notifications marked as read.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const nowMs = Date.now();
  const upcomingBookings = bookings.filter(
    (b) => !['cancelled', 'rejected', 'completed', 'no_show', 'expired'].includes(b.status) && new Date(b.end_at).getTime() >= nowMs
  );
  const completedBookings = bookings.filter(
    (b) => b.status === 'completed' || (!['cancelled', 'rejected', 'no_show', 'expired'].includes(b.status) && new Date(b.end_at).getTime() < nowMs)
  );
  const cancelledBookings = bookings.filter((b) => ['cancelled', 'rejected'].includes(b.status));
  const missedBookings = bookings.filter((b) => ['no_show', 'expired'].includes(b.status));
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const isBookingTab = ['upcoming', 'completed', 'cancelled', 'missed'].includes(tab);
  const displayedBookings =
    tab === 'upcoming'
      ? upcomingBookings
      : tab === 'completed'
      ? completedBookings
      : tab === 'cancelled'
      ? cancelledBookings
      : missedBookings;

  const totalBalanceDueMinor = useMemo(
    () => bookings.reduce((sum, b) => sum + computeBookingDueMinor(b), 0),
    [bookings]
  );
  const remainingCredits = useMemo(
    () => packages.filter((p) => p.status === 'active').reduce((sum, p) => sum + Number(p.remaining_credits || 0), 0),
    [packages]
  );
  const activeMembershipCount = useMemo(
    () => myMemberships.filter((m) => m.status === 'active').length,
    [myMemberships]
  );
  const displayCurrency = bookings[0]?.currency || currency;

  const handleDownloadIcs = async (booking) => {
    try {
      const icsText = await api.downloadBookingIcs(booking.id, guestToken || null);
      const blob = new Blob([typeof icsText === 'string' ? icsText : ''], { type: 'text/calendar;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `booking-${booking.reference_code || booking.id}.ics`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Calendar invite downloaded.', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className={portal.portalShell}>
      <PageHeader
        headingTag="h1"
        title={canPackages ? `My ${bookingPlural} & Packages` : `My ${bookingPlural}`}
        description={`${businessProfile.businessName ? `${businessProfile.businessName}. ` : ''}View upcoming ${bookingPlural.toLowerCase()}, reschedule, review receipts and refund status, and download confirmations.`}
        actions={
          <button type="button" className={common.btnPrimary} onClick={() => navigate(routes.book)}>
            New {bookingNoun}
          </button>
        }
      />

      {currentUser && !loading && (
        <div className={portal.kpiStrip}>
          <div className={portal.kpiCard}>
            <div className={portal.kpiLabel}>Upcoming {bookingPlural}</div>
            <div className={portal.kpiValue}>{upcomingBookings.length}</div>
          </div>
          {bookings.length > 0 && (
            <div className={portal.kpiCard}>
              <div className={portal.kpiLabel}>Balance Due</div>
              <div className={portal.kpiValue} style={{ color: totalBalanceDueMinor > 0 ? 'var(--ub-warning)' : 'var(--ub-text)' }}>
                {formatMoney(totalBalanceDueMinor, displayCurrency)}
              </div>
            </div>
          )}
          {canPackages && (
            <div className={portal.kpiCard}>
              <div className={portal.kpiLabel}>Package Credits</div>
              <div className={portal.kpiValue}>{remainingCredits}</div>
            </div>
          )}
          {showMembershipsTab && (
            <div className={portal.kpiCard}>
              <div className={portal.kpiLabel}>Active Memberships</div>
              <div className={portal.kpiValue}>{activeMembershipCount}</div>
            </div>
          )}
          <div className={portal.kpiCard}>
            <div className={portal.kpiLabel}>Unread Updates</div>
            <div className={portal.kpiValue}>{unreadCount}</div>
          </div>
        </div>
      )}

      {!currentUser && (
        <form onSubmit={handleGuestLookup} className={common.card} style={{ padding: 20, marginBottom: 24 }}>
          <h2 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 6 }}>
            Guest {bookingNoun} Verification
          </h2>
          <p className={common.subtitle} style={{ marginBottom: 14 }}>
            Enter your verification token or confirm your {bookingNoun.toLowerCase()} reference and email address to manage a guest reservation.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <input
              className={common.input}
              placeholder="Reference code (e.g. BK-...)"
              value={guestRef}
              onChange={(e) => setGuestRef(e.target.value)}
            />
            <input
              className={common.input}
              placeholder="Email address"
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
            />
            <input
              className={common.input}
              placeholder="Or paste guest verification token"
              value={guestToken}
              onChange={(e) => setGuestToken(e.target.value)}
            />
            <button type="submit" className={common.btnPrimary} disabled={busy}>
              {busy ? 'Verifying...' : `Verify Guest ${bookingNoun}`}
            </button>
          </div>
        </form>
      )}

      <div className={portal.toolbar}>
        <div className={common.segmented}>
          <button type="button" className={`${common.segmentBtn} ${tab === 'upcoming' ? common.segmentBtnActive : ''}`} onClick={() => setTab('upcoming')}>
            Upcoming ({upcomingBookings.length})
          </button>
          <button type="button" className={`${common.segmentBtn} ${tab === 'completed' ? common.segmentBtnActive : ''}`} onClick={() => setTab('completed')}>
            Completed ({completedBookings.length})
          </button>
          <button type="button" className={`${common.segmentBtn} ${tab === 'cancelled' ? common.segmentBtnActive : ''}`} onClick={() => setTab('cancelled')}>
            Cancelled ({cancelledBookings.length})
          </button>
          <button type="button" className={`${common.segmentBtn} ${tab === 'missed' ? common.segmentBtnActive : ''}`} onClick={() => setTab('missed')}>
            Missed ({missedBookings.length})
          </button>
          {canPackages && currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'packages' ? common.segmentBtnActive : ''}`} onClick={() => setTab('packages')}>
              Packages ({packages.length})
            </button>
          )}
          {showMembershipsTab && currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'memberships' ? common.segmentBtnActive : ''}`} onClick={() => setTab('memberships')}>
              Memberships ({activeMembershipCount})
            </button>
          )}
          {canWaitlist && currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'waitlist' ? common.segmentBtnActive : ''}`} onClick={() => setTab('waitlist')}>
              Waiting List ({waitlist.length})
            </button>
          )}
          {canRecurring && currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'recurring' ? common.segmentBtnActive : ''}`} onClick={() => setTab('recurring')}>
              Recurring ({recurringSeries.length})
            </button>
          )}
          {canFavorites && currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'favorites' ? common.segmentBtnActive : ''}`} onClick={() => setTab('favorites')}>
              Favorites ({favorites.length})
            </button>
          )}
          {currentUser && (
            <button type="button" className={`${common.segmentBtn} ${tab === 'notifications' ? common.segmentBtnActive : ''}`} onClick={() => setTab('notifications')}>
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
          )}
        </div>

        {isBookingTab && currentUser && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              className={common.input}
              style={{ width: 220 }}
              placeholder="Search reference or name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className={common.select}
              style={{ width: 170 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="pending">Pending</option>
              <option value="waiting">Waiting</option>
              <option value="checked_in">Checked In</option>
              <option value="in_progress">In Progress</option>
              <option value="partially_completed">Partially Completed</option>
              <option value="rescheduled">Rescheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}

        {tab === 'notifications' && currentUser && unreadCount > 1 && (
          <button type="button" className={common.btnSecondary} disabled={busy} onClick={handleMarkAllRead}>
            Mark all read ({unreadCount})
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {[1, 2, 3].map((n) => (
            <div key={n} className={common.skeleton} style={{ height: 84 }} />
          ))}
        </div>
      ) : isBookingTab ? (
        displayedBookings.length === 0 ? (
          <EmptyState
            title={`No ${tab === 'missed' ? 'missed or no-show' : tab} ${bookingPlural.toLowerCase()}`}
            description={`When you reserve a ${bookingNoun.toLowerCase()}, it will appear here with schedule and receipt details.`}
            actionLabel={`Book ${bookingNoun}`}
            onAction={() => navigate(routes.book)}
          />
        ) : (
          <div className={portal.bookingList}>
            {displayedBookings.map((b) => {
              const st = statusDisplay(b.status);
              const canModify = !['cancelled', 'rejected', 'completed', 'no_show', 'expired'].includes(b.status);
              const paidMinor = Number(b.paid_minor || 0);
              const refundedMinor = Number(b.refunded_minor || 0);
              const dueMinor = computeBookingDueMinor(b);
              const items = Array.isArray(b.items) ? b.items : [];
              const isMultiItem = items.length > 1;
              return (
                <div key={b.id} className={portal.bookingCard} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
                    <div style={{ minWidth: 0 }}>
                      <div className={common.metaLine} style={{ marginBottom: 4, flexWrap: 'wrap' }}>
                        <span className={common.mono}>{b.reference_code}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`${common.statusText} ${
                            st.tone === 'confirmed'
                              ? common.statusConfirmed
                              : st.tone === 'pending'
                              ? common.statusPending
                              : st.tone === 'cancelled'
                              ? common.statusCancelled
                              : common.statusNeutral
                          }`}
                        >
                          {st.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(b.start_at, b.timezone)}</span>
                        {isMultiItem && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{items.length} visits</span>
                          </>
                        )}
                        {b.queue_number && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={common.mono}>Queue #{b.queue_number}</span>
                          </>
                        )}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: '1rem' }}>
                        {items.map((i) => i.service_name_snapshot).join(' + ') || bookingNoun}
                      </div>
                      <div className={common.metaLine} style={{ marginTop: 4, flexWrap: 'wrap' }}>
                        <span className={common.tabular}>Paid: {formatMoney(paidMinor, b.currency)}</span>
                        {refundedMinor > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={common.tabular} style={{ color: 'var(--ub-accent)' }}>
                              Refunded: {formatMoney(refundedMinor, b.currency)}
                              {b.refund_status && b.refund_status !== 'none' ? ` (${String(b.refund_status).replace(/_/g, ' ')})` : ''}
                            </span>
                          </>
                        )}
                        {dueMinor > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={common.tabular} style={{ color: 'var(--ub-warning)', fontWeight: 600 }}>
                              Due: {formatMoney(dueMinor, b.currency)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className={portal.actionsRow}>
                      <span className={common.mono} style={{ marginRight: 8, fontWeight: 600 }}>
                        {formatMoney(b.total_minor, b.currency)}
                      </span>
                      <button type="button" className={common.btnSecondary} onClick={() => setDetailBooking(b)}>
                        Details & Invoice
                      </button>
                      {canReviews && currentUser && b.status === 'completed' && !myReviews.some((r) => Number(r.booking_id) === Number(b.id)) && (
                        <button
                          type="button"
                          className={common.btnPrimary}
                          onClick={() => {
                            setReviewTarget(b);
                            setReviewRating(5);
                            setReviewComment('');
                          }}
                        >
                          Leave Review
                        </button>
                      )}
                      {canModify && features['booking-rescheduling'] && (
                        <button
                          type="button"
                          className={common.btnSecondary}
                          onClick={() => {
                            setRescheduleTarget(b);
                            setRescheduleItem(null);
                            setSelectedNewSlot(null);
                          }}
                        >
                          Reschedule
                        </button>
                      )}
                      <ActionMenu
                        ariaLabel={`More actions for ${b.reference_code}`}
                        items={[
                          canModify && features['booking-rescheduling'] && isMultiItem
                            ? {
                                label: 'Reschedule all visits',
                                onClick: () => {
                                  setRescheduleTarget(b);
                                  setRescheduleItem(null);
                                  setSelectedNewSlot(null);
                                },
                              }
                            : null,
                          {
                            label: 'Download .ics',
                            onClick: () => handleDownloadIcs(b),
                          },
                          {
                            label: 'Rebook',
                            onClick: () => {
                              const firstSvc = items[0]?.service_id;
                              navigate(firstSvc ? `${routes.book}?serviceId=${firstSvc}` : routes.book);
                            },
                          },
                          canModify && features['booking-cancellation']
                            ? {
                                label: isMultiItem ? `Cancel all (${items.filter((i) => i.status !== 'cancelled').length})` : `Cancel ${bookingNoun}`,
                                destructive: true,
                                onClick: () => {
                                  setCancelTarget(b);
                                  setCancelItem(null);
                                },
                              }
                            : null,
                        ]}
                      />
                    </div>
                  </div>

                  {/* Nested Individual Visits / Appointments for Multi-Service Bookings */}
                  {isMultiItem && (
                    <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {items.map((it) => {
                        const itCancelled = it.status === 'cancelled';
                        const itemCanModify = canModify && !itCancelled && it.status !== 'completed';
                        return (
                          <div
                            key={it.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 8,
                              padding: '8px 12px',
                              borderRadius: 'var(--ub-radius-sm)',
                              background: 'var(--ub-surface-subtle)',
                              opacity: itCancelled ? 0.6 : 1,
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{it.service_name_snapshot}</div>
                              <div className={common.metaLine} style={{ marginTop: 2 }}>
                                <span>{formatDateTime(it.start_at, b.timezone)}</span>
                                {it.staff_name && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{it.staff_name}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{it.duration_minutes} min</span>
                                <span aria-hidden="true">·</span>
                                <span style={{ fontWeight: 600 }}>{String(it.status || 'confirmed').replace(/_/g, ' ')}</span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span className={common.mono} style={{ fontSize: '0.8125rem' }}>
                                {formatMoney(it.line_total_minor || 0, b.currency)}
                              </span>
                              {itemCanModify && (features['booking-rescheduling'] || features['booking-cancellation']) && (
                                <ActionMenu
                                  ariaLabel={`Actions for ${it.service_name_snapshot}`}
                                  items={[
                                    features['booking-rescheduling']
                                      ? {
                                          label: 'Reschedule appointment',
                                          onClick: () => {
                                            setRescheduleTarget(b);
                                            setRescheduleItem(it);
                                            setSelectedNewSlot(null);
                                          },
                                        }
                                      : null,
                                    features['booking-cancellation']
                                      ? {
                                          label: 'Cancel appointment',
                                          destructive: true,
                                          onClick: () => {
                                            setCancelTarget(b);
                                            setCancelItem(it);
                                          },
                                        }
                                      : null,
                                  ]}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'packages' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {packages.length === 0 ? (
            <EmptyState title="No active packages" description={`Purchase a bundle below to redeem credits on future ${bookingPlural.toLowerCase()}.`} />
          ) : (
            <div className={portal.gridTwo}>
              {packages.map((cp) => (
                <div key={cp.id} className={common.card} style={{ padding: 20 }}>
                  <h3 style={{ margin: '0 0 6px' }}>{cp.package_name}</h3>
                  <div className={common.metaLine}>
                    <span className={common.tabular}>{cp.remaining_credits} / {cp.total_credits} credits remaining</span>
                    <span aria-hidden="true">·</span>
                    <span>{cp.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          {catalogPackages.length > 0 && (
            <div>
              <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 12 }}>Available Packages</h3>
              <div className={portal.gridTwo}>
                {catalogPackages.map((pkg) => (
                  <div key={pkg.id} className={common.card} style={{ padding: 20 }}>
                    <h4 style={{ margin: '0 0 6px' }}>{pkg.name}</h4>
                    <p style={{ margin: '0 0 12px', fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>{pkg.description}</p>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <span className={common.mono}>{formatMoney(pkg.price_minor, pkg.currency)} · {pkg.total_credits} credits</span>
                      <button
                        type="button"
                        className={common.btnPrimary}
                        onClick={async () => {
                          try {
                            await api.purchasePackage(pkg.id);
                            notify('Package added to your balance.', 'success');
                            loadAuthenticatedData();
                          } catch (err) {
                            notify(err.message, 'error');
                          }
                        }}
                      >
                        Purchase
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : tab === 'memberships' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {myMemberships.length === 0 ? (
            <EmptyState
              title="No active memberships"
              description="Review available membership plans below for recurring member pricing and perks."
            />
          ) : (
            <div className={portal.gridTwo}>
              {myMemberships.map((m) => (
                <div key={m.id} className={common.card} style={{ padding: 20 }}>
                  <h3 style={{ margin: '0 0 6px' }}>{m.plan?.name || m.membership_name || 'Membership'}</h3>
                  <div className={common.metaLine} style={{ flexWrap: 'wrap' }}>
                    <span>Status: {m.status}</span>
                    {m.plan?.billing_cycle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{m.plan.billing_cycle}</span>
                      </>
                    )}
                    {Number(m.plan?.discount_bps || 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={common.tabular}>{(Number(m.plan.discount_bps) / 100).toFixed(0)}% member discount</span>
                      </>
                    )}
                  </div>
                  {(m.starts_at || m.ends_at) && (
                    <div className={common.metaLine} style={{ marginTop: 6 }}>
                      {m.starts_at && <span>From {String(m.starts_at).slice(0, 10)}</span>}
                      {m.starts_at && m.ends_at && <span aria-hidden="true">·</span>}
                      {m.ends_at && <span>Through {String(m.ends_at).slice(0, 10)}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {publicMemberships.length > 0 && (
            <div>
              <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 12 }}>Available Membership Plans</h3>
              <div className={portal.gridTwo}>
                {publicMemberships.map((plan) => (
                  <div key={plan.id} className={common.card} style={{ padding: 20 }}>
                    <h4 style={{ margin: '0 0 6px' }}>{plan.name}</h4>
                    {plan.description && (
                      <p style={{ margin: '0 0 10px', fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>{plan.description}</p>
                    )}
                    <div className={common.metaLine} style={{ flexWrap: 'wrap', marginBottom: 10 }}>
                      <span className={common.mono} style={{ fontWeight: 600 }}>
                        {formatMoney(plan.price_minor || 0, plan.currency || displayCurrency)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{plan.billing_cycle || 'monthly'}</span>
                      {Number(plan.discount_bps || 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={common.tabular}>{(Number(plan.discount_bps) / 100).toFixed(0)}% off</span>
                        </>
                      )}
                    </div>
                    <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
                      Enroll with our team at check-in or contact the front desk to activate this plan on your account.
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : tab === 'waitlist' ? (
        waitlist.length === 0 ? (
          <EmptyState title="No waiting list entries" description="When a date is full, you can join its waiting list to be notified when an opening appears." />
        ) : (
          <div className={portal.bookingList}>
            {waitlist.map((w) => (
              <div key={w.id} className={portal.bookingCard}>
                <div>
                  <div style={{ fontWeight: 600 }}>Desired Date: {String(w.desired_date).slice(0, 10)}</div>
                  <div className={common.metaLine}>
                    <span className={common.tabular}>Position #{w.position_order}</span>
                    <span aria-hidden="true">·</span>
                    <span>Status: {w.status}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === 'notifications' ? (
        notifications.length === 0 ? (
          <EmptyState title="No notifications yet" description={`${bookingNoun} updates, approvals, refunds, and schedule changes will appear here.`} />
        ) : (
          <div className={portal.bookingList}>
            {notifications.map((n) => (
              <div key={n.id} className={portal.bookingCard} style={{ opacity: n.is_read ? 0.72 : 1 }}>
                <div>
                  <div style={{ fontWeight: n.is_read ? 500 : 600 }}>{n.title}</div>
                  <div className={common.metaLine} style={{ marginTop: 4, flexWrap: 'wrap' }}>
                    <span>{n.message}</span>
                    {n.created_at && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(n.created_at)}</span>
                      </>
                    )}
                  </div>
                </div>
                {!n.is_read && (
                  <button
                    type="button"
                    className={common.btnSecondary}
                    onClick={async () => {
                      try {
                        await api.markNotificationRead(n.id);
                        setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, is_read: 1 } : item)));
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    Mark as Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      ) : tab === 'favorites' ? (
        favorites.length === 0 ? (
          <EmptyState
            title="No saved favorites yet"
            description="Bookmark services or providers during booking to rebook them quickly."
            actionLabel={`Browse ${bookingPlural}`}
            onAction={() => navigate(routes.book)}
          />
        ) : (
          <div className={portal.bookingList}>
            {favorites.map((fav) => (
              <div key={`${fav.target_type}-${fav.target_id}`} className={portal.bookingCard}>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {fav.target_type === 'staff' ? 'Provider' : 'Service'} #{fav.target_id}
                  </div>
                  <div className={common.metaLine}>
                    <span>Saved item</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={common.btnSecondary}
                    onClick={() =>
                      navigate(
                        fav.target_type === 'service'
                          ? `${routes.book}?serviceId=${fav.target_id}`
                          : routes.book
                      )
                    }
                  >
                    Book Again
                  </button>
                  <button
                    type="button"
                    className={common.btnGhost}
                    onClick={async () => {
                      try {
                        await api.removeFavorite(fav.target_type, fav.target_id);
                        setFavorites((prev) =>
                          prev.filter((f) => !(f.target_type === fav.target_type && String(f.target_id) === String(fav.target_id)))
                        );
                        notify('Removed from favorites.', 'success');
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : recurringSeries.length === 0 ? (
        <EmptyState title="No recurring series" description={`Enable repeat scheduling during checkout to create a recurring ${bookingNoun.toLowerCase()} series.`} />
      ) : (
        <div className={portal.bookingList}>
          {recurringSeries.map((r) => (
            <div key={r.id} className={portal.bookingCard}>
              <div>
                <div style={{ fontWeight: 600 }}>
                  {r.frequency} series · {r.occurrences?.length || 0} occurrences
                </div>
                <div className={common.metaLine}>
                  <span>Starts {String(r.start_date).slice(0, 10)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Status: {r.status}</span>
                </div>
              </div>
              {r.status === 'active' && (
                <button
                  type="button"
                  className={common.btnDanger}
                  onClick={async () => {
                    await api.cancelSeries(r.id, { scope: 'entire_series' });
                    notify('Recurring series cancelled.', 'success');
                    loadAuthenticatedData();
                  }}
                >
                  Cancel Series
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Details & Invoice Modal */}
      {detailBooking && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={`${bookingNoun} details and invoice`}>
          <div className={common.modalPanel} style={{ maxWidth: 640, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <h3 className={common.title} style={{ fontSize: '1.125rem', margin: 0 }}>
                  {detailInvoice?.invoiceNumber || `${bookingNoun} ${detailBooking.reference_code}`}
                </h3>
                <div className={common.metaLine} style={{ marginTop: 4, flexWrap: 'wrap' }}>
                  <span className={common.mono}>{detailBooking.reference_code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{statusDisplay(detailBooking.status).label}</span>
                  <span aria-hidden="true">·</span>
                  <span>Payment: {String(detailInvoice?.paymentStatus || detailBooking.payment_status || 'unpaid').replace(/_/g, ' ')}</span>
                  {(detailInvoice?.refundStatus || detailBooking.refund_status) && (detailInvoice?.refundStatus || detailBooking.refund_status) !== 'none' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Refund: {String(detailInvoice?.refundStatus || detailBooking.refund_status).replace(/_/g, ' ')}</span>
                    </>
                  )}
                </div>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setDetailBooking(null)}>
                Close
              </button>
            </div>

            {detailInvoice?.branch && (
              <div style={{ marginTop: 12, fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                <strong style={{ color: 'var(--ub-text)' }}>{detailInvoice.branch.name}</strong>
                {detailInvoice.branch.address ? ` · ${detailInvoice.branch.address}` : ''}
              </div>
            )}

            <div style={{ marginTop: 16 }}>
              {(detailInvoice?.items || detailBooking.items || []).map((it) => {
                const lineCurr = detailInvoice?.currency || detailBooking.currency;
                const name = it.serviceName || it.service_name_snapshot;
                const startAt = it.startAt || it.start_at;
                const lineTotal = Number(it.lineTotalMinor ?? it.line_total_minor ?? 0);
                const paidAlloc = Number(it.paidAllocationMinor ?? it.paid_allocation_minor ?? 0);
                const refAlloc = Number(it.refundAllocationMinor ?? it.refund_allocation_minor ?? 0);
                return (
                  <div key={it.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--ub-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                      <div style={{ fontWeight: 600 }}>{name}</div>
                      <span className={common.mono}>{formatMoney(lineTotal, lineCurr)}</span>
                    </div>
                    <div className={common.metaLine} style={{ marginTop: 3, flexWrap: 'wrap' }}>
                      <span>{formatDateTime(startAt, detailBooking.timezone)}</span>
                      {it.status && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{String(it.status).replace(/_/g, ' ')}</span>
                        </>
                      )}
                      {paidAlloc > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={common.tabular}>Paid {formatMoney(paidAlloc, lineCurr)}</span>
                        </>
                      )}
                      {refAlloc > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={common.tabular} style={{ color: 'var(--ub-accent)' }}>
                            Refunded {formatMoney(refAlloc, lineCurr)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {invoiceLoading ? (
              <div className={common.skeleton} style={{ height: 96, marginTop: 14 }} />
            ) : detailInvoice?.totals ? (
              <div style={{ marginTop: 14 }}>
                <div className={portal.summaryLine}>
                  <span>Subtotal</span>
                  <span className={common.mono}>{formatMoney(detailInvoice.totals.subtotalMinor, detailInvoice.currency)}</span>
                </div>
                {detailInvoice.totals.discountMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Discount</span>
                    <span className={common.mono}>-{formatMoney(detailInvoice.totals.discountMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                {detailInvoice.totals.feeMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Fees</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.feeMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                {detailInvoice.totals.taxMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Tax</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.taxMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                {detailInvoice.totals.tipMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Tip</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.tipMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                <div className={portal.summaryLine} style={{ fontWeight: 700 }}>
                  <span>Total</span>
                  <span className={common.mono}>{formatMoney(detailInvoice.totals.totalMinor, detailInvoice.currency)}</span>
                </div>
                {detailInvoice.totals.cancellationFeeMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Cancellation Fee</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.cancellationFeeMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                <div className={portal.summaryLine}>
                  <span>Paid</span>
                  <span className={common.mono}>{formatMoney(detailInvoice.totals.paidMinor, detailInvoice.currency)}</span>
                </div>
                {detailInvoice.totals.refundedMinor > 0 && (
                  <div className={portal.summaryLine} style={{ color: 'var(--ub-accent)' }}>
                    <span>Refunded</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.refundedMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                {detailInvoice.totals.waivedMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Waived</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.waivedMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                {detailInvoice.totals.depositDueMinor > 0 && (
                  <div className={portal.summaryLine}>
                    <span>Deposit Requirement</span>
                    <span className={common.mono}>{formatMoney(detailInvoice.totals.depositDueMinor, detailInvoice.currency)}</span>
                  </div>
                )}
                <div className={portal.summaryLine} style={{ fontWeight: 700, borderBottom: 'none', color: detailInvoice.totals.outstandingDueMinor > 0 ? 'var(--ub-warning)' : 'var(--ub-success)' }}>
                  <span>Balance Due</span>
                  <span className={common.mono}>{formatMoney(detailInvoice.totals.outstandingDueMinor, detailInvoice.currency)}</span>
                </div>
              </div>
            ) : null}

            {Array.isArray(detailInvoice?.ledgerEntries) && detailInvoice.ledgerEntries.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ub-text-subtle)', marginBottom: 8 }}>
                  Payment & Adjustment Ledger
                </div>
                {detailInvoice.ledgerEntries.map((le) => (
                  <div key={le.id} className={portal.summaryLine} style={{ fontSize: '0.8125rem' }}>
                    <span>
                      {String(le.entry_type || '').replace(/_/g, ' ')}
                      {le.note ? ` · ${le.note}` : ''}
                    </span>
                    <span className={common.mono}>{formatMoney(Math.abs(Number(le.amount_minor || 0)), le.currency || detailInvoice.currency)}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
              <button type="button" className={common.btnSecondary} onClick={() => handleDownloadIcs(detailBooking)}>
                Download .ics
              </button>
              <button type="button" className={common.btnSecondary} onClick={() => window.print()}>
                Print Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Dialog */}
      <ConfirmDialog
        open={Boolean(rescheduleTarget)}
        title={rescheduleItem ? `Reschedule ${rescheduleItem.service_name_snapshot}` : `Reschedule ${rescheduleTarget?.reference_code || ''}`}
        message="Choose a new date and available slot. Your existing slot remains reserved until the new time is confirmed."
        confirmLabel="Confirm New Time"
        loading={busy}
        onConfirm={handleConfirmReschedule}
        onCancel={() => {
          setRescheduleTarget(null);
          setRescheduleItem(null);
        }}
      >
        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-resched-date">New Date</label>
          <input
            id="ub-resched-date"
            type="date"
            className={common.input}
            value={rescheduleDate}
            onChange={(e) => {
              setRescheduleDate(e.target.value);
              setSelectedNewSlot(null);
            }}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {rescheduleLoading ? (
            <span style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>Checking availability...</span>
          ) : rescheduleSlots.length === 0 ? (
            <div style={{ width: '100%' }}>
              <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', marginBottom: 8 }}>
                No open slots on this date.
              </div>
              {Array.isArray(rescheduleDiagnosis?.reasons) && rescheduleDiagnosis.reasons.length > 0 && (
                <div style={{ fontSize: '0.8125rem', color: 'var(--ub-warning)', marginBottom: 8 }}>
                  {rescheduleDiagnosis.reasons.map((r) => r.message || r.code).join(' · ')}
                </div>
              )}
              {Array.isArray(rescheduleDiagnosis?.alternativeDates) && rescheduleDiagnosis.alternativeDates.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Try another date:</span>
                  {rescheduleDiagnosis.alternativeDates.slice(0, 4).map((alt) => {
                    const dateStr = typeof alt === 'string' ? alt : alt.date;
                    return (
                      <button
                        key={dateStr}
                        type="button"
                        className={common.btnSecondary}
                        onClick={() => {
                          setRescheduleDate(dateStr);
                          setSelectedNewSlot(null);
                        }}
                      >
                        {dateStr}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            rescheduleSlots.map((sl) => (
              <button
                key={sl.startAt}
                type="button"
                className={selectedNewSlot?.startAt === sl.startAt ? common.btnPrimary : common.btnSecondary}
                onClick={() => setSelectedNewSlot(sl)}
              >
                {sl.localTime}
              </button>
            ))
          )}
        </div>
      </ConfirmDialog>

      {/* Cancel Dialog with Policy Fee & Refund Preview */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={cancelItem ? `Cancel ${cancelItem.service_name_snapshot}?` : `Cancel ${bookingNoun} ${cancelTarget?.reference_code || ''}?`}
        message={
          cancelItem
            ? `This will cancel only "${cancelItem.service_name_snapshot}" inside booking ${cancelTarget?.reference_code || ''}. Other visits remain reserved.`
            : `This will release your reserved time and apply your ${bookingNoun.toLowerCase()} cancellation policy.`
        }
        confirmLabel={cancelItem ? 'Cancel Appointment' : `Cancel ${bookingNoun}`}
        cancelLabel={cancelItem ? 'Keep Appointment' : `Keep ${bookingNoun}`}
        destructive
        loading={busy}
        onConfirm={handleConfirmCancel}
        onCancel={() => {
          setCancelTarget(null);
          setCancelItem(null);
          setCancelPreview(null);
        }}
      >
        {cancelPreviewLoading ? (
          <div className={common.skeleton} style={{ height: 72, marginBottom: 12 }} />
        ) : cancelPreview ? (
          <div
            style={{
              border: '1px solid var(--ub-border)',
              borderRadius: 'var(--ub-radius-md)',
              padding: 12,
              marginBottom: 14,
              background: 'var(--ub-surface-subtle, transparent)',
            }}
          >
            <div className={common.metaLine} style={{ marginBottom: 6, flexWrap: 'wrap' }}>
              <strong style={{ color: 'var(--ub-text)' }}>{cancelPreview.policyName}</strong>
              <span aria-hidden="true">·</span>
              <span style={{ color: cancelPreview.isLateCancellation ? 'var(--ub-warning)' : 'var(--ub-success)' }}>
                {cancelPreview.isLateCancellation
                  ? `Late cancellation (${cancelPreview.hoursUntilStart}h before start; deadline ${cancelPreview.cancellationDeadlineHours}h)`
                  : 'Free cancellation window'}
              </span>
            </div>
            <div className={portal.summaryLine} style={{ fontSize: '0.8125rem' }}>
              <span>Cancellation Fee</span>
              <span className={common.mono}>{formatMoney(cancelPreview.calculatedFeeMinor, cancelPreview.currency)}</span>
            </div>
            <div className={portal.summaryLine} style={{ fontSize: '0.8125rem' }}>
              <span>Eligible Refund</span>
              <span className={common.mono}>{formatMoney(cancelPreview.eligibleRefundMinor, cancelPreview.currency)}</span>
            </div>
            {cancelPreview.remainingDueMinor > 0 && (
              <div className={portal.summaryLine} style={{ fontSize: '0.8125rem', borderBottom: 'none', color: 'var(--ub-warning)', fontWeight: 600 }}>
                <span>Remaining Fee Due</span>
                <span className={common.mono}>{formatMoney(cancelPreview.remainingDueMinor, cancelPreview.currency)}</span>
              </div>
            )}
          </div>
        ) : null}

        <div className={common.fieldGroup}>
          <label className={common.label} htmlFor="ub-cancel-reason">Cancellation Reason (Optional)</label>
          <input
            id="ub-cancel-reason"
            className={common.input}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Schedule change..."
          />
        </div>
      </ConfirmDialog>

      {/* Verified Completed-Booking Review Dialog */}
      {reviewTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Leave verified review">
          <div className={common.modalPanel}>
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 6 }}>
              Review {reviewTarget.reference_code}
            </h3>
            <p className={common.subtitle} style={{ marginBottom: 14 }}>
              Share feedback on your completed {bookingNoun.toLowerCase()}. Reviews are published after moderation.
            </p>
            <div className={common.fieldGroup} style={{ marginBottom: 12 }}>
              <label className={common.label} htmlFor="ub-rev-rating">Rating (1–5)</label>
              <select
                id="ub-rev-rating"
                className={common.select}
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>
                ))}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="ub-rev-comment">Comment (Optional)</label>
              <textarea
                id="ub-rev-comment"
                className={common.textarea}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Tell us how your experience went..."
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setReviewTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={common.btnPrimary}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const firstItem = reviewTarget.items?.[0];
                    await api.submitReview({
                      bookingId: reviewTarget.id,
                      serviceId: firstItem?.service_id || null,
                      staffId: firstItem?.staff_id || null,
                      rating: reviewRating,
                      comment: reviewComment.trim(),
                    });
                    notify('Thank you! Your review has been submitted for moderation.', 'success');
                    setReviewTarget(null);
                    loadAuthenticatedData();
                  } catch (err) {
                    notify(err.message, 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Submitting...' : 'Submit Review'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
