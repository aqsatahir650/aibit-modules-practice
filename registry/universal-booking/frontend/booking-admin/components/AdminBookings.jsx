'use client';

import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import {
  bookingSourceDisplay,
  formatDateTime,
  formatMoney,
  paymentStatusDisplay,
  statusDisplay,
} from '../../booking/utils/formatters.js';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { CollectPaymentModal, ReceiptModal, WalkInQuickForm } from './FrontDeskModals.jsx';

const ACTIVE_LIFECYCLE_STATUSES = new Set([
  'pending',
  'pending_approval',
  'awaiting_payment',
  'pending_payment',
  'confirmed',
  'waiting',
  'checked_in',
  'in_progress',
  'rescheduled',
]);

const PAGE_SIZE = 20;

const SOURCE_OPTIONS = [
  { id: '', label: 'All Sources' },
  { id: 'customer_web', label: 'Online' },
  { id: 'manual', label: 'Manual / Staff' },
  { id: 'walk_in', label: 'Walk-ins' },
];

function toneClass(tone) {
  if (tone === 'confirmed') return common.statusConfirmed;
  if (tone === 'pending') return common.statusPending;
  if (tone === 'cancelled') return common.statusCancelled;
  return common.statusNeutral;
}

function getZonedDateTimeParts(date, timeZone = 'UTC') {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      weekday: 'short',
    });
    const map = {};
    for (const p of dtf.formatToParts(date)) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: Number(hour),
      minute: Number(map.minute),
      second: Number(map.second || 0),
      dayOfWeek: weekdayMap[map.weekday] ?? date.getUTCDay(),
      dateStr: `${map.year}-${map.month}-${map.day}`,
      timeStr: `${hour}:${map.minute}`,
    };
  } catch {
    const pad = (n) => String(n).padStart(2, '0');
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay(),
      dateStr: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      timeStr: `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
    };
  }
}

function zonedDateTimeToIso(localDateTimeStr, timeZone = 'UTC') {
  if (!localDateTimeStr) return new Date().toISOString();
  const [datePart, timePart = '11:00'] = String(localDateTimeStr).split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  if (!y || !m || !d) return new Date(localDateTimeStr).toISOString();
  const targetMs = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0, 0);
  let guess = new Date(targetMs);
  for (let i = 0; i < 3; i += 1) {
    const p = getZonedDateTimeParts(guess, timeZone);
    const zonedMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = targetMs - zonedMs;
    if (diff === 0) break;
    guess = new Date(guess.getTime() + diff);
  }
  return guess.toISOString();
}

function defaultFutureDateTime(branch = null) {
  const tz = branch?.timezone || 'UTC';
  const tomorrow = new Date(Date.now() + 86400000);
  const p = getZonedDateTimeParts(tomorrow, tz);
  const hours = (branch?.operatingHours || []).find((h) => Number(h.day_of_week) === p.dayOfWeek && !h.is_closed);
  let openHour = 11;
  if (hours?.open_time) {
    const oh = Number(String(hours.open_time).split(':')[0]);
    const ch = Number(String(hours.close_time || '18:00').split(':')[0]);
    openHour = Math.min(Math.max(oh + 1, oh), Math.max(oh, ch - 2));
  }
  const pad = (n) => String(n).padStart(2, '0');
  return `${p.dateStr}T${pad(openHour)}:00`;
}

function branchHoursSummary(branch, localDateTimeStr = '') {
  if (!branch) return '';
  const tz = branch.timezone || 'UTC';
  const hrs = branch.operatingHours || [];
  if (!hrs.length) return `Branch time: ${tz} · Hours: 09:00–18:00 (default)`;
  const datePart = String(localDateTimeStr || '').split('T')[0];
  if (datePart) {
    const sample = new Date(zonedDateTimeToIso(`${datePart}T12:00`, tz));
    const p = getZonedDateTimeParts(sample, tz);
    const dayRow = hrs.find((h) => Number(h.day_of_week) === p.dayOfWeek);
    if (!dayRow || dayRow.is_closed) return `Branch time: ${tz} · Closed on ${datePart}`;
    return `Branch time: ${tz} · Open ${String(dayRow.open_time).slice(0, 5)}–${String(dayRow.close_time).slice(0, 5)} on ${datePart}`;
  }
  return `Branch time: ${tz}`;
}

export function AdminBookings({
  bookings = [],
  branches = [],
  services = [],
  staff = [],
  resources = [],
  title = 'Bookings & Walk-ins',
  subtitle = 'Manage online reservations, manual desk bookings, and walk-in queues with full financial tracking.',
  terminology = {},
  showCheckInOut = false,
  showOccupancy = false,
  showQueue = false,
  showBranchColumn = false,
  activeBranchId = null,
  search = '',
  onSearchChange,
  statusFilter = '',
  onStatusFilterChange,
  bookingSource = '',
  onBookingSourceChange,
  paymentStatus = '',
  onPaymentStatusChange,
  onCreateManual,
  onTransitionStatus,
  onApprove,
  onReject,
  onReassign,
  onRefund,
  onRecordPayment,
  onGetCancelPreview,
  onUpdateItemStatus,
  onPreviewBookingChange,
  onCommitBookingChange,
  onGetBookingHistory,
  onGetInvoice = null,
  onNavigateTab = null,
  inventoryInstalled = false,
  onCompleteItemWithMaterials = null,
}) {
  const isHotelMode = Boolean(
    showCheckInOut &&
      !String(terminology?.bookingPlural || '').toLowerCase().includes('rental') &&
      !String(terminology?.resourceSingular || '').toLowerCase().includes('vehicle')
  );
  const [localSource, setLocalSource] = useState('');
  const [localPayFilter, setLocalPayFilter] = useState('');
  const [viewTab, setViewTab] = useState('all'); // hotel or generic operational filter tabs
  const [bookingCategoryFilter, setBookingCategoryFilter] = useState(isHotelMode ? 'overnight' : 'all'); // all | overnight | other
  const [expandedIds, setExpandedIds] = useState({});
  const [page, setPage] = useState(1);
  const activeSource = onBookingSourceChange ? bookingSource : localSource;
  const setActiveSource = onBookingSourceChange || setLocalSource;
  const activePayFilter = onPaymentStatusChange ? paymentStatus : localPayFilter;
  const setActivePayFilter = onPaymentStatusChange || setLocalPayFilter;

  const isOvernightRecord = (b) =>
    b?.booking_mode === 'overnight' ||
    b?.booking_mode_snapshot === 'overnight' ||
    (Array.isArray(b?.items) &&
      b.items.some(
        (it) =>
          it.booking_mode === 'overnight' ||
          it.booking_mode_snapshot === 'overnight' ||
          Boolean(it.checkin_date && it.checkout_date)
      ));

  const stayNightsOf = (b) => {
    const firstNightItem = (b?.items || []).find((it) => it.checkin_date && it.checkout_date);
    if (firstNightItem) {
      const ms = new Date(`${firstNightItem.checkout_date}T00:00:00Z`).getTime() - new Date(`${firstNightItem.checkin_date}T00:00:00Z`).getTime();
      if (Number.isFinite(ms) && ms > 0) return Math.round(ms / 86400000);
    }
    if (b?.start_at && b?.end_at) {
      const ms = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
      if (Number.isFinite(ms) && ms > 0) return Math.max(1, Math.round(ms / 86400000));
    }
    return null;
  };

  const assignedRoomNamesOf = (b) => {
    const names = [];
    for (const it of b?.items || []) {
      for (const r of it.resources || []) {
        const label = r.name || r.resource_name || (r.code ? `Room ${r.code}` : null);
        if (label && !names.includes(label)) names.push(label);
      }
    }
    return names;
  };

  // Modals
  const [manualOpen, setManualOpen] = useState(false);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [reassignTarget, setReassignTarget] = useState(null);
  const [reassignForm, setReassignForm] = useState({ staffId: '', resourceId: '', reason: '' });
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundForm, setRefundForm] = useState({ amountMajor: '', reason: '' });
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [receiptTarget, setReceiptTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelPreview, setCancelPreview] = useState(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [waiveCancelFee, setWaiveCancelFee] = useState(false);
  const [changeTarget, setChangeTarget] = useState(null);
  const [changeForm, setChangeForm] = useState({ serviceIds: [], reason: '', tipMajor: '0' });
  const [changePreview, setChangePreview] = useState(null);
  const [changeBusy, setChangeBusy] = useState(false);
  const [detailHistory, setDetailHistory] = useState(null);
  const [materialsItemId, setMaterialsItemId] = useState(null);
  const [materialsRows, setMaterialsRows] = useState([{ sku: '', quantity: '1', unit: 'unit' }]);
  const [materialsBusy, setMaterialsBusy] = useState(false);

  const [manualForm, setManualForm] = useState({
    branchId: '',
    serviceId: '',
    staffId: '',
    startAt: defaultFutureDateTime(),
    allowOutsideHours: false,
    bookingSource: 'admin_manual',
    paymentMode: 'pay_at_location',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    notes: '',
  });

  const { tabCounts, visibleBookings, totalPages, pagedBookings } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfToday = startOfToday + 86400000;
    const nowMs = now.getTime();
    const q = String(search || '').trim().toLowerCase();

    const categoryFiltered = bookings.filter((b) => {
      if (bookingCategoryFilter === 'overnight') return isOvernightRecord(b);
      if (bookingCategoryFilter === 'other') return !isOvernightRecord(b);
      return true;
    });
    const baseFiltered = categoryFiltered.filter((b) => {
      if (!onBookingSourceChange && activeSource) {
        const src = b.booking_source || 'customer_web';
        if (activeSource === 'manual') {
          if (!['admin_manual', 'receptionist', 'staff_created'].includes(src)) return false;
        } else if (src !== activeSource) {
          return false;
        }
      }
      if (!onPaymentStatusChange && activePayFilter) {
        if ((b.payment_status || 'unpaid') !== activePayFilter) return false;
      }
      if (q) {
        const itemText = (b.items || [])
          .map((it) => `${it.service_name_snapshot || ''} ${it.staff_name_snapshot || ''} ${(it.resources || []).map((r) => r.name || '').join(' ')}`)
          .join(' ');
        const hay = `${b.id || ''} ${b.reference_code || ''} ${b.queue_number || ''} ${b.customer_first_name || ''} ${b.customer_last_name || ''} ${b.customer_email || ''} ${b.customer_phone || ''} ${itemText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const checkinStrOf = (b) => {
      const it = (b.items || []).find((x) => x.checkin_date);
      return it?.checkin_date || (b.start_at ? String(b.start_at).slice(0, 10) : '');
    };
    const checkoutStrOf = (b) => {
      const it = (b.items || []).find((x) => x.checkout_date);
      return it?.checkout_date || (b.end_at ? String(b.end_at).slice(0, 10) : '');
    };

    const isToday = (b) => {
      const ms = b.start_at ? new Date(b.start_at).getTime() : NaN;
      return Number.isFinite(ms) && ms >= startOfToday && ms < endOfToday;
    };
    const isArrivalsToday = (b) =>
      checkinStrOf(b) === todayIso && !['cancelled', 'rejected', 'no_show', 'completed'].includes(b.status);
    const isDeparturesToday = (b) =>
      checkoutStrOf(b) === todayIso && ['checked_in', 'in_progress', 'confirmed'].includes(b.status);
    const isInHouse = (b) => b.status === 'checked_in' || b.status === 'in_progress';
    const isUpcoming = (b) => {
      const ms = b.start_at ? new Date(b.start_at).getTime() : NaN;
      return Number.isFinite(ms) && ms >= nowMs && ACTIVE_LIFECYCLE_STATUSES.has(b.status);
    };
    const isPast = (b) => {
      const ms = b.start_at ? new Date(b.start_at).getTime() : NaN;
      return Number.isFinite(ms) && ms < startOfToday;
    };
    const isNeedsStatus = (b) => {
      const endMs = b.end_at ? new Date(b.end_at).getTime() : (b.start_at ? new Date(b.start_at).getTime() : NaN);
      return Number.isFinite(endMs) && endMs < nowMs && ACTIVE_LIFECYCLE_STATUSES.has(b.status);
    };
    const isPaymentDue = (b) => {
      const bal = Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0));
      return bal > 0 && !['cancelled', 'rejected'].includes(b.status);
    };

    const isAwaitingRoom = (b) =>
      isOvernightRecord(b) &&
      assignedRoomNamesOf(b).length === 0 &&
      !['cancelled', 'rejected', 'no_show', 'completed'].includes(b.status);
    const isReadyCheckIn = (b) =>
      isOvernightRecord(b) &&
      assignedRoomNamesOf(b).length > 0 &&
      ['confirmed', 'waiting'].includes(b.status) &&
      checkinStrOf(b) <= todayIso;

    const counts = {
      all: baseFiltered.length,
      today: baseFiltered.filter(isToday).length,
      arrivals_today: baseFiltered.filter(isArrivalsToday).length,
      awaiting_room: baseFiltered.filter(isAwaitingRoom).length,
      ready_checkin: baseFiltered.filter(isReadyCheckIn).length,
      departures_today: baseFiltered.filter(isDeparturesToday).length,
      in_house: baseFiltered.filter(isInHouse).length,
      upcoming: baseFiltered.filter(isUpcoming).length,
      checked_out: baseFiltered.filter((b) => b.status === 'completed').length,
      cancelled: baseFiltered.filter((b) => b.status === 'cancelled' || b.status === 'rejected').length,
      no_show: baseFiltered.filter((b) => b.status === 'no_show').length,
      payment_due: baseFiltered.filter(isPaymentDue).length,
      past: baseFiltered.filter(isPast).length,
      needs_status: baseFiltered.filter(isNeedsStatus).length,
      overnightCount: bookings.filter(isOvernightRecord).length,
      otherCount: bookings.filter((b) => !isOvernightRecord(b)).length,
    };

    const matched = baseFiltered.filter((b) => {
      if (viewTab === 'today') return isToday(b);
      if (viewTab === 'arrivals_today') return isArrivalsToday(b);
      if (viewTab === 'awaiting_room') return isAwaitingRoom(b);
      if (viewTab === 'ready_checkin') return isReadyCheckIn(b);
      if (viewTab === 'departures_today') return isDeparturesToday(b);
      if (viewTab === 'in_house') return isInHouse(b);
      if (viewTab === 'upcoming') return isUpcoming(b);
      if (viewTab === 'checked_out') return b.status === 'completed';
      if (viewTab === 'cancelled') return b.status === 'cancelled' || b.status === 'rejected';
      if (viewTab === 'no_show') return b.status === 'no_show';
      if (viewTab === 'payment_due') return isPaymentDue(b);
      if (viewTab === 'past') return isPast(b);
      if (viewTab === 'needs_status') return isNeedsStatus(b);
      return true;
    });

    const pages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
    const safePage = Math.min(page, pages);
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return {
      tabCounts: counts,
      visibleBookings: matched,
      totalPages: pages,
      pagedBookings: matched.slice(startIdx, startIdx + PAGE_SIZE),
    };
  }, [bookings, bookingCategoryFilter, activeSource, activePayFilter, onBookingSourceChange, onPaymentStatusChange, search, viewTab, page]);

  const openManualModal = () => {
    const firstBranch = branches.find((b) => Number(b.id) === Number(activeBranchId)) || branches[0] || null;
    setManualForm({
      branchId: String(firstBranch?.id || ''),
      serviceId: String(services[0]?.id || ''),
      staffId: '',
      startAt: defaultFutureDateTime(firstBranch),
      allowOutsideHours: false,
      bookingSource: 'admin_manual',
      paymentMode: 'pay_at_location',
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      notes: '',
    });
    setManualOpen(true);
  };

  const openWalkInModal = () => {
    setWalkInOpen(true);
  };

  const openCancelDialog = async (booking) => {
    setCancelTarget(booking);
    setCancelReason('');
    setWaiveCancelFee(false);
    setCancelPreview(null);
    if (onGetCancelPreview) {
      setCancelLoading(true);
      try {
        const data = await onGetCancelPreview(booking.id);
        setCancelPreview(data);
      } catch {
        setCancelPreview(null);
      } finally {
        setCancelLoading(false);
      }
    }
  };

  const openPaymentModal = (booking) => {
    setPaymentTarget(booking);
  };

  const openRefundModal = (booking) => {
    const refundable = Math.max(0, Number(booking.paid_minor || 0));
    setRefundTarget(booking);
    setRefundForm({
      amountMajor: (refundable / 100).toFixed(2),
      reason: '',
    });
  };

  const openReassignModal = (booking) => {
    const firstItem = booking.items?.[0];
    setReassignTarget(booking);
    setReassignForm({
      staffId: firstItem?.staff_id ? String(firstItem.staff_id) : '',
      resourceId: firstItem?.resource_id ? String(firstItem.resource_id) : '',
      reason: '',
    });
  };

  const openChangeModal = (booking) => {
    setChangeTarget(booking);
    setChangePreview(null);
    setChangeForm({
      serviceIds: (booking.items || []).map((i) => Number(i.service_id)),
      reason: '',
      tipMajor: (Number(booking.tip_minor || 0) / 100).toFixed(2),
    });
  };

  const openDetailDrawer = async (booking) => {
    setDetailTarget(booking);
    setDetailHistory(null);
    if (onGetBookingHistory) {
      try {
        const hist = await onGetBookingHistory(booking.id);
        setDetailHistory(hist);
      } catch {
        setDetailHistory(null);
      }
    }
  };

  const getPrimaryAction = (b) => {
    const overnight = isOvernightRecord(b);
    const assignedRooms = assignedRoomNamesOf(b);
    if (b.status === 'pending' || b.status === 'pending_approval') {
      return {
        label: 'Approve',
        className: common.btnPrimary,
        onClick: () => setConfirmAction({
          id: b.id,
          ref: b.reference_code,
          status: 'confirmed',
          type: 'approve',
          tone: 'primary',
          title: `Approve ${overnight ? 'reservation' : 'booking'} ${b.reference_code}?`,
          message: 'This confirms the request and notifies the guest according to your notification settings.',
          confirmLabel: overnight ? 'Confirm Reservation' : 'Approve Booking',
        }),
      };
    }
    if (overnight) {
      if (b.status === 'confirmed') {
        if (assignedRooms.length === 0 && onReassign) {
          return {
            label: 'Assign Room',
            className: common.btnPrimary,
            onClick: () => openReassignModal(b),
          };
        }
        return {
          label: 'Check In',
          className: common.btnSecondary,
          onClick: () => onTransitionStatus(b.id, 'checked_in'),
        };
      }
      if (b.status === 'checked_in' || b.status === 'in_progress') {
        return {
          label: 'Check Out',
          className: common.btnSecondary,
          onClick: () => setConfirmAction({
            id: b.id,
            ref: b.reference_code,
            status: 'completed',
            tone: 'primary',
            title: `Check out ${b.reference_code}?`,
            message: 'The room will be marked dirty for housekeeping turnover. Payment status stays independent.',
            confirmLabel: 'Confirm Check Out',
          }),
        };
      }
      return null;
    }
    if (b.status === 'confirmed' || b.status === 'waiting') {
      return {
        label: 'Check In',
        className: common.btnSecondary,
        onClick: () => onTransitionStatus(b.id, 'checked_in'),
      };
    }
    if (b.status === 'checked_in' || b.status === 'in_progress') {
      return {
        label: 'Complete',
        className: common.btnSecondary,
        onClick: () => setConfirmAction({
          id: b.id,
          ref: b.reference_code,
          status: 'completed',
          tone: 'primary',
          title: `Mark ${b.reference_code} as completed?`,
          message: 'This finalizes the booking status and records completion in the appointment timeline.',
          confirmLabel: 'Mark Completed',
        }),
      };
    }
    return null;
  };

  const buildMenuItems = (b) => {
    const overnight = isOvernightRecord(b);
    const assignedRooms = assignedRoomNamesOf(b);
    const items = [];
    if (overnight) {
      items.push({ label: 'View Reservation & Folio', onClick: () => openDetailDrawer(b) });
      if (onReassign && ['pending', 'pending_approval', 'confirmed', 'checked_in'].includes(b.status)) {
        items.push({
          label: assignedRooms.length > 0 ? 'Change Room' : 'Assign Room',
          onClick: () => openReassignModal(b),
        });
      }
      if (b.status === 'confirmed' && assignedRooms.length > 0) {
        items.push({ label: 'Check In', onClick: () => onTransitionStatus(b.id, 'checked_in') });
      }
      if (b.status === 'checked_in' || b.status === 'in_progress') {
        items.push({
          label: 'Check Out',
          onClick: () => setConfirmAction({
            id: b.id,
            ref: b.reference_code,
            status: 'completed',
            tone: 'primary',
            title: `Check out ${b.reference_code}?`,
            message: 'Marks assigned room(s) dirty for housekeeping. Unpaid balances remain payable in the folio.',
            confirmLabel: 'Confirm Check Out',
          }),
        });
      }
      if (onPreviewBookingChange && !['cancelled', 'rejected'].includes(b.status)) {
        items.push({ label: 'Modify Stay / Add Charges', onClick: () => openChangeModal(b) });
      }
      if (onRecordPayment && !['cancelled', 'rejected'].includes(b.status)) {
        const remaining = Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0));
        if (remaining > 0 || b.payment_status !== 'paid') {
          items.push({ label: 'Record Payment', onClick: () => openPaymentModal(b) });
        }
      }
      if (onRefund && Number(b.paid_minor || 0) > 0) {
        items.push({ label: 'Record Refund', onClick: () => openRefundModal(b) });
      }
      if (onGetInvoice) {
        items.push({
          label: 'Invoice / Receipt',
          onClick: () => setReceiptTarget(b),
        });
      }
      if (['confirmed', 'checked_in'].includes(b.status)) {
        items.push({
          label: 'Mark No-show',
          onClick: () => setConfirmAction({ id: b.id, ref: b.reference_code, status: 'no_show' }),
        });
      }
      if (['pending', 'pending_approval', 'confirmed', 'checked_in'].includes(b.status)) {
        items.push({
          label: 'Cancel Reservation',
          destructive: true,
          onClick: () => openCancelDialog(b),
        });
      }
      return items;
    }

    if (b.status === 'confirmed') {
      items.push({ label: 'Send to Waiting Queue', onClick: () => onTransitionStatus(b.id, 'waiting') });
    }
    if (b.status === 'checked_in') {
      items.push({ label: 'Start Service', onClick: () => onTransitionStatus(b.id, 'in_progress') });
    }
    if (['confirmed', 'waiting'].includes(b.status)) {
      items.push({
        label: 'Complete Booking',
        onClick: () => setConfirmAction({
          id: b.id,
          ref: b.reference_code,
          status: 'completed',
          tone: 'primary',
          title: `Mark ${b.reference_code} as completed?`,
          message: 'This finalizes the booking status and records completion in the appointment timeline.',
          confirmLabel: 'Mark Completed',
        }),
      });
    }
    if (b.status === 'pending' || b.status === 'pending_approval') {
      items.push({
        label: 'Reject Request',
        destructive: true,
        onClick: () => setConfirmAction({
          id: b.id,
          ref: b.reference_code,
          status: 'rejected',
          tone: 'danger',
          title: `Reject booking request ${b.reference_code}?`,
          message: 'The customer request will be declined and any reserved slot will be released.',
          confirmLabel: 'Reject Request',
        }),
      });
    }
    if (onRecordPayment && !['cancelled', 'rejected'].includes(b.status)) {
      const remaining = Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0));
      if (remaining > 0 || b.payment_status !== 'paid') {
        items.push({ label: 'Record Payment', onClick: () => openPaymentModal(b) });
      }
    }
    if (onReassign && ['pending', 'pending_approval', 'confirmed', 'waiting', 'checked_in'].includes(b.status)) {
      items.push({ label: 'Reassign Staff / Resource', onClick: () => openReassignModal(b) });
    }
    if (onPreviewBookingChange && !['cancelled', 'rejected'].includes(b.status)) {
      items.push({ label: 'Change Services / Price Delta', onClick: () => openChangeModal(b) });
    }
    if (onRefund && Number(b.paid_minor || 0) > 0) {
      items.push({ label: 'Record Refund', onClick: () => openRefundModal(b) });
    }
    if (['confirmed', 'waiting', 'checked_in'].includes(b.status)) {
      items.push({
        label: 'Mark No-show',
        onClick: () => setConfirmAction({ id: b.id, ref: b.reference_code, status: 'no_show' }),
      });
    }
    if (['pending', 'pending_approval', 'confirmed', 'waiting', 'checked_in'].includes(b.status)) {
      items.push({
        label: 'Cancel Booking',
        destructive: true,
        onClick: () => openCancelDialog(b),
      });
    }
    return items;
  };

  const activeDetail = detailTarget
    ? bookings.find((b) => Number(b.id) === Number(detailTarget.id)) || detailTarget
    : null;

  const hasActiveFilters = Boolean(search || statusFilter || activeSource || activePayFilter || viewTab !== 'all');

  const viewTabs = isHotelMode
    ? [
        { id: 'all', label: `All (${tabCounts.all})` },
        { id: 'arrivals_today', label: `Arrivals Today (${tabCounts.arrivals_today})` },
        { id: 'awaiting_room', label: `Awaiting room assignment (${tabCounts.awaiting_room})` },
        { id: 'ready_checkin', label: `Ready for check-in (${tabCounts.ready_checkin})` },
        { id: 'in_house', label: `In-house (${tabCounts.in_house})` },
        { id: 'departures_today', label: `Departures Today (${tabCounts.departures_today})` },
        { id: 'checked_out', label: `Checked Out (${tabCounts.checked_out})` },
        { id: 'cancelled', label: `Cancelled (${tabCounts.cancelled})` },
        { id: 'no_show', label: `No-show (${tabCounts.no_show})` },
        { id: 'payment_due', label: `Payment Due (${tabCounts.payment_due})` },
      ]
    : [
        { id: 'all', label: `All (${tabCounts.all})` },
        { id: 'today', label: `Today (${tabCounts.today})` },
        { id: 'upcoming', label: `Upcoming (${tabCounts.upcoming})` },
        { id: 'past', label: `Past (${tabCounts.past})` },
        { id: 'needs_status', label: `Needs Status (${tabCounts.needs_status})` },
      ];

  return (
    <div>
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          <>
            <button type="button" className={common.btnSecondary} onClick={openWalkInModal}>
              <UserPlus size={16} />
              New Walk-in
            </button>
            <button type="button" className={common.btnPrimary} onClick={openManualModal}>
              <Plus size={16} />
              Manual {terminology.bookingSingular || 'Booking'}
            </button>
          </>
        }
      />

      {/* Record Separation Toggle (only displayed when mixed legacy/non-overnight records actually exist) */}
      {tabCounts.otherCount > 0 && (tabCounts.overnightCount > 0 || isHotelMode) ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
          {[
            { id: 'overnight', label: `Room Stays (${tabCounts.overnightCount})` },
            { id: 'other', label: `Other Services (${tabCounts.otherCount})` },
            { id: 'all', label: `All Records (${bookings.length})` },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={bookingCategoryFilter === cat.id ? common.btnPrimary : common.btnSecondary}
              style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
              onClick={() => {
                setBookingCategoryFilter(cat.id);
                setPage(1);
              }}
            >
              {cat.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Operational View Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <div className={common.segmented} role="tablist" aria-label={isHotelMode ? 'Reservation view filter' : 'Appointment view filter'} style={{ flexWrap: 'wrap' }}>
          {viewTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={viewTab === t.id}
              className={`${common.segmentBtn} ${viewTab === t.id ? common.segmentBtnActive : ''}`}
              onClick={() => {
                setViewTab(t.id);
                setPage(1);
              }}
            >
              {t.label}
            </button>
          ))}
          {onNavigateTab && (
            <button
              type="button"
              className={common.segmentBtn}
              onClick={() => onNavigateTab('calendar')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Calendar size={14} />
              Calendar
            </button>
          )}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            className={common.btnGhost}
            style={{ fontSize: '0.8125rem', minHeight: 34 }}
            onClick={() => {
              onSearchChange?.('');
              onStatusFilterChange?.('');
              setActiveSource('');
              setActivePayFilter('');
              setViewTab('all');
              setPage(1);
            }}
          >
            <RotateCcw size={14} />
            Clear filters
          </button>
        )}
      </div>

      {viewTab === 'needs_status' && tabCounts.needs_status > 0 && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            borderRadius: 'var(--ub-radius-sm)',
            border: '1px solid var(--ub-warning)',
            background: 'var(--ub-warning-soft)',
            fontSize: '0.82rem',
            color: 'var(--ub-text)',
          }}
        >
          <strong>{tabCounts.needs_status}</strong> past {tabCounts.needs_status === 1 ? 'appointment has' : 'appointments have'} not received a final status yet. Review and mark each as Completed, No-show, or Cancelled.
        </div>
      )}

      {/* Search & Filter Controls */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
        <div style={{ position: 'relative' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }}
          />
          <input
            className={common.input}
            style={{ width: 280, paddingLeft: 32 }}
            placeholder="Search ID, customer, service, staff..."
            aria-label="Search bookings"
            value={search}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className={common.select}
          style={{ width: 155 }}
          aria-label="Filter by booking source"
          value={activeSource}
          onChange={(e) => {
            setActiveSource(e.target.value);
            setPage(1);
          }}
        >
          {SOURCE_OPTIONS.map((opt) => (
            <option key={opt.id || 'all'} value={opt.id}>{opt.label}</option>
          ))}
        </select>
        <select
          className={common.select}
          style={{ width: 185 }}
          aria-label="Filter by booking status"
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
        >
          <option value="">All Statuses</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="waiting">Waiting</option>
          <option value="checked_in">Checked In</option>
          <option value="in_progress">In Progress</option>
          <option value="rescheduled">Rescheduled</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="rejected">Rejected</option>
          <option value="no_show">No-show</option>
        </select>
        <select
          className={common.select}
          style={{ width: 185 }}
          aria-label="Filter by payment status"
          value={activePayFilter}
          onChange={(e) => setActivePayFilter(e.target.value)}
        >
          <option value="">All Payments</option>
          <option value="unpaid">Unpaid</option>
          <option value="pay_at_location">Pay at Location</option>
          <option value="deposit_paid">Deposit Paid</option>
          <option value="partially_paid">Partially Paid</option>
          <option value="paid">Paid</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {visibleBookings.length === 0 ? (
        <EmptyState
          title="No bookings match your filters"
          description="Adjust the source tab, status filter, or search query, or add a new booking."
          actionLabel="Manual Booking"
          onAction={openManualModal}
        />
      ) : (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                {showQueue && !isHotelMode && <th>Queue</th>}
                <th>Reference</th>
                {showBranchColumn && <th>{isHotelMode ? 'Property' : 'Branch'}</th>}
                <th>{isHotelMode ? 'Guest' : (terminology.customerSingular || 'Customer')}</th>
                <th>{isHotelMode ? 'Room Type' : (terminology.serviceSingular || 'Service')}</th>
                {isHotelMode && <th>Room #</th>}
                <th>{showCheckInOut ? (terminology.bookingPlural?.toLowerCase().includes('rental') ? 'Pickup → Return' : 'Check-In → Out') : 'Schedule'}</th>
                {isHotelMode && <th>Nights</th>}
                {(showOccupancy || isHotelMode) && <th>Occupancy</th>}
                <th>Status</th>
                <th>Payment</th>
                <th className={common.numCol}>Total</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedBookings.map((b) => {
                const st = statusDisplay(b.status);
                const ps = paymentStatusDisplay(b.payment_status);
                const primaryAction = getPrimaryAction(b);
                const balance = Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0));
                const rawCf = b.custom_fields_json;
                const cf = !rawCf ? {} : typeof rawCf === 'object' ? rawCf : (() => { try { return JSON.parse(rawCf); } catch { return {}; } })();
                const adults = cf.adults ?? cf.guest_adults ?? b.party_size ?? null;
                const children = cf.children ?? cf.guest_children ?? 0;
                const itemsList = Array.isArray(b.items) ? b.items : [];
                const isGrouped = itemsList.length > 1;
                const isExpanded = Boolean(expandedIds[b.id]);
                const uniqueStaff = [...new Set(itemsList.map((i) => i.staff_name_snapshot).filter(Boolean))];
                const overnight = isOvernightRecord(b);
                const nightsNum = stayNightsOf(b);
                const assignedRooms = assignedRoomNamesOf(b);
                const hotelStatusLabel = overnight
                  ? b.status === 'checked_in'
                    ? 'In-house'
                    : b.status === 'completed'
                    ? 'Checked Out'
                    : st.label
                  : st.label;
                const colSpanCount =
                  8 +
                  (showQueue && !isHotelMode ? 1 : 0) +
                  (showOccupancy || isHotelMode ? 1 : 0) +
                  (isHotelMode ? 2 : 0) +
                  (showBranchColumn ? 1 : 0);
                return (
                  <React.Fragment key={b.id}>
                    <tr>
                      {showQueue && !isHotelMode && (
                        <td className={common.mono} style={{ fontWeight: 700 }}>
                          {b.queue_number || '—'}
                        </td>
                      )}
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {isGrouped && (
                            <button
                              type="button"
                              className={common.btnGhost}
                              style={{ padding: 2, minHeight: 22, minWidth: 22 }}
                              aria-label={isExpanded ? 'Collapse grouped items' : 'Expand grouped items'}
                              onClick={() => setExpandedIds((prev) => ({ ...prev, [b.id]: !prev[b.id] }))}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          )}
                          <div>
                            <div className={common.mono} style={{ fontWeight: 600 }}>{b.reference_code}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                              {bookingSourceDisplay(b.booking_source)}
                              {!showQueue && b.queue_number ? ` · Queue ${b.queue_number}` : ''}
                              {isGrouped ? ` · ${itemsList.length} visits` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      {showBranchColumn && (
                        <td>
                          <BranchBadge branchId={b.branch_id} branches={branches} />
                        </td>
                      )}
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {b.customer_first_name} {b.customer_last_name}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                          {b.customer_phone || b.customer_email}
                        </div>
                      </td>
                      <td style={{ maxWidth: 220 }}>
                        <div style={{ fontWeight: 500 }}>
                          {itemsList.map((i) => i.service_name_snapshot).join(', ') || '—'}
                        </div>
                        {!overnight && uniqueStaff.length > 0 && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                            {uniqueStaff.join(', ')}
                          </div>
                        )}
                      </td>
                      {isHotelMode && (
                        <td className={common.mono} style={{ fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>
                          {assignedRooms.length > 0 ? assignedRooms.join(', ') : (
                            <span style={{ color: 'var(--ub-warning)', fontWeight: 600 }}>Unassigned</span>
                          )}
                        </td>
                      )}
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div>{overnight && itemsList[0]?.checkin_date ? itemsList[0].checkin_date : formatDateTime(b.start_at, b.timezone)}</div>
                        {(showCheckInOut || overnight) && (itemsList[0]?.checkout_date || b.end_at) && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                            → {overnight && itemsList[0]?.checkout_date ? itemsList[0].checkout_date : formatDateTime(b.end_at, b.timezone)}
                          </div>
                        )}
                      </td>
                      {isHotelMode && (
                        <td className={common.mono} style={{ whiteSpace: 'nowrap' }}>
                          {nightsNum != null ? `${nightsNum} nt` : '—'}
                        </td>
                      )}
                      {(showOccupancy || isHotelMode) && (
                        <td style={{ fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>
                          {adults != null ? `${adults} adult${Number(adults) === 1 ? '' : 's'}${Number(children) > 0 ? `, ${children} ch` : ''}` : '—'}
                        </td>
                      )}
                      <td>
                        <span className={`${common.statusText} ${toneClass(st.tone)}`}>{hotelStatusLabel}</span>
                      </td>
                      <td>
                        <div className={`${common.statusText} ${toneClass(ps.tone)}`} style={{ fontSize: '0.8125rem' }}>
                          {ps.label}
                        </div>
                        {balance > 0 && !['cancelled', 'rejected'].includes(b.status) && (
                          <div className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>
                            Due {formatMoney(balance, b.currency)}
                          </div>
                        )}
                      </td>
                      <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                        {formatMoney(b.total_minor, b.currency)}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className={common.btnGhost}
                            style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.8125rem' }}
                            onClick={() => openDetailDrawer(b)}
                            title="View booking details"
                          >
                            <Eye size={14} />
                            Details
                          </button>
                          {primaryAction && (
                            <button
                              type="button"
                              className={primaryAction.className}
                              style={{ minHeight: 34, padding: '6px 12px', fontSize: '0.8125rem' }}
                              onClick={primaryAction.onClick}
                            >
                              {primaryAction.label}
                            </button>
                          )}
                          <ActionMenu ariaLabel={`More actions for ${b.reference_code}`} items={buildMenuItems(b)} />
                        </div>
                      </td>
                    </tr>
                    {isGrouped && isExpanded && (
                      <tr>
                        <td colSpan={colSpanCount} style={{ background: 'var(--ub-surface-subtle)', padding: '10px 18px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {itemsList.map((it, idx) => {
                              const ist = statusDisplay(it.visit_status || it.status || b.status);
                              return (
                                <div
                                  key={it.id || idx}
                                  style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'minmax(160px, 1.5fr) minmax(120px, 1fr) minmax(150px, 1fr) auto auto',
                                    gap: 10,
                                    alignItems: 'center',
                                    padding: '6px 10px',
                                    background: 'var(--ub-surface)',
                                    border: '1px solid var(--ub-border)',
                                    borderRadius: 'var(--ub-radius-sm)',
                                    fontSize: '0.8rem',
                                  }}
                                >
                                  <span style={{ fontWeight: 600 }}>Visit {idx + 1}: {it.service_name_snapshot}</span>
                                  <span style={{ color: 'var(--ub-text-muted)' }}>{it.staff_name_snapshot || 'Unassigned'}</span>
                                  <span style={{ color: 'var(--ub-text-muted)' }}>{it.start_at ? formatDateTime(it.start_at, b.timezone) : '—'}</span>
                                  <span className={`${common.statusText} ${toneClass(ist.tone)}`}>{ist.label}</span>
                                  <span className={common.mono} style={{ fontWeight: 600 }}>
                                    {formatMoney(it.line_total_minor ?? it.unit_price_minor ?? 0, b.currency)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, fontSize: '0.82rem', color: 'var(--ub-text-muted)' }}>
          <span>
            Showing {(Math.min(page, totalPages) - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, visibleBookings.length)} of {visibleBookings.length}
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

      {/* BOOKING DETAIL DRAWER (portaled with full theme preservation) */}
      <Drawer
        open={Boolean(activeDetail)}
        onClose={() => setDetailTarget(null)}
        size="lg"
        title={activeDetail ? `${activeDetail.customer_first_name || ''} ${activeDetail.customer_last_name || ''}`.trim() || 'Booking Details' : 'Booking Details'}
        subtitle={activeDetail ? `${activeDetail.reference_code} · ${bookingSourceDisplay(activeDetail.booking_source)}${activeDetail.queue_number ? ` · Queue ${activeDetail.queue_number}` : ''}` : ''}
      >
        {activeDetail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className={`${common.statusText} ${toneClass(statusDisplay(activeDetail.status).tone)}`}>
                    {statusDisplay(activeDetail.status).label}
                  </span>
                  <span aria-hidden="true" style={{ color: 'var(--ub-text-subtle)' }}>·</span>
                  <span className={`${common.statusText} ${toneClass(paymentStatusDisplay(activeDetail.payment_status).tone)}`}>
                    {paymentStatusDisplay(activeDetail.payment_status).label}
                  </span>
                  {activeDetail.queue_number && (
                    <>
                      <span aria-hidden="true" style={{ color: 'var(--ub-text-subtle)' }}>·</span>
                      <span className={common.mono} style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                        Queue {activeDetail.queue_number}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setDetailTarget(null)} aria-label="Close drawer" style={{ display: 'none' }}>
                <X size={18} />
              </button>
            </div>

            {/* Customer & Schedule */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, padding: 14, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-md)', fontSize: '0.875rem' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Schedule</div>
                <div style={{ fontWeight: 600 }}>{formatDateTime(activeDetail.start_at, activeDetail.timezone)}</div>
                {activeDetail.estimated_wait_minutes != null && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    <Clock size={12} /> Est. wait {activeDetail.estimated_wait_minutes} min
                  </div>
                )}
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Contact</div>
                <div style={{ fontWeight: 500, wordBreak: 'break-word' }}>{activeDetail.customer_email || '—'}</div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>{activeDetail.customer_phone || 'No phone'}</div>
              </div>
            </div>

            {/* Items */}
            <div>
              <h4 style={{ margin: '0 0 8px', fontSize: '0.875rem', fontWeight: 700 }}>Booked Services</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(activeDetail.items || []).map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      border: '1px solid var(--ub-border)',
                      borderRadius: 'var(--ub-radius-sm)',
                      fontSize: '0.875rem',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>{item.service_name_snapshot}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                        {item.duration_minutes} min
                        {item.staff_name_snapshot ? ` · ${item.staff_name_snapshot}` : ''}
                        {item.quantity > 1 ? ` · Qty ${item.quantity}` : ''}
                        {` · ${statusDisplay(item.status).label}`}
                      </div>
                      {Number(item.payment_allocation_minor || 0) > 0 && (
                        <div className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)', marginTop: 2 }}>
                          Allocated {formatMoney(item.payment_allocation_minor, activeDetail.currency)}
                          {Number(item.paid_allocation_minor || 0) > 0 ? ` · Paid ${formatMoney(item.paid_allocation_minor, activeDetail.currency)}` : ''}
                        </div>
                      )}
                      {(onUpdateItemStatus || (inventoryInstalled && onCompleteItemWithMaterials)) && !['cancelled', 'completed'].includes(item.status) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {onUpdateItemStatus && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem' }}
                                onClick={() => setConfirmAction({
                                  id: activeDetail.id,
                                  itemId: item.id,
                                  ref: activeDetail.reference_code,
                                  type: 'item_status',
                                  status: 'completed',
                                  tone: 'primary',
                                  title: `Mark "${item.service_name_snapshot}" as completed?`,
                                  message: `Updates this item inside booking ${activeDetail.reference_code}.`,
                                  confirmLabel: 'Complete Item',
                                })}
                              >
                                Complete Item
                              </button>
                            )}
                            {inventoryInstalled && onCompleteItemWithMaterials && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem' }}
                                onClick={() => {
                                  if (materialsItemId === item.id) {
                                    setMaterialsItemId(null);
                                  } else {
                                    setMaterialsItemId(item.id);
                                    setMaterialsRows([{ sku: '', quantity: '1', unit: 'unit' }]);
                                  }
                                }}
                              >
                                Complete w/ Materials
                              </button>
                            )}
                            {onUpdateItemStatus && (
                              <button
                                type="button"
                                className={common.btnGhost}
                                style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                                onClick={() => setConfirmAction({
                                  id: activeDetail.id,
                                  itemId: item.id,
                                  ref: activeDetail.reference_code,
                                  type: 'item_status',
                                  status: 'cancelled',
                                  tone: 'danger',
                                  title: `Cancel "${item.service_name_snapshot}"?`,
                                  message: `Cancels only this item inside booking ${activeDetail.reference_code} and releases its assigned slot.`,
                                  confirmLabel: 'Cancel Item',
                                })}
                              >
                                Cancel Item
                              </button>
                            )}
                          </div>
                          {inventoryInstalled && onCompleteItemWithMaterials && materialsItemId === item.id && (
                            <div
                              style={{
                                marginTop: 4,
                                padding: 10,
                                borderRadius: 'var(--ub-radius-sm)',
                                background: 'var(--ub-surface-subtle)',
                                borderWidth: 1,
                                borderStyle: 'solid',
                                borderColor: 'var(--ub-border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                              }}
                            >
                              <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>Materials Used (external inventory)</div>
                              {materialsRows.map((row, rIdx) => (
                                <div key={rIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 68px 72px auto', gap: 6 }}>
                                  <input
                                    className={common.input}
                                    style={{ minHeight: 30, fontSize: '0.75rem' }}
                                    placeholder="External SKU / item ref"
                                    value={row.sku}
                                    onChange={(e) => setMaterialsRows((prev) => prev.map((r, i) => i === rIdx ? { ...r, sku: e.target.value } : r))}
                                  />
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    className={common.input}
                                    style={{ minHeight: 30, fontSize: '0.75rem' }}
                                    value={row.quantity}
                                    onChange={(e) => setMaterialsRows((prev) => prev.map((r, i) => i === rIdx ? { ...r, quantity: e.target.value } : r))}
                                  />
                                  <input
                                    className={common.input}
                                    style={{ minHeight: 30, fontSize: '0.75rem' }}
                                    placeholder="unit"
                                    value={row.unit}
                                    onChange={(e) => setMaterialsRows((prev) => prev.map((r, i) => i === rIdx ? { ...r, unit: e.target.value } : r))}
                                  />
                                  <button
                                    type="button"
                                    className={common.btnGhost}
                                    style={{ minHeight: 30, padding: '2px 6px', fontSize: '0.75rem' }}
                                    onClick={() => setMaterialsRows((prev) => prev.length > 1 ? prev.filter((_, i) => i !== rIdx) : prev)}
                                    aria-label="Remove material row"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                                <button
                                  type="button"
                                  className={common.btnGhost}
                                  style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem' }}
                                  onClick={() => setMaterialsRows((prev) => [...prev, { sku: '', quantity: '1', unit: 'unit' }])}
                                >
                                  + Add Material
                                </button>
                                <button
                                  type="button"
                                  className={common.btnPrimary}
                                  style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.75rem' }}
                                  disabled={materialsBusy}
                                  onClick={async () => {
                                    setMaterialsBusy(true);
                                    try {
                                      const materials = materialsRows
                                        .filter((r) => r.sku.trim())
                                        .map((r) => ({ sku: r.sku.trim(), quantity: Number(r.quantity) || 1, unit: r.unit.trim() || 'unit' }));
                                      await onCompleteItemWithMaterials(activeDetail.id, item.id, { materials });
                                      setMaterialsItemId(null);
                                    } finally {
                                      setMaterialsBusy(false);
                                    }
                                  }}
                                >
                                  {materialsBusy ? 'Completing…' : 'Confirm & Record'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <span className={common.mono} style={{ fontWeight: 600 }}>
                      {formatMoney(item.line_total_minor ?? item.unit_price_minor, activeDetail.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Financial Summary */}
            <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 14 }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '0.875rem', fontWeight: 700 }}>Financial Breakdown</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Subtotal</span>
                  <span className={common.mono}>{formatMoney(activeDetail.subtotal_minor ?? activeDetail.total_minor, activeDetail.currency)}</span>
                </div>
                {Number(activeDetail.discount_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ub-success)' }}>
                    <span>Discount</span>
                    <span className={common.mono}>-{formatMoney(activeDetail.discount_minor, activeDetail.currency)}</span>
                  </div>
                )}
                {(activeDetail.fee_breakdown_json || []).map((f, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--ub-text-muted)' }}>{f.name}</span>
                    <span className={common.mono}>{formatMoney(f.amountMinor, activeDetail.currency)}</span>
                  </div>
                ))}
                {(!activeDetail.fee_breakdown_json || activeDetail.fee_breakdown_json.length === 0) && Number(activeDetail.fee_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--ub-text-muted)' }}>Fees</span>
                    <span className={common.mono}>{formatMoney(activeDetail.fee_minor, activeDetail.currency)}</span>
                  </div>
                )}
                {(activeDetail.tax_breakdown_json || []).map((t, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--ub-text-muted)' }}>
                      {t.name} ({(Number(t.rateBps || 0) / 100).toFixed(2).replace(/\.00$/, '')}%{t.mode === 'inclusive' ? ' incl.' : ''})
                    </span>
                    <span className={common.mono}>{formatMoney(t.amountMinor, activeDetail.currency)}</span>
                  </div>
                ))}
                {(!activeDetail.tax_breakdown_json || activeDetail.tax_breakdown_json.length === 0) && Number(activeDetail.tax_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--ub-text-muted)' }}>Tax</span>
                    <span className={common.mono}>{formatMoney(activeDetail.tax_minor, activeDetail.currency)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid var(--ub-border)', paddingTop: 8, marginTop: 4 }}>
                  <span>Total</span>
                  <span className={common.mono}>{formatMoney(activeDetail.total_minor, activeDetail.currency)}</span>
                </div>
                {Number(activeDetail.deposit_due_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                    <span style={{ color: 'var(--ub-text-muted)' }}>Deposit Required</span>
                    <span className={common.mono}>{formatMoney(activeDetail.deposit_due_minor, activeDetail.currency)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Amount Paid</span>
                  <span className={common.mono}>{formatMoney(activeDetail.paid_minor || 0, activeDetail.currency)}</span>
                </div>
                {Number(activeDetail.refunded_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                    <span>Refunded</span>
                    <span className={common.mono}>-{formatMoney(activeDetail.refunded_minor, activeDetail.currency)}</span>
                  </div>
                )}
                {Number(activeDetail.cancellation_fee_minor || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--ub-danger)' }}>
                    <span>Cancellation Fee</span>
                    <span className={common.mono}>{formatMoney(activeDetail.cancellation_fee_minor, activeDetail.currency)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: '0.875rem', paddingTop: 4 }}>
                  <span>Outstanding Balance</span>
                  <span className={common.mono}>
                    {formatMoney(Math.max(0, Number(activeDetail.total_minor || 0) - Number(activeDetail.paid_minor || 0)), activeDetail.currency)}
                  </span>
                </div>
              </div>
            </div>

            {activeDetail.customer_notes && (
              <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 14 }}>
                <h4 style={{ margin: '0 0 6px', fontSize: '0.875rem', fontWeight: 700 }}>Notes</h4>
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>{activeDetail.customer_notes}</p>
              </div>
            )}

            {/* Status Timeline */}
            {Array.isArray(activeDetail.statusHistory) && activeDetail.statusHistory.length > 0 && (
              <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 14 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: '0.875rem', fontWeight: 700 }}>Status Timeline</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {activeDetail.statusHistory.map((h, i) => (
                    <div key={h.id || i} style={{ fontSize: '0.8125rem', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <div>
                        <span style={{ fontWeight: 600 }}>{statusDisplay(h.to_status).label}</span>
                        {h.reason && <span style={{ color: 'var(--ub-text-muted)' }}> — {h.reason}</span>}
                      </div>
                      <span className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)', whiteSpace: 'nowrap' }}>
                        {formatDateTime(h.created_at, activeDetail.timezone)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Ledger & Change History */}
            {detailHistory && ((detailHistory.ledgerEntries || []).length > 0 || (detailHistory.changeHistory || []).length > 0) && (
              <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 14 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: '0.875rem', fontWeight: 700 }}>Ledger & Change Log</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(detailHistory.ledgerEntries || []).map((le) => (
                    <div key={`le-${le.id}`} style={{ fontSize: '0.8125rem', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <span>{String(le.entry_type || '').replace(/_/g, ' ')} {le.reason ? `— ${le.reason}` : ''}</span>
                      <span className={common.mono} style={{ color: le.direction === 'credit' ? 'var(--ub-success)' : 'var(--ub-text)' }}>
                        {le.direction === 'credit' ? '-' : '+'}{formatMoney(le.amount_minor, le.currency || activeDetail.currency)}
                      </span>
                    </div>
                  ))}
                  {(detailHistory.changeHistory || []).map((ch) => (
                    <div key={`ch-${ch.id}`} style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)' }}>
                      Modified ({ch.price_delta_minor >= 0 ? '+' : ''}{formatMoney(ch.price_delta_minor, activeDetail.currency)}) — {ch.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Drawer Actions */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto', paddingTop: 16, borderTop: '1px solid var(--ub-border)' }}>
              {getPrimaryAction(activeDetail) && (
                <button
                  type="button"
                  className={getPrimaryAction(activeDetail).className}
                  onClick={getPrimaryAction(activeDetail).onClick}
                >
                  {getPrimaryAction(activeDetail).label}
                </button>
              )}
              {onRecordPayment && !['cancelled', 'rejected'].includes(activeDetail.status) && (
                <button type="button" className={common.btnSecondary} onClick={() => openPaymentModal(activeDetail)}>
                  <CreditCard size={15} />
                  Record Payment
                </button>
              )}
              <button type="button" className={common.btnSecondary} onClick={() => setReceiptTarget(activeDetail)}>
                <Receipt size={15} />
                Receipt
              </button>
              {onReassign && ['pending', 'pending_approval', 'confirmed', 'waiting', 'checked_in'].includes(activeDetail.status) && (
                <button type="button" className={common.btnSecondary} onClick={() => openReassignModal(activeDetail)}>
                  Reassign
                </button>
              )}
              {onRefund && Number(activeDetail.paid_minor || 0) > 0 && (
                <button type="button" className={common.btnSecondary} onClick={() => openRefundModal(activeDetail)}>
                  Refund
                </button>
              )}
              {['pending', 'pending_approval', 'confirmed', 'waiting', 'checked_in'].includes(activeDetail.status) && (
                <button type="button" className={common.btnDanger} onClick={() => openCancelDialog(activeDetail)}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* MANUAL BOOKING MODAL */}
      {manualOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Create Manual Booking">
          <form
            className={common.modalPanel}
            style={{ maxWidth: 620 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const selectedBranch = branches.find((b) => String(b.id) === String(manualForm.branchId)) || branches[0] || null;
              const startIso = zonedDateTimeToIso(manualForm.startAt, selectedBranch?.timezone || 'UTC');
              const ok = await onCreateManual({
                branchId: Number(manualForm.branchId || selectedBranch?.id || 1),
                isWalkIn: false,
                allowOutsideHours: Boolean(manualForm.allowOutsideHours),
                bookingSource: manualForm.bookingSource,
                paymentMode: manualForm.paymentMode,
                items: [
                  {
                    serviceId: Number(manualForm.serviceId || services[0]?.id || 1),
                    staffId: manualForm.staffId ? Number(manualForm.staffId) : null,
                    startAt: startIso,
                  },
                ],
                customer: {
                  firstName: manualForm.firstName.trim(),
                  lastName: manualForm.lastName.trim(),
                  email: manualForm.email.trim(),
                  phone: manualForm.phone.trim(),
                  notes: manualForm.notes.trim(),
                  consentAccepted: true,
                },
              });
              if (ok !== false) setManualOpen(false);
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 className={common.title} style={{ fontSize: '1.25rem' }}>Create Manual Booking</h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
                  Schedule a future appointment on behalf of a customer (phone, reception, or staff entry).
                </p>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setManualOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-branch">Location</label>
                <select id="mb-branch" className={common.select} value={manualForm.branchId} onChange={(e) => setManualForm((p) => ({ ...p, branchId: e.target.value }))}>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-source">Booking Source</label>
                <select id="mb-source" className={common.select} value={manualForm.bookingSource} onChange={(e) => setManualForm((p) => ({ ...p, bookingSource: e.target.value }))}>
                  <option value="admin_manual">Admin Manual Entry</option>
                  <option value="receptionist">Receptionist Desk</option>
                  <option value="staff_created">Staff Created</option>
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-service">Service <span className={common.requiredMark}>*</span></label>
                <select id="mb-service" className={common.select} value={manualForm.serviceId} onChange={(e) => setManualForm((p) => ({ ...p, serviceId: e.target.value }))} required>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({formatMoney(s.price_minor, s.currency)})</option>)}
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-staff">Assigned Staff</label>
                <select id="mb-staff" className={common.select} value={manualForm.staffId} onChange={(e) => setManualForm((p) => ({ ...p, staffId: e.target.value }))}>
                  <option value="">Auto-assign available</option>
                  {staff.map((st) => <option key={st.id} value={st.id}>{st.display_name}</option>)}
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-start">
                  Date & Time ({(branches.find((b) => String(b.id) === String(manualForm.branchId)) || branches[0])?.timezone || 'UTC'}) <span className={common.requiredMark}>*</span>
                </label>
                <input id="mb-start" type="datetime-local" className={common.input} value={manualForm.startAt} onChange={(e) => setManualForm((p) => ({ ...p, startAt: e.target.value }))} required />
                <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                  {branchHoursSummary(branches.find((b) => String(b.id) === String(manualForm.branchId)) || branches[0], manualForm.startAt)}
                </span>
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(manualForm.allowOutsideHours)}
                    onChange={(e) => setManualForm((p) => ({ ...p, allowOutsideHours: e.target.checked }))}
                  />
                  Allow booking outside branch operating hours (admin override)
                </label>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-pay">Payment Preference</label>
                <select id="mb-pay" className={common.select} value={manualForm.paymentMode} onChange={(e) => setManualForm((p) => ({ ...p, paymentMode: e.target.value }))}>
                  <option value="pay_at_location">Cash / Pay at Location</option>
                  <option value="card_online">Card / Online Payment</option>
                  <option value="deposit">Deposit Due</option>
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-fn">First Name <span className={common.requiredMark}>*</span></label>
                <input id="mb-fn" className={common.input} placeholder="e.g., Priya" value={manualForm.firstName} onChange={(e) => setManualForm((p) => ({ ...p, firstName: e.target.value }))} required />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-ln">Last Name</label>
                <input id="mb-ln" className={common.input} placeholder="e.g., Sharma" value={manualForm.lastName} onChange={(e) => setManualForm((p) => ({ ...p, lastName: e.target.value }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-em">Email <span className={common.requiredMark}>*</span></label>
                <input id="mb-em" type="email" className={common.input} placeholder="name@example.com" value={manualForm.email} onChange={(e) => setManualForm((p) => ({ ...p, email: e.target.value }))} required />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="mb-ph">Phone</label>
                <input id="mb-ph" type="tel" className={common.input} placeholder="+1 555-0100" value={manualForm.phone} onChange={(e) => setManualForm((p) => ({ ...p, phone: e.target.value }))} />
              </div>
              <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                <label className={common.label} htmlFor="mb-notes">Notes (Optional)</label>
                <input id="mb-notes" className={common.input} placeholder="Customer requests or internal desk note..." value={manualForm.notes} onChange={(e) => setManualForm((p) => ({ ...p, notes: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setManualOpen(false)}>Cancel</button>
              <button type="submit" className={common.btnPrimary}>Create Booking</button>
            </div>
          </form>
        </div>
      )}

      {/* QUICK WALK-IN QUEUE MODAL (shared portal component) */}
      <Modal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="New Walk-in Guest"
        subtitle="Creates a new booking and assigns a sequential queue ticket (e.g., Q-001) — separate from checking in an existing booking."
        size="md"
      >
        <WalkInQuickForm
          branches={branches}
          defaultBranchId={branches[0]?.id || ''}
          services={services}
          staff={staff}
          resources={resources}
          canStaff={staff.length > 0}
          canResource={resources.length > 0}
          terms={terminology}
          currency={branches[0]?.currency || 'USD'}
          onCancel={() => setWalkInOpen(false)}
          onSubmit={async (payload, idemKey) => {
            const ok = await onCreateManual(payload, idemKey);
            if (ok !== false) setWalkInOpen(false);
            return ok;
          }}
        />
      </Modal>

      {/* RECORD PAYMENT MODAL (shared portal component with idempotency & overpayment guard) */}
      <CollectPaymentModal
        open={Boolean(paymentTarget)}
        booking={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        onSubmit={onRecordPayment}
      />

      {/* RECEIPT / INVOICE MODAL */}
      <ReceiptModal
        open={Boolean(receiptTarget)}
        booking={receiptTarget}
        onGetInvoice={onGetInvoice}
        onClose={() => setReceiptTarget(null)}
      />

      {/* REASSIGN / ASSIGN ROOM MODAL */}
      {reassignTarget && (() => {
        const isNightTarget = isOvernightRecord(reassignTarget);
        const scopedRooms = resources.filter((r) => Number(r.branch_id) === Number(reassignTarget.branch_id));
        return (
          <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={isNightTarget ? 'Assign Room' : 'Reassign Booking'}>
            <form
              className={common.modalPanel}
              onSubmit={async (e) => {
                e.preventDefault();
                await onReassign(reassignTarget.id, {
                  itemId: reassignTarget.items?.[0]?.id || null,
                  staffId: isNightTarget ? undefined : (reassignForm.staffId ? Number(reassignForm.staffId) : null),
                  resourceIds: reassignForm.resourceId ? [Number(reassignForm.resourceId)] : [],
                  reason: reassignForm.reason || (isNightTarget ? 'Room assigned by front desk' : 'Reassigned by admin'),
                });
                setReassignTarget(null);
              }}
            >
              <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 14 }}>
                {isNightTarget ? `Assign / Change Room — ${reassignTarget.reference_code}` : `Reassign ${reassignTarget.reference_code}`}
              </h3>
              <div className={adminStyles.formGrid}>
                {!isNightTarget && (
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="ra-staff">Staff Member</label>
                    <select id="ra-staff" className={common.select} value={reassignForm.staffId} onChange={(e) => setReassignForm((p) => ({ ...p, staffId: e.target.value }))}>
                      <option value="">Unassigned</option>
                      {staff.map((st) => <option key={st.id} value={st.id}>{st.display_name}</option>)}
                    </select>
                  </div>
                )}
                <div className={common.fieldGroup} style={isNightTarget ? { gridColumn: '1 / -1' } : undefined}>
                  <label className={common.label} htmlFor="ra-res">{isNightTarget ? 'Physical Room (scoped to property)' : 'Resource / Space'}</label>
                  <select id="ra-res" className={common.select} value={reassignForm.resourceId} onChange={(e) => setReassignForm((p) => ({ ...p, resourceId: e.target.value }))}>
                    <option value="">{isNightTarget ? 'Select room...' : 'None'}</option>
                    {scopedRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}{r.code ? ` (${r.code})` : ''}{r.housekeeping_status ? ` · ${r.housekeeping_status}` : ''}{r.status && r.status !== 'active' ? ` [${r.status}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                  <label className={common.label} htmlFor="ra-reason">Reason</label>
                  <input id="ra-reason" className={common.input} value={reassignForm.reason} onChange={(e) => setReassignForm((p) => ({ ...p, reason: e.target.value }))} placeholder={isNightTarget ? 'Guest room preference or upgrade...' : 'Staff schedule adjustment...'} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                <button type="button" className={common.btnSecondary} onClick={() => setReassignTarget(null)}>Cancel</button>
                <button type="submit" className={common.btnPrimary}>{isNightTarget ? 'Save Room Assignment' : 'Save Assignment'}</button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* REFUND MODAL */}
      {refundTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Record Refund">
          <form
            className={common.modalPanel}
            onSubmit={async (e) => {
              e.preventDefault();
              await onRefund(refundTarget.id, {
                amountMinor: Math.round(Number(refundForm.amountMajor || 0) * 100),
                reason: refundForm.reason || 'Admin refund recorded',
              });
              setRefundTarget(null);
            }}
          >
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 4 }}>
              Record Refund — {refundTarget.reference_code}
            </h3>
            <p style={{ margin: '0 0 10px', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
              Maximum refundable balance: {formatMoney(refundTarget.paid_minor || 0, refundTarget.currency)}
            </p>
            <p style={{ margin: '0 0 14px', fontSize: '0.75rem', color: 'var(--ub-warning)' }}>
              No live card gateway is connected. Recording a refund updates the booking ledger only — electronic refunds must be processed directly with your payment provider.
            </p>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="rf-amt">Amount ({refundTarget.currency || 'USD'}) <span className={common.requiredMark}>*</span></label>
                <input
                  id="rf-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={(Math.max(0, Number(refundTarget.paid_minor || 0)) / 100).toFixed(2)}
                  className={common.input}
                  value={refundForm.amountMajor}
                  onChange={(e) => setRefundForm((p) => ({ ...p, amountMajor: e.target.value }))}
                  required
                />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="rf-reason">Reason</label>
                <input id="rf-reason" className={common.input} value={refundForm.reason} onChange={(e) => setRefundForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Customer cancellation..." />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setRefundTarget(null)}>Cancel</button>
              <button type="submit" className={common.btnPrimary}>Record Refund</button>
            </div>
          </form>
        </div>
      )}

      {/* CANCELLATION PREVIEW MODAL */}
      {cancelTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Cancel Booking">
          <div className={common.modalPanel}>
            <h3 className={common.title} style={{ fontSize: '1.125rem', marginBottom: 4 }}>
              Cancel Booking {cancelTarget.reference_code}?
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
              Review the policy calculation before confirming cancellation.
            </p>
            {cancelLoading ? (
              <div className={common.skeleton} style={{ height: 110, marginBottom: 14 }} />
            ) : cancelPreview ? (
              <div style={{ padding: 14, background: 'var(--ub-surface-subtle)', borderRadius: 'var(--ub-radius-md)', fontSize: '0.875rem', display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Policy</span>
                  <span style={{ fontWeight: 600 }}>{cancelPreview.policyName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Original Total</span>
                  <span className={common.mono}>{formatMoney(cancelPreview.originalTotalMinor, cancelPreview.currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ub-text-muted)' }}>Amount Paid</span>
                  <span className={common.mono}>{formatMoney(cancelPreview.paidMinor, cancelPreview.currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: cancelPreview.isLateCancellation ? 'var(--ub-danger)' : 'var(--ub-text)' }}>
                  <span>Late Cancellation Fee ({cancelPreview.isLateCancellation ? `${(cancelPreview.lateCancelFeeBps / 100).toFixed(0)}%` : 'None'})</span>
                  <span className={common.mono}>{formatMoney(waiveCancelFee ? 0 : cancelPreview.calculatedFeeMinor, cancelPreview.currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid var(--ub-border)', paddingTop: 6 }}>
                  <span>Eligible Refund</span>
                  <span className={common.mono}>
                    {formatMoney(waiveCancelFee ? cancelPreview.paidMinor : cancelPreview.eligibleRefundMinor, cancelPreview.currency)}
                  </span>
                </div>
                {cancelPreview.calculatedFeeMinor > 0 && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: '0.8125rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={waiveCancelFee} onChange={(e) => setWaiveCancelFee(e.target.checked)} />
                    Waive late cancellation fee (admin override)
                  </label>
                )}
              </div>
            ) : null}

            <div className={common.fieldGroup} style={{ marginBottom: 16 }}>
              <label className={common.label} htmlFor="cancel-reason">Cancellation Reason (Optional)</label>
              <input id="cancel-reason" className={common.input} placeholder="Customer requested cancellation..." value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setCancelTarget(null)}>Keep Booking</button>
              <button
                type="button"
                className={common.btnDanger}
                onClick={async () => {
                  await onTransitionStatus(
                    cancelTarget.id,
                    'cancelled',
                    `${cancelReason || 'Cancelled by admin'}${waiveCancelFee ? ' (fee waived)' : ''}`
                  );
                  setCancelTarget(null);
                }}
              >
                Confirm Cancellation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHANGE BOOKING / PRICE DELTA MODAL */}
      {changeTarget && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label="Change booking services">
          <div className={common.modalPanel} style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className={common.title} style={{ fontSize: '1.15rem' }}>
                Change Booking · {changeTarget.reference_code}
              </h3>
              <button type="button" className={common.btnGhost} onClick={() => setChangeTarget(null)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, maxHeight: 220, overflowY: 'auto', marginBottom: 14 }}>
              {services.map((s) => {
                const checked = changeForm.serviceIds.includes(Number(s.id));
                return (
                  <label
                    key={s.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 10px',
                      border: `1px solid ${checked ? 'var(--ub-primary)' : 'var(--ub-border)'}`,
                      borderRadius: 'var(--ub-radius-sm)',
                      fontSize: '0.8125rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const id = Number(s.id);
                        setChangePreview(null);
                        setChangeForm((p) => ({
                          ...p,
                          serviceIds: p.serviceIds.includes(id) ? p.serviceIds.filter((x) => x !== id) : [...p.serviceIds, id],
                        }));
                      }}
                    />
                    <span>{s.name} ({formatMoney(s.price_minor, s.currency)})</span>
                  </label>
                );
              })}
            </div>
            <div className={adminStyles.formGrid} style={{ marginBottom: 14 }}>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="chg-tip">Tip ({changeTarget.currency})</label>
                <input
                  id="chg-tip"
                  type="number"
                  step="0.01"
                  min="0"
                  className={common.input}
                  value={changeForm.tipMajor}
                  onChange={(e) => {
                    setChangePreview(null);
                    setChangeForm((p) => ({ ...p, tipMajor: e.target.value }));
                  }}
                />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="chg-reason">Change Reason</label>
                <input
                  id="chg-reason"
                  className={common.input}
                  placeholder="Customer upgraded / added service"
                  value={changeForm.reason}
                  onChange={(e) => setChangeForm((p) => ({ ...p, reason: e.target.value }))}
                />
              </div>
            </div>
            {changePreview && (
              <div style={{ padding: 12, marginBottom: 14, border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)', fontSize: '0.875rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Previous Total</span>
                  <span className={common.mono}>{formatMoney(changePreview.previousTotalMinor, changePreview.currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>New Total</span>
                  <span className={common.mono}>{formatMoney(changePreview.newTotalMinor, changePreview.currency)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid var(--ub-border)', paddingTop: 6 }}>
                  <span>Price Delta</span>
                  <span className={common.mono}>
                    {changePreview.deltaMinor >= 0 ? '+' : ''}{formatMoney(changePreview.deltaMinor, changePreview.currency)}
                  </span>
                </div>
                {changePreview.additionalChargeDueMinor > 0 && (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                    Additional charge due: {formatMoney(changePreview.additionalChargeDueMinor, changePreview.currency)}
                  </div>
                )}
                {changePreview.creditOrRefundEligibleMinor > 0 && (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--ub-success)' }}>
                    Credit / refund eligible: {formatMoney(changePreview.creditOrRefundEligibleMinor, changePreview.currency)}
                  </div>
                )}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setChangeTarget(null)}>Close</button>
              <button
                type="button"
                className={common.btnSecondary}
                disabled={changeBusy || changeForm.serviceIds.length === 0}
                onClick={async () => {
                  setChangeBusy(true);
                  try {
                    const prev = await onPreviewBookingChange(changeTarget.id, {
                      items: changeForm.serviceIds.map((serviceId) => ({ serviceId })),
                      tipMinor: Math.round(Number(changeForm.tipMajor || 0) * 100),
                    });
                    setChangePreview(prev);
                  } finally {
                    setChangeBusy(false);
                  }
                }}
              >
                Preview Delta
              </button>
              <button
                type="button"
                className={common.btnPrimary}
                disabled={changeBusy || !changePreview}
                onClick={async () => {
                  setChangeBusy(true);
                  try {
                    await onCommitBookingChange(changeTarget.id, {
                      items: changeForm.serviceIds.map((serviceId) => ({ serviceId })),
                      tipMinor: Math.round(Number(changeForm.tipMajor || 0) * 100),
                      reason: changeForm.reason.trim() || 'Booking services updated',
                    });
                    setChangeTarget(null);
                  } finally {
                    setChangeBusy(false);
                  }
                }}
              >
                Apply Change
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || `Confirm ${statusDisplay(confirmAction?.status).label} for ${confirmAction?.ref || ''}?`}
        message={confirmAction?.message || 'This updates the booking status and records the change in the booking timeline.'}
        confirmLabel={confirmAction?.confirmLabel || 'Proceed'}
        tone={confirmAction?.tone || (confirmAction?.status === 'rejected' || confirmAction?.status === 'cancelled' ? 'danger' : 'primary')}
        onConfirm={async () => {
          if (confirmAction.type === 'item_status' && onUpdateItemStatus) {
            await onUpdateItemStatus(confirmAction.id, confirmAction.itemId, {
              status: confirmAction.status,
              reason: confirmAction.status === 'cancelled' ? 'Visit cancelled' : 'Visit completed',
            });
          } else if (confirmAction.type === 'approve' && onApprove) {
            await onApprove(confirmAction.id);
          } else if (confirmAction.status === 'rejected' && onReject) {
            await onReject(confirmAction.id);
          } else {
            await onTransitionStatus(confirmAction.id, confirmAction.status);
          }
          setConfirmAction(null);
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
