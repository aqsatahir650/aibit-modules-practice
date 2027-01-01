'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  CreditCard,
  Play,
  Receipt,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import {
  AssignBookingModal,
  CollectPaymentModal,
  ReceiptModal,
  WalkInQuickForm,
} from './FrontDeskModals.jsx';

const DRAFT_STORAGE_KEY = 'ub_pos_desk_drafts_v1';

const STEPS = [
  { id: 1, label: 'Source & Channel' },
  { id: 2, label: 'Customer' },
  { id: 3, label: 'Services' },
  { id: 4, label: 'Schedule' },
  { id: 5, label: 'Assignment' },
  { id: 6, label: 'Review & Confirm' },
];

function defaultDateTime() {
  const d = new Date(Date.now() + 86400000);
  d.setMinutes(0, 0, 0);
  if (d.getHours() < 9 || d.getHours() > 17) d.setHours(10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

function makePosIdemKey() {
  return `posbk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Centralized Front Desk & POS Operations Hub.
 *
 * Explicitly separates three distinct business operations:
 * 1. Check-in (Find & Check In) — locate an EXISTING booking, mark arrived,
 *    assign staff/resource, start service, complete service, collect payment,
 *    and issue receipt.
 * 2. Walk-in (New Walk-in) — create a NEW booking + queue ticket for a guest
 *    WITHOUT an existing appointment.
 * 3. POS Desk & Checkout — 6-step manual desk booking (phone/reception/on-demand)
 *    with draft hold/resume, duplicate-submission protection, immediate payment
 *    collection, and receipt issuance.
 */
export function AdminPosWorkspace({
  branches = [],
  activeBranchId = null,
  bookings = [],
  services = [],
  staff = [],
  resources = [],
  currency = 'USD',
  terminology = {},
  capabilities = {},
  features = {},
  permissions = null,
  onCreateBooking,
  onTransitionStatus = null,
  onReassign = null,
  onRecordPayment = null,
  onGetInvoice = null,
}) {
  const staffSingular = terminology.staffSingular || 'Provider';
  const resourceSingular = terminology.resourceSingular || 'Resource';
  const serviceSingular = terminology.serviceSingular || 'Service';
  const servicePlural = terminology.servicePlural || 'Services';
  const bookingSingular = terminology.bookingSingular || 'Booking';

  const canStaff = capabilities?.supportsStaffSelection !== false && features['staff-scheduling'] !== false;
  const canResource = capabilities?.supportsResourceSelection !== false && features['resource-management'] !== false;
  const canWalkIn = features['walk-in-booking'] !== false;
  const canManagePayments = !permissions || permissions.includes('*') || permissions.includes('booking:front_desk') || permissions.includes('booking:admin');

  // Default to Check-in tab so front desk sees arriving guests immediately,
  // while keeping New Walk-in and POS Desk one click away.
  const [mode, setMode] = useState('checkin'); // 'checkin' | 'walkin' | 'pos'

  // Search & filter for Find & Check In
  const [searchQuery, setSearchQuery] = useState('');
  const [queueFilter, setQueueFilter] = useState('active'); // 'active' | 'arriving' | 'in_service' | 'unpaid' | 'all'
  const [busyBookingId, setBusyBookingId] = useState(null);

  // Shared modals
  const [paymentBooking, setPaymentBooking] = useState(null);
  const [assignBooking, setAssignBooking] = useState(null);
  const [receiptBooking, setReceiptBooking] = useState(null);

  // Recent created booking banner (for immediate follow-up actions)
  const [lastCreatedBooking, setLastCreatedBooking] = useState(null);

  // 6-step POS Desk Booking state
  const [step, setStep] = useState(1);
  const [drafts, setDrafts] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successRef, setSuccessRef] = useState('');
  const posSavingRef = useRef(false);
  const posIdemKeyRef = useRef(makePosIdemKey());

  const [form, setForm] = useState({
    branchId: String(activeBranchId || branches[0]?.id || ''),
    bookingSource: 'receptionist',
    communicationChannel: 'phone',
    schedulingMode: 'together',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    notes: '',
    selectedServiceIds: services[0]?.id ? [Number(services[0].id)] : [],
    startAt: defaultDateTime(),
    staffId: '',
    resourceId: '',
    paymentMode: 'pay_at_location',
    couponCode: '',
    tipMajor: '0',
  });

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) setDrafts(JSON.parse(raw));
    } catch {
      // ignore storage failure
    }
  }, []);

  useEffect(() => {
    if (activeBranchId) {
      setForm((p) => ({ ...p, branchId: String(activeBranchId) }));
    }
  }, [activeBranchId]);

  const serviceById = useMemo(() => {
    const m = new Map();
    for (const s of services || []) m.set(Number(s.id), s);
    return m;
  }, [services]);

  const branchNameById = useMemo(() => {
    const m = new Map();
    for (const br of branches || []) m.set(Number(br.id), br.name);
    return m;
  }, [branches]);

  const getMissingAssignmentReason = (b) => {
    const missing = [];
    for (const it of b.items || []) {
      if (['cancelled', 'no_show', 'completed'].includes(it.status)) continue;
      const svc = serviceById.get(Number(it.service_id));
      const needsStaff = svc ? Boolean(svc.requires_staff && canStaff) : false;
      const needsRes = svc ? Boolean(svc.requires_resource && canResource) : false;
      if (needsStaff && !it.staff_id) missing.push(staffSingular.toLowerCase());
      if (needsRes && !(Array.isArray(it.resources) && it.resources.length > 0)) missing.push(resourceSingular.toLowerCase());
    }
    const uniq = [...new Set(missing)];
    return uniq.length ? `Assign ${uniq.join(' & ')} first` : '';
  };

  const hasUnpaidBalance = (b) => {
    if (['cancelled', 'rejected'].includes(b.status)) return false;
    const total = Number(b.total_minor || 0);
    return total > 0 && Number(b.paid_minor || 0) + Number(b.waived_fee_minor || 0) < total;
  };

  const filterCounts = useMemo(() => {
    const base = (bookings || []).filter((b) => !activeBranchId || Number(b.branch_id) === Number(activeBranchId));
    return {
      all: base.length,
      arriving: base.filter((b) => ['pending', 'pending_approval', 'confirmed', 'waiting'].includes(b.status)).length,
      checked_in: base.filter((b) => b.status === 'checked_in').length,
      waiting_assignment: base.filter((b) => !['cancelled', 'rejected', 'completed', 'no_show'].includes(b.status) && Boolean(getMissingAssignmentReason(b))).length,
      ready_to_start: base.filter((b) => b.status === 'checked_in' && !getMissingAssignmentReason(b)).length,
      in_service: base.filter((b) => b.status === 'in_progress').length,
      completed: base.filter((b) => b.status === 'completed').length,
      unpaid: base.filter((b) => hasUnpaidBalance(b)).length,
    };
  }, [bookings, activeBranchId, serviceById, canStaff, canResource]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (bookings || [])
      .filter((b) => {
        if (activeBranchId && Number(b.branch_id) !== Number(activeBranchId)) return false;
        const hasBalance = hasUnpaidBalance(b);
        if (queueFilter === 'active') {
          if (['cancelled', 'rejected'].includes(b.status)) return false;
          if (b.status === 'completed' && !hasBalance) return false;
        } else if (queueFilter === 'arriving') {
          if (!['pending', 'pending_approval', 'confirmed', 'waiting'].includes(b.status)) return false;
        } else if (queueFilter === 'checked_in') {
          if (b.status !== 'checked_in') return false;
        } else if (queueFilter === 'waiting_assignment') {
          if (['cancelled', 'rejected', 'completed', 'no_show'].includes(b.status) || !getMissingAssignmentReason(b)) return false;
        } else if (queueFilter === 'ready_to_start') {
          if (b.status !== 'checked_in' || getMissingAssignmentReason(b)) return false;
        } else if (queueFilter === 'in_service') {
          if (b.status !== 'in_progress') return false;
        } else if (queueFilter === 'completed') {
          if (b.status !== 'completed') return false;
        } else if (queueFilter === 'unpaid') {
          if (!hasBalance) return false;
        }
        if (!q) return true;
        const hay = [
          b.reference_code,
          b.queue_number,
          b.customer_first_name,
          b.customer_last_name,
          b.customer_email,
          b.customer_phone,
          ...(b.items || []).map((i) => i.service_name_snapshot),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 80);
  }, [bookings, activeBranchId, queueFilter, searchQuery, serviceById, canStaff, canResource]);

  const unpaidReadyCount = filterCounts.unpaid;

  const selectedServices = useMemo(
    () => services.filter((s) => form.selectedServiceIds.includes(Number(s.id))),
    [services, form.selectedServiceIds]
  );
  const estimatedSubtotal = useMemo(
    () => selectedServices.reduce((sum, s) => sum + Number(s.price_minor || 0), 0),
    [selectedServices]
  );
  const tipMinor = Math.max(0, Math.round(Number(form.tipMajor || 0) * 100));
  const requiresSingleBranch = !form.branchId;

  const runTransition = async (booking, nextStatus, reason) => {
    if (!onTransitionStatus) return;
    setBusyBookingId(booking.id);
    try {
      await onTransitionStatus(booking.id, nextStatus, reason);
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleWalkInSubmit = async (payload, idemKey) => {
    const res = await onCreateBooking(payload, idemKey);
    if (res?.booking) {
      setLastCreatedBooking(res.booking);
      setSuccessRef(res.booking.queue_number ? `${res.booking.reference_code} · Ticket ${res.booking.queue_number}` : res.booking.reference_code);
    }
    return res;
  };

  const toggleService = (sid) => {
    const id = Number(sid);
    setForm((p) => ({
      ...p,
      selectedServiceIds: p.selectedServiceIds.includes(id)
        ? p.selectedServiceIds.filter((x) => x !== id)
        : [...p.selectedServiceIds, id],
    }));
  };

  const holdDraft = () => {
    const entry = {
      id: `draft-${Date.now()}`,
      savedAt: new Date().toISOString(),
      label: form.firstName ? `${form.firstName} ${form.lastName}`.trim() : 'Untitled Draft',
      form,
    };
    const next = [entry, ...drafts].slice(0, 8);
    setDrafts(next);
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const resumeDraft = (entry) => {
    setForm(entry.form);
    setStep(1);
    setSuccessRef('');
    setMode('pos');
  };

  const deleteDraft = (id) => {
    const next = drafts.filter((d) => d.id !== id);
    setDrafts(next);
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const submitPosBooking = async () => {
    if (posSavingRef.current) return;
    if (requiresSingleBranch) {
      setError('Select a specific location in the header switcher or Step 1 before confirming.');
      return;
    }
    if (!form.firstName.trim() || !form.email.trim()) {
      setError('Customer first name and email are required.');
      setStep(2);
      return;
    }
    if (selectedServices.length === 0) {
      setError(`Select at least one ${serviceSingular.toLowerCase()}.`);
      setStep(3);
      return;
    }
    posSavingRef.current = true;
    setSubmitting(true);
    setError('');
    setSuccessRef('');
    try {
      const startMs = new Date(form.startAt).getTime();
      let cursor = startMs;
      const items = selectedServices.map((svc) => {
        const itemStart = new Date(cursor).toISOString();
        cursor += Number(svc.duration_minutes || 30) * 60000;
        return {
          serviceId: Number(svc.id),
          staffId: canStaff && form.staffId ? Number(form.staffId) : null,
          resourceIds: canResource && form.resourceId ? [Number(form.resourceId)] : [],
          startAt: itemStart,
        };
      });
      const res = await onCreateBooking(
        {
          branchId: Number(form.branchId),
          isWalkIn: false,
          bookingSource: form.bookingSource,
          communicationChannel: form.communicationChannel,
          schedulingMode: form.schedulingMode,
          paymentMode: form.paymentMode,
          couponCode: form.couponCode.trim() || undefined,
          tipMinor,
          items,
          customer: {
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            notes: form.notes.trim(),
            consentAccepted: true,
          },
        },
        posIdemKeyRef.current
      );
      posIdemKeyRef.current = makePosIdemKey();
      setSuccessRef(res?.booking?.reference_code || 'CONFIRMED');
      if (res?.booking) setLastCreatedBooking(res.booking);
      setStep(1);
      setForm((p) => ({ ...p, firstName: '', lastName: '', email: '', phone: '', notes: '', couponCode: '', tipMajor: '0' }));
    } catch (err) {
      setError(err.message);
    } finally {
      posSavingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Front Desk & POS</h2>
          <p className={common.subtitle}>
            Separate workflows for checking in existing {bookingSingular.toLowerCase()}s, creating walk-ins, and running desk checkout & receipts.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {mode === 'pos' && (
            <button type="button" className={common.btnSecondary} onClick={holdDraft}>
              <Bookmark size={15} />
              Hold Draft
            </button>
          )}
          {canWalkIn && mode !== 'walkin' && (
            <button type="button" className={common.btnPrimary} onClick={() => setMode('walkin')}>
              <UserPlus size={15} />
              New Walk-in
            </button>
          )}
        </div>
      </div>

      {/* Distinct operational mode tabs */}
      <div className={common.segmented} style={{ marginBottom: 18 }}>
        <button
          type="button"
          className={`${common.segmentBtn} ${mode === 'checkin' ? common.segmentBtnActive : ''}`}
          onClick={() => { setMode('checkin'); setError(''); }}
        >
          <UserCheck size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          Find & Check In
          {unpaidReadyCount > 0 ? ` (${unpaidReadyCount} due)` : ''}
        </button>
        {canWalkIn && (
          <button
            type="button"
            className={`${common.segmentBtn} ${mode === 'walkin' ? common.segmentBtnActive : ''}`}
            onClick={() => { setMode('walkin'); setError(''); }}
          >
            <UserPlus size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            New Walk-in
          </button>
        )}
        <button
          type="button"
          className={`${common.segmentBtn} ${mode === 'pos' ? common.segmentBtnActive : ''}`}
          onClick={() => { setMode('pos'); setError(''); }}
        >
          <CreditCard size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          POS Desk & Checkout
        </button>
      </div>

      {/* Recent creation banner with immediate one-click follow-up operations */}
      {lastCreatedBooking && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '12px 14px',
            marginBottom: 16,
            border: '1px solid var(--ub-success)',
            borderRadius: 'var(--ub-radius-md)',
            background: 'rgba(16, 185, 129, 0.06)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', fontWeight: 600, color: 'var(--ub-success)' }}>
            <Check size={16} />
            <span>
              Created {lastCreatedBooking.reference_code}
              {lastCreatedBooking.queue_number ? ` · Ticket ${lastCreatedBooking.queue_number}` : ''}
              {' · '}
              {`${lastCreatedBooking.customer_first_name || ''} ${lastCreatedBooking.customer_last_name || ''}`.trim()}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {onReassign && (canStaff || canResource) && (
              <button type="button" className={common.btnSecondary} style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => setAssignBooking(lastCreatedBooking)}>
                Assign {canStaff ? staffSingular : resourceSingular}
              </button>
            )}
            {onTransitionStatus && ['confirmed', 'pending', 'waiting'].includes(lastCreatedBooking.status) && (
              <button type="button" className={common.btnSecondary} style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => runTransition(lastCreatedBooking, 'checked_in', 'Arrived at front desk')}>
                Check In
              </button>
            )}
            {onRecordPayment && canManagePayments && (
              <button type="button" className={common.btnPrimary} style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => setPaymentBooking(lastCreatedBooking)}>
                <CreditCard size={13} /> Collect Payment
              </button>
            )}
            <button type="button" className={common.btnSecondary} style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => setReceiptBooking(lastCreatedBooking)}>
              <Receipt size={13} /> Receipt
            </button>
            <button type="button" className={common.btnGhost} style={{ minHeight: 32, padding: '4px 8px', fontSize: '0.78rem' }} onClick={() => setLastCreatedBooking(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* MODE 1: FIND & CHECK IN (EXISTING BOOKINGS) */}
      {mode === 'checkin' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 440 }}>
              <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }} />
              <input
                type="search"
                className={common.input}
                style={{ paddingLeft: 34 }}
                placeholder="Find booking by reference, ticket, name, email, or phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {[
                { id: 'all', label: `All (${filterCounts.all})` },
                { id: 'arriving', label: `Arriving (${filterCounts.arriving})` },
                { id: 'checked_in', label: `Checked In (${filterCounts.checked_in})` },
                { id: 'waiting_assignment', label: `Waiting Assign (${filterCounts.waiting_assignment})` },
                { id: 'ready_to_start', label: `Ready to Start (${filterCounts.ready_to_start})` },
                { id: 'in_service', label: `In Service (${filterCounts.in_service})` },
                { id: 'completed', label: `Completed (${filterCounts.completed})` },
                { id: 'unpaid', label: `Payment Due (${unpaidReadyCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={queueFilter === f.id ? common.btnPrimary : common.btnSecondary}
                  style={{ minHeight: 32, padding: '5px 10px', fontSize: '0.76rem' }}
                  onClick={() => setQueueFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className={common.tableWrap}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>Reference / Ticket</th>
                  <th>Customer</th>
                  <th>{serviceSingular}</th>
                  {!activeBranchId && branches.length > 1 && <th>Branch</th>}
                  <th>Time</th>
                  <th>Status</th>
                  <th className={common.numCol}>Balance</th>
                  <th>Desk Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.length === 0 ? (
                  <tr>
                    <td colSpan={!activeBranchId && branches.length > 1 ? 8 : 7} style={{ textAlign: 'center', color: 'var(--ub-text-muted)', padding: '28px 16px' }}>
                      No matching {bookingSingular.toLowerCase()}s found. Use <strong>New Walk-in</strong> if this guest does not have an existing reservation.
                    </td>
                  </tr>
                ) : (
                  filteredBookings.map((b) => {
                    const total = Number(b.total_minor || 0);
                    const paid = Number(b.paid_minor || 0);
                    const waived = Number(b.waived_fee_minor || 0);
                    const due = Math.max(0, total - paid - waived);
                    const isBusy = busyBookingId === b.id;
                    const primaryServiceName = (b.items || []).map((i) => i.service_name_snapshot).filter(Boolean).join(', ') || serviceSingular;
                    const stInfo = statusDisplay(b.status);
                    const canCheckIn = ['pending', 'pending_approval', 'confirmed', 'waiting'].includes(b.status);
                    const canStart = ['checked_in', 'waiting', 'confirmed'].includes(b.status);
                    const canComplete = ['in_progress', 'checked_in'].includes(b.status);
                    const canAssign = ['pending', 'pending_approval', 'confirmed', 'waiting', 'checked_in', 'in_progress'].includes(b.status);
                    const missingReason = getMissingAssignmentReason(b);

                    return (
                      <tr key={b.id}>
                        <td>
                          <div className={common.mono} style={{ fontWeight: 700, fontSize: '0.82rem' }}>{b.reference_code}</div>
                          {b.queue_number && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--ub-accent)', fontWeight: 600 }}>
                              Walk-in {b.queue_number}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{`${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim() || 'Guest'}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{b.customer_phone || b.customer_email}</div>
                        </td>
                        <td>
                          <div>{primaryServiceName}</div>
                          {(b.items?.[0]?.staff_name || b.items?.[0]?.resources?.[0]?.resource_name) ? (
                            <div style={{ fontSize: '0.74rem', color: 'var(--ub-text-subtle)' }}>
                              {[b.items[0].staff_name, b.items[0].resources?.[0]?.resource_name].filter(Boolean).join(' · ')}
                            </div>
                          ) : missingReason ? (
                            <div style={{ fontSize: '0.72rem', color: 'var(--ub-warning)', fontWeight: 600 }}>
                              {missingReason}
                            </div>
                          ) : null}
                        </td>
                        {!activeBranchId && branches.length > 1 && (
                          <td>
                            <BranchBadge name={branchNameById.get(Number(b.branch_id)) || `Branch #${b.branch_id}`} />
                          </td>
                        )}
                        <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                          {formatDateTime(b.start_at, b.timezone)}
                        </td>
                        <td>
                          <span className={common.statusText} style={{ color: stInfo.color || 'var(--ub-text)' }}>
                            {stInfo.label}
                          </span>
                        </td>
                        <td className={common.numCol}>
                          <div className={common.mono} style={{ fontWeight: 700, color: due > 0 ? 'var(--ub-warning)' : 'var(--ub-success)' }}>
                            {due > 0 ? formatMoney(due, b.currency || currency) : 'Paid'}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                            Total {formatMoney(total, b.currency || currency)}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {onTransitionStatus && canCheckIn && (
                              <button
                                type="button"
                                className={common.btnPrimary}
                                style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                                disabled={isBusy}
                                onClick={() => runTransition(b, 'checked_in', 'Checked in at front desk')}
                              >
                                <UserCheck size={13} /> Check In
                              </button>
                            )}
                            {onReassign && canAssign && (canStaff || canResource) && (
                              <button
                                type="button"
                                className={missingReason ? common.btnPrimary : common.btnSecondary}
                                style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                                disabled={isBusy}
                                onClick={() => setAssignBooking(b)}
                              >
                                Assign
                              </button>
                            )}
                            {onTransitionStatus && canStart && b.status === 'checked_in' && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                                disabled={isBusy || Boolean(missingReason)}
                                title={missingReason || 'Start service'}
                                onClick={() => runTransition(b, 'in_progress', 'Service started at desk')}
                              >
                                <Play size={12} /> Start
                              </button>
                            )}
                            {onTransitionStatus && canComplete && b.status === 'in_progress' && (
                              <button
                                type="button"
                                className={common.btnPrimary}
                                style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                                disabled={isBusy}
                                onClick={() => runTransition(b, 'completed', 'Service completed at desk')}
                              >
                                <CheckCircle2 size={13} /> Complete
                              </button>
                            )}
                            {onRecordPayment && canManagePayments && due > 0 && !['cancelled', 'rejected'].includes(b.status) && (
                              <button
                                type="button"
                                className={common.btnSecondary}
                                style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                                onClick={() => setPaymentBooking(b)}
                              >
                                <CreditCard size={13} /> Pay
                              </button>
                            )}
                            <button
                              type="button"
                              className={common.btnGhost}
                              style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.75rem' }}
                              onClick={() => setReceiptBooking(b)}
                              aria-label={`Issue receipt for ${b.reference_code}`}
                            >
                              <Receipt size={13} /> Receipt
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODE 2: NEW WALK-IN (CUSTOMER WITHOUT EXISTING BOOKING) */}
      {mode === 'walkin' && canWalkIn && (
        <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', padding: 20, background: 'var(--ub-surface)' }}>
          <div style={{ marginBottom: 16 }}>
            <h3 className={common.title} style={{ fontSize: '1.1rem', margin: 0 }}>New Walk-in Guest</h3>
            <p className={common.subtitle} style={{ marginTop: 3 }}>
              Creates a new booking with a sequential queue ticket (e.g., Q-001) for guests arriving without an appointment.
              For customers who already booked, switch to <strong>Find & Check In</strong>.
            </p>
          </div>
          <WalkInQuickForm
            branches={branches}
            defaultBranchId={activeBranchId ? String(activeBranchId) : String(branches[0]?.id || '')}
            services={services}
            staff={staff}
            resources={resources}
            canStaff={canStaff}
            canResource={canResource}
            terms={terminology}
            currency={currency}
            submitLabel="Add Walk-in & Issue Ticket"
            onSubmit={handleWalkInSubmit}
          />
        </div>
      )}

      {/* MODE 3: POS DESK & CHECKOUT (6-STEP MANUAL BOOKING WIZARD) */}
      {mode === 'pos' && (
        <>
          {drafts.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16, paddingBottom: 14, borderBottom: '1px solid var(--ub-border)' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ub-text-subtle)', alignSelf: 'center' }}>
                Held Drafts:
              </span>
              {drafts.map((d) => (
                <div
                  key={d.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 8px',
                    border: '1px solid var(--ub-border)',
                    borderRadius: 'var(--ub-radius-sm)',
                    fontSize: '0.8125rem',
                    background: 'var(--ub-surface)',
                  }}
                >
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600, color: 'var(--ub-text)' }}
                    onClick={() => resumeDraft(d)}
                  >
                    {d.label}
                  </button>
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ub-text-subtle)' }}
                    aria-label={`Delete draft ${d.label}`}
                    onClick={() => deleteDraft(d.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {successRef && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', marginBottom: 16, border: '1px solid var(--ub-success)', borderRadius: 'var(--ub-radius-sm)', color: 'var(--ub-success)', fontSize: '0.875rem', fontWeight: 600 }}>
              <Check size={16} />
              Booking created successfully · Reference {successRef}
            </div>
          )}
          {error && (
            <div style={{ padding: '10px 14px', marginBottom: 16, border: '1px solid var(--ub-danger)', borderRadius: 'var(--ub-radius-sm)', color: 'var(--ub-danger)', fontSize: '0.875rem' }}>
              {error}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 6, marginBottom: 20 }}>
            {STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  border: `1px solid ${step === s.id ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                  borderRadius: 'var(--ub-radius-sm)',
                  background: step === s.id ? 'var(--ub-surface)' : 'transparent',
                  cursor: 'pointer',
                }}
              >
                <div className={common.mono} style={{ fontSize: '0.7rem', color: step === s.id ? 'var(--ub-accent)' : 'var(--ub-text-subtle)' }}>
                  {s.id}
                </div>
                <div style={{ fontSize: '0.8125rem', fontWeight: step === s.id ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {s.label}
                </div>
              </button>
            ))}
          </div>

          <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', padding: 20, background: 'var(--ub-surface)' }}>
            {step === 1 && (
              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-branch">Location <span className={common.requiredMark}>*</span></label>
                  <select id="pos-branch" className={common.select} value={form.branchId} onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}>
                    <option value="">Select location...</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-source">Booking Source</label>
                  <select id="pos-source" className={common.select} value={form.bookingSource} onChange={(e) => setForm((p) => ({ ...p, bookingSource: e.target.value }))}>
                    <option value="receptionist">Receptionist Desk</option>
                    <option value="admin_manual">Admin Manual Entry</option>
                    <option value="staff_created">Staff Created</option>
                    <option value="on_demand">On-Demand Dispatch</option>
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-channel">Communication Channel</label>
                  <select id="pos-channel" className={common.select} value={form.communicationChannel} onChange={(e) => setForm((p) => ({ ...p, communicationChannel: e.target.value }))}>
                    <option value="phone">Phone Call</option>
                    <option value="in_person">In Person</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="social">Social Message</option>
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-mode">Multi-{serviceSingular} Mode</label>
                  <select id="pos-mode" className={common.select} value={form.schedulingMode} onChange={(e) => setForm((p) => ({ ...p, schedulingMode: e.target.value }))}>
                    <option value="together">Together (Back-to-Back)</option>
                    <option value="independent">Independent Slots</option>
                    <option value="multi_day">Multi-Day Schedule</option>
                  </select>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-fn">First Name <span className={common.requiredMark}>*</span></label>
                  <input id="pos-fn" className={common.input} value={form.firstName} onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))} required />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-ln">Last Name</label>
                  <input id="pos-ln" className={common.input} value={form.lastName} onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-em">Email <span className={common.requiredMark}>*</span></label>
                  <input id="pos-em" type="email" className={common.input} value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} required />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-ph">Phone</label>
                  <input id="pos-ph" type="tel" className={common.input} value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
                </div>
                <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                  <label className={common.label} htmlFor="pos-notes">Intake / Desk Notes</label>
                  <textarea id="pos-notes" rows={2} className={common.textarea} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
                </div>
              </div>
            )}

            {step === 3 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                {services.filter((s) => s.status !== 'archived').map((s) => {
                  const checked = form.selectedServiceIds.includes(Number(s.id));
                  return (
                    <label
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: 12,
                        border: `1px solid ${checked ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                        borderRadius: 'var(--ub-radius-sm)',
                        cursor: 'pointer',
                      }}
                    >
                      <input type="checkbox" checked={checked} onChange={() => toggleService(s.id)} style={{ marginTop: 2 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{s.name}</div>
                        <div className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                          {s.duration_minutes} min · {formatMoney(s.price_minor, s.currency || currency)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {step === 4 && (
              <div className={adminStyles.formGrid}>
                <div className={common.fieldGroup}>
                  <label className={common.label} htmlFor="pos-start">Start Date & Time <span className={common.requiredMark}>*</span></label>
                  <input id="pos-start" type="datetime-local" className={common.input} value={form.startAt} onChange={(e) => setForm((p) => ({ ...p, startAt: e.target.value }))} />
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label}>Total Duration</label>
                  <div className={common.mono} style={{ fontSize: '1.1rem', fontWeight: 700, paddingTop: 8 }}>
                    {selectedServices.reduce((s, x) => s + Number(x.duration_minutes || 30), 0)} minutes
                  </div>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className={adminStyles.formGrid}>
                {canStaff && (
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pos-staff">Assigned {staffSingular}</label>
                    <select id="pos-staff" className={common.select} value={form.staffId} onChange={(e) => setForm((p) => ({ ...p, staffId: e.target.value }))}>
                      <option value="">Auto-assign available</option>
                      {staff.filter((s) => s.is_active !== 0).map((st) => <option key={st.id} value={st.id}>{st.display_name}</option>)}
                    </select>
                  </div>
                )}
                {canResource && (
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pos-res">Assigned {resourceSingular}</label>
                    <select id="pos-res" className={common.select} value={form.resourceId} onChange={(e) => setForm((p) => ({ ...p, resourceId: e.target.value }))}>
                      <option value="">Auto-assign or none required</option>
                      {resources.filter((r) => r.status !== 'inactive').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}

            {step === 6 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pos-pay">Payment Mode</label>
                    <select id="pos-pay" className={common.select} value={form.paymentMode} onChange={(e) => setForm((p) => ({ ...p, paymentMode: e.target.value }))}>
                      <option value="pay_at_location">Cash / Pay at Location</option>
                      <option value="card_online">Card / Online Payment</option>
                      <option value="deposit">Deposit Due</option>
                    </select>
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pos-coupon">Promo / Coupon Code</label>
                    <input id="pos-coupon" className={common.input} placeholder="Optional code" value={form.couponCode} onChange={(e) => setForm((p) => ({ ...p, couponCode: e.target.value }))} />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label} htmlFor="pos-tip">Optional Tip ({currency})</label>
                    <input id="pos-tip" type="number" step="0.01" min="0" className={common.input} value={form.tipMajor} onChange={(e) => setForm((p) => ({ ...p, tipMajor: e.target.value }))} />
                  </div>
                </div>
                <div style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 12, fontSize: '0.875rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div><strong>Customer:</strong> {form.firstName} {form.lastName} · {form.email}</div>
                  <div><strong>Source:</strong> {form.bookingSource} · Channel: {form.communicationChannel}</div>
                  <div><strong>{servicePlural}:</strong> {selectedServices.map((s) => s.name).join(', ') || 'None selected'}</div>
                  <div className={common.mono} style={{ fontWeight: 700, marginTop: 6 }}>
                    Estimated Total (before taxes/fees): {formatMoney(estimatedSubtotal + tipMinor, currency)}
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 22, paddingTop: 14, borderTop: '1px solid var(--ub-border)' }}>
              <button
                type="button"
                className={common.btnSecondary}
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={15} />
                Previous
              </button>
              {step < 6 ? (
                <button type="button" className={common.btnPrimary} onClick={() => setStep((s) => Math.min(6, s + 1))}>
                  Next Step
                  <ArrowRight size={15} />
                </button>
              ) : (
                <button type="button" className={common.btnPrimary} disabled={submitting} onClick={submitPosBooking}>
                  <Check size={15} />
                  {submitting ? 'Confirming...' : 'Confirm Desk Booking'}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Shared Modals (rendered in document.body portals above everything) */}
      <CollectPaymentModal
        open={Boolean(paymentBooking)}
        booking={paymentBooking}
        onClose={() => setPaymentBooking(null)}
        onSubmit={async (bookingId, payload, idemKey) => {
          await onRecordPayment(bookingId, payload, idemKey);
          setLastCreatedBooking((prev) =>
            prev && Number(prev.id) === Number(bookingId)
              ? { ...prev, paid_minor: Number(prev.paid_minor || 0) + Number(payload.amountMinor || 0) }
              : prev
          );
        }}
      />

      <AssignBookingModal
        open={Boolean(assignBooking)}
        booking={assignBooking}
        staff={staff}
        resources={resources}
        canStaff={canStaff}
        canResource={canResource}
        terms={terminology}
        onClose={() => setAssignBooking(null)}
        onSubmit={async (bookingId, payload) => {
          await onReassign(bookingId, payload);
        }}
      />

      <ReceiptModal
        open={Boolean(receiptBooking)}
        booking={receiptBooking}
        onGetInvoice={onGetInvoice}
        onClose={() => setReceiptBooking(null)}
      />
    </div>
  );
}
