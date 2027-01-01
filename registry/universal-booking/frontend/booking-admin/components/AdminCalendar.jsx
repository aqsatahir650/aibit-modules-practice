'use client';

import React, { useMemo, useState } from 'react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';

const BLOCK_CATEGORIES = [
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'renovation', label: 'Renovation' },
  { id: 'deep_cleaning', label: 'Deep cleaning' },
  { id: 'out_of_order', label: 'Out of order' },
  { id: 'group_allocation', label: 'Group allocation' },
  { id: 'owner_use', label: 'Owner use' },
  { id: 'other', label: 'Other' },
];

const HOUSEKEEPING_STATES = [
  { id: 'clean', label: 'Clean', bg: 'rgba(22, 163, 74, 0.14)', color: '#15803d' },
  { id: 'dirty', label: 'Dirty', bg: 'rgba(217, 119, 6, 0.16)', color: '#b45309' },
  { id: 'inspecting', label: 'Inspecting', bg: 'rgba(37, 99, 235, 0.14)', color: '#1d4ed8' },
  { id: 'out_of_order', label: 'Out of Order', bg: 'rgba(220, 38, 38, 0.14)', color: '#b91c1c' },
];

function addDaysIso(dateStr, delta) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function bookingDateRange(b) {
  const firstNight = (b.items || []).find((it) => it.checkin_date && it.checkout_date);
  if (firstNight) return { start: firstNight.checkin_date, end: firstNight.checkout_date, isNight: true };
  const s = b.start_at ? String(b.start_at).slice(0, 10) : '';
  const e = b.end_at ? String(b.end_at).slice(0, 10) : s;
  return { start: s, end: e > s ? e : addDaysIso(s, 1), isNight: false };
}

function blockCoversDay(bl, dayStr) {
  const start = String(bl.start_at || '').slice(0, 10);
  const endRaw = String(bl.end_at || '').slice(0, 10);
  if (!start) return false;
  if (!endRaw || endRaw <= start) return dayStr === start;
  return dayStr >= start && dayStr < endRaw;
}

function bookingCoversDay(b, dayStr) {
  const { start, end } = bookingDateRange(b);
  if (!start) return false;
  return dayStr >= start && dayStr < end;
}

function roomIdsOfBooking(b) {
  const set = new Set();
  for (const it of b.items || []) {
    if (it.resource_id) set.add(Number(it.resource_id));
    if (Array.isArray(it.resource_ids)) it.resource_ids.forEach((id) => set.add(Number(id)));
    if (Array.isArray(it.resources)) it.resources.forEach((r) => set.add(Number(r.resource_id || r.id)));
  }
  return set;
}

function hkStyle(status) {
  return HOUSEKEEPING_STATES.find((h) => h.id === status) || HOUSEKEEPING_STATES[0];
}

export function AdminCalendar({
  bookings = [],
  branches = [],
  services = [],
  staff = [],
  resources = [],
  blocks = [],
  defaultView = 'week',
  isHotelMode: isHotelModeProp = false,
  title = 'Booking Calendar',
  subtitle = 'Inspect daily, weekly, monthly, or agenda schedules and manage availability blocks.',
  terminology = {},
  onCreateBlock,
  onUpdateBlock = null,
  onDeleteBlock,
  onUpdateHousekeeping = null,
  onSelectBooking,
  onRescheduleBooking,
  onExportIcs,
}) {
  const isHotelMode = Boolean(
    isHotelModeProp ||
      (defaultView === 'by_resource' && String(terminology.resourceSingular || '').toLowerCase().includes('room'))
  );

  const [view, setView] = useState(isHotelMode ? 'by_resource' : (defaultView || 'week'));
  React.useEffect(() => {
    if (isHotelMode) {
      setView((prev) => (prev === 'by_staff' ? 'by_resource' : prev));
    } else if (defaultView) {
      setView(defaultView);
    }
  }, [defaultView, isHotelMode]);

  const [focusDate, setFocusDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [hotelRangeDays, setHotelRangeDays] = useState(14);
  const [branchFilter, setBranchFilter] = useState('');
  const [roomTypeFilter, setRoomTypeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState(''); // '' | available | occupied | blocked | dirty | out_of_order
  const [staffFilter, setStaffFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [draggingBooking, setDraggingBooking] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [blockOpen, setBlockOpen] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState(null);
  const [blockError, setBlockError] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockForm, setBlockForm] = useState(() => ({
    branch_id: branches[0]?.id || '',
    target_type: isHotelMode ? 'resource' : 'staff',
    target_id: isHotelMode ? (resources[0]?.id || '') : (staff[0]?.id || ''),
    room_type_id: services[0]?.id || '',
    quantity: 1,
    category: 'maintenance',
    start_at: `${todayIso}T14:00`,
    end_at: `${addDaysIso(todayIso, isHotelMode ? 2 : 0)}T${isHotelMode ? '11:00' : '15:00'}`,
    reason: isHotelMode ? 'Scheduled room maintenance' : 'Maintenance / Reserved Block',
    notes: '',
  }));

  const roomTypeOptions = useMemo(
    () => (services || []).filter((s) => !isHotelMode || s.booking_mode === 'overnight' || true),
    [services, isHotelMode]
  );

  const scopedRooms = useMemo(() => {
    return (resources || []).filter((r) => {
      if (branchFilter && Number(r.branch_id) !== Number(branchFilter)) return false;
      if (roomFilter && Number(r.id) !== Number(roomFilter)) return false;
      if (roomTypeFilter) {
        const linkedIds = Array.isArray(r.service_ids) ? r.service_ids.map(Number) : [];
        const targetSvc = services.find((s) => Number(s.id) === Number(roomTypeFilter));
        const svcResIds = Array.isArray(targetSvc?.resource_ids) ? targetSvc.resource_ids.map(Number) : [];
        const matchesLink =
          (linkedIds.length > 0 && linkedIds.includes(Number(roomTypeFilter))) ||
          (svcResIds.length > 0 && svcResIds.includes(Number(r.id))) ||
          String(r.resource_type || '').toLowerCase() === String(targetSvc?.name || '').toLowerCase();
        if (!matchesLink && (linkedIds.length > 0 || svcResIds.length > 0)) return false;
      }
      return true;
    });
  }, [resources, branchFilter, roomFilter, roomTypeFilter, services]);

  const filteredBookings = useMemo(
    () =>
      bookings.filter((b) => {
        if (branchFilter && Number(b.branch_id) !== Number(branchFilter)) return false;
        if (statusFilter && b.status !== statusFilter) return false;
        if (!isHotelMode && staffFilter && !(b.items || []).some((i) => Number(i.staff_id) === Number(staffFilter))) {
          return false;
        }
        return true;
      }),
    [bookings, branchFilter, statusFilter, staffFilter, isHotelMode]
  );

  const filteredBlocks = useMemo(
    () =>
      blocks.filter((bl) => {
        if (branchFilter && Number(bl.branch_id) !== Number(branchFilter)) return false;
        return true;
      }),
    [blocks, branchFilter]
  );

  const daysToShow = useMemo(() => {
    const base = new Date(`${focusDate}T12:00:00Z`);
    if (view === 'day') return [focusDate];
    if (isHotelMode && view === 'by_resource') {
      return Array.from({ length: hotelRangeDays }, (_, i) => addDaysIso(focusDate, i));
    }
    if (view === 'week') {
      const dow = base.getUTCDay();
      const list = [];
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(base.getTime() + (i - dow) * 86400000);
        list.push(d.toISOString().slice(0, 10));
      }
      return list;
    }
    if (view === 'month') {
      const year = base.getUTCFullYear();
      const month = base.getUTCMonth();
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      return Array.from({ length: daysInMonth }, (_, i) =>
        new Date(Date.UTC(year, month, i + 1)).toISOString().slice(0, 10)
      );
    }
    return [];
  }, [focusDate, view, isHotelMode, hotelRangeDays]);

  const openNewBlockForm = (prefill = {}) => {
    setEditingBlockId(null);
    setBlockError('');
    const defaultBranchId = prefill.branch_id || branchFilter || branches[0]?.id || '';
    const branchRooms = resources.filter((r) => !defaultBranchId || Number(r.branch_id) === Number(defaultBranchId));
    setBlockForm({
      branch_id: defaultBranchId,
      target_type: prefill.target_type || (isHotelMode ? 'resource' : 'staff'),
      target_id: prefill.target_id || (isHotelMode ? (branchRooms[0]?.id || '') : (staff[0]?.id || '')),
      room_type_id: services[0]?.id || '',
      quantity: 1,
      category: 'maintenance',
      start_at: prefill.start_at || `${focusDate}T14:00`,
      end_at: prefill.end_at || `${addDaysIso(focusDate, isHotelMode ? 2 : 0)}T${isHotelMode ? '11:00' : '15:00'}`,
      reason: isHotelMode ? 'Scheduled room maintenance' : 'Maintenance / Reserved Block',
      notes: '',
    });
    setBlockOpen(true);
  };

  const openEditBlockForm = (bl) => {
    setEditingBlockId(bl.id);
    setBlockError('');
    const toLocalInput = (v) => {
      if (!v) return `${focusDate}T14:00`;
      const s = String(v);
      return s.length >= 16 ? s.slice(0, 16).replace(' ', 'T') : `${s.slice(0, 10)}T12:00`;
    };
    setBlockForm({
      branch_id: bl.branch_id || branches[0]?.id || '',
      target_type: bl.target_type || 'resource',
      target_id: bl.target_id || '',
      room_type_id: bl.room_type_id || services[0]?.id || '',
      quantity: bl.block_quantity || 1,
      category: bl.category || 'other',
      start_at: toLocalInput(bl.start_at),
      end_at: toLocalInput(bl.end_at),
      reason: bl.reason || '',
      notes: bl.notes || '',
    });
    setBlockOpen(true);
  };

  const viewTabs = isHotelMode
    ? [
        { id: 'by_resource', label: 'By Room' },
        { id: 'week', label: 'Week' },
        { id: 'month', label: 'Month' },
        { id: 'agenda', label: 'Stay List' },
      ]
    : [
        { id: 'day', label: 'Day' },
        { id: 'week', label: 'Week' },
        { id: 'month', label: 'Month' },
        { id: 'agenda', label: 'Agenda' },
        { id: 'by_staff', label: `By ${terminology.staffSingular || 'Staff'}` },
        { id: 'by_resource', label: `By ${terminology.resourceSingular || 'Resource'}` },
      ];

  const hotelRoomsForGrid = useMemo(() => {
    if (!isHotelMode || !availabilityFilter) return scopedRooms;
    return scopedRooms.filter((room) => {
      const hk = room.housekeeping_status || 'clean';
      const isOutOfOrder = ['maintenance', 'out_of_order'].includes(String(room.status || '').toLowerCase()) || hk === 'out_of_order';
      const hasBookingInRange = filteredBookings.some(
        (b) =>
          !['cancelled', 'rejected', 'no_show'].includes(b.status) &&
          roomIdsOfBooking(b).has(Number(room.id)) &&
          daysToShow.some((d) => bookingCoversDay(b, d))
      );
      const hasBlockInRange = filteredBlocks.some(
        (bl) =>
          ((bl.target_type === 'resource' && Number(bl.target_id) === Number(room.id)) ||
            (bl.target_type === 'branch' && Number(bl.branch_id) === Number(room.branch_id))) &&
          daysToShow.some((d) => blockCoversDay(bl, d))
      );
      if (availabilityFilter === 'available') return !hasBookingInRange && !hasBlockInRange && !isOutOfOrder;
      if (availabilityFilter === 'occupied') return hasBookingInRange;
      if (availabilityFilter === 'blocked') return hasBlockInRange;
      if (availabilityFilter === 'dirty') return hk === 'dirty' || hk === 'inspecting';
      if (availabilityFilter === 'out_of_order') return isOutOfOrder;
      return true;
    });
  }, [isHotelMode, availabilityFilter, scopedRooms, filteredBookings, filteredBlocks, daysToShow]);

  const branchRoomsForBlockForm = useMemo(
    () => resources.filter((r) => !blockForm.branch_id || Number(r.branch_id) === Number(blockForm.branch_id)),
    [resources, blockForm.branch_id]
  );

  return (
    <div>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>{title}</h2>
          <p className={common.subtitle}>{subtitle}</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <div className={common.segmented}>
            {viewTabs.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`${common.segmentBtn} ${view === v.id ? common.segmentBtnActive : ''}`}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
          {onExportIcs && (
            <button
              type="button"
              className={common.btnSecondary}
              onClick={() => onExportIcs({ branchId: branchFilter || undefined, staffId: staffFilter || undefined })}
            >
              Export .ics
            </button>
          )}
          <button
            type="button"
            className={common.btnPrimary}
            onClick={() => (blockOpen ? setBlockOpen(false) : openNewBlockForm())}
          >
            {blockOpen ? 'Close Block Form' : isHotelMode ? 'Block Room / Inventory' : 'Add Availability Block'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14, alignItems: 'center' }}>
        <input
          type="date"
          className={common.input}
          style={{ width: 165 }}
          value={focusDate}
          onChange={(e) => setFocusDate(e.target.value)}
        />
        {isHotelMode && view === 'by_resource' && (
          <select
            className={common.select}
            style={{ width: 135 }}
            value={hotelRangeDays}
            onChange={(e) => setHotelRangeDays(Number(e.target.value))}
          >
            <option value={7}>7-Day Grid</option>
            <option value={14}>14-Day Grid</option>
            <option value={30}>30-Day Grid</option>
          </select>
        )}
        <select className={common.select} style={{ width: 175 }} value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
          <option value="">{isHotelMode ? 'All Properties' : 'All Locations'}</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        {isHotelMode ? (
          <>
            <select className={common.select} style={{ width: 180 }} value={roomTypeFilter} onChange={(e) => setRoomTypeFilter(e.target.value)}>
              <option value="">All Room Types</option>
              {roomTypeOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className={common.select} style={{ width: 165 }} value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
              <option value="">All Rooms</option>
              {resources
                .filter((r) => !branchFilter || Number(r.branch_id) === Number(branchFilter))
                .map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select className={common.select} style={{ width: 175 }} value={availabilityFilter} onChange={(e) => setAvailabilityFilter(e.target.value)}>
              <option value="">All Availability</option>
              <option value="available">Available Only</option>
              <option value="occupied">Reserved / Occupied</option>
              <option value="blocked">Blocked</option>
              <option value="dirty">Needs Housekeeping</option>
              <option value="out_of_order">Maintenance / OOO</option>
            </select>
          </>
        ) : (
          <select className={common.select} style={{ width: 180 }} value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)}>
            <option value="">All Staff</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select>
        )}
        <select className={common.select} style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="pending">Pending</option>
          <option value="checked_in">{isHotelMode ? 'In-house' : 'Checked In'}</option>
          {!isHotelMode && <option value="waiting">Waiting</option>}
          {!isHotelMode && <option value="in_progress">In Progress</option>}
          <option value="completed">{isHotelMode ? 'Checked Out' : 'Completed'}</option>
          <option value="cancelled">Cancelled</option>
          <option value="no_show">No-show</option>
        </select>
      </div>

      {/* Block / Maintenance Form */}
      {blockOpen && (
        <form
          className={common.card}
          style={{ padding: 18, marginBottom: 20 }}
          onSubmit={async (e) => {
            e.preventDefault();
            setBlockError('');
            setBlockBusy(true);
            try {
              const payload = {
                branch_id: Number(blockForm.branch_id),
                target_type: blockForm.target_type,
                target_id: blockForm.target_type === 'room_type' ? undefined : Number(blockForm.target_id),
                room_type_id: blockForm.target_type === 'room_type' ? Number(blockForm.room_type_id) : undefined,
                quantity: blockForm.target_type === 'room_type' ? Number(blockForm.quantity || 1) : 1,
                category: blockForm.category,
                start_at: new Date(blockForm.start_at).toISOString(),
                end_at: new Date(blockForm.end_at).toISOString(),
                reason: blockForm.reason,
                notes: blockForm.notes || null,
              };
              if (editingBlockId && onUpdateBlock) {
                await onUpdateBlock(editingBlockId, payload);
              } else {
                await onCreateBlock(payload);
              }
              setBlockOpen(false);
              setEditingBlockId(null);
            } catch (err) {
              setBlockError(err?.message || 'Unable to save availability block.');
            } finally {
              setBlockBusy(false);
            }
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className={common.title} style={{ fontSize: '1rem', margin: 0 }}>
              {editingBlockId ? `Edit Block #${editingBlockId}` : isHotelMode ? 'Block Room, Room Type Quantity, or Property' : 'Add Availability Block'}
            </h3>
            {blockForm.target_type === 'room_type' && (
              <span style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                Blocks {blockForm.quantity} unbooked room(s) in the selected type. Existing bookings are never cancelled silently.
              </span>
            )}
          </div>
          {blockError && (
            <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(220,38,38,0.08)', color: 'var(--ub-danger)', fontSize: '0.8125rem', marginBottom: 12 }}>
              {blockError}
            </div>
          )}
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>{isHotelMode ? 'Property' : 'Location'}</label>
              <select
                className={common.select}
                value={blockForm.branch_id}
                onChange={(e) => {
                  const nextBranch = e.target.value;
                  const brRooms = resources.filter((r) => Number(r.branch_id) === Number(nextBranch));
                  setBlockForm((p) => ({
                    ...p,
                    branch_id: nextBranch,
                    target_id: p.target_type === 'resource' ? (brRooms[0]?.id || '') : (p.target_type === 'branch' ? nextBranch : p.target_id),
                  }));
                }}
              >
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Scope</label>
              <select
                className={common.select}
                value={blockForm.target_type}
                onChange={(e) => {
                  const tt = e.target.value;
                  setBlockForm((p) => ({
                    ...p,
                    target_type: tt,
                    target_id: tt === 'resource' ? (branchRoomsForBlockForm[0]?.id || '') : tt === 'branch' ? p.branch_id : (staff[0]?.id || ''),
                  }));
                }}
              >
                {!isHotelMode && <option value="staff">Staff</option>}
                <option value="resource">{isHotelMode ? 'Single Room' : 'Resource'}</option>
                {isHotelMode && !editingBlockId && <option value="room_type">Room Type (Quantity)</option>}
                <option value="branch">{isHotelMode ? 'Entire Property' : 'Location'}</option>
              </select>
            </div>
            {blockForm.target_type === 'room_type' ? (
              <>
                <div className={common.fieldGroup}>
                  <label className={common.label}>Room Type</label>
                  <select className={common.select} value={blockForm.room_type_id} onChange={(e) => setBlockForm((p) => ({ ...p, room_type_id: e.target.value }))}>
                    {roomTypeOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className={common.fieldGroup}>
                  <label className={common.label}>Rooms to Block</label>
                  <input type="number" min={1} max={50} className={common.input} value={blockForm.quantity} onChange={(e) => setBlockForm((p) => ({ ...p, quantity: Math.max(1, Number(e.target.value) || 1) }))} />
                </div>
              </>
            ) : (
              <div className={common.fieldGroup}>
                <label className={common.label}>Target</label>
                <select className={common.select} value={blockForm.target_id} onChange={(e) => setBlockForm((p) => ({ ...p, target_id: e.target.value }))}>
                  {blockForm.target_type === 'staff'
                    ? staff.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)
                    : blockForm.target_type === 'resource'
                    ? branchRoomsForBlockForm.map((r) => <option key={r.id} value={r.id}>{r.name}{r.code ? ` (${r.code})` : ''}</option>)
                    : branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
            <div className={common.fieldGroup}>
              <label className={common.label}>Category / Reason Type</label>
              <select className={common.select} value={blockForm.category} onChange={(e) => setBlockForm((p) => ({ ...p, category: e.target.value }))}>
                {BLOCK_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Start</label>
              <input type="datetime-local" className={common.input} value={blockForm.start_at} onChange={(e) => setBlockForm((p) => ({ ...p, start_at: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>End</label>
              <input type="datetime-local" className={common.input} value={blockForm.end_at} onChange={(e) => setBlockForm((p) => ({ ...p, end_at: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Reason Summary</label>
              <input className={common.input} value={blockForm.reason} onChange={(e) => setBlockForm((p) => ({ ...p, reason: e.target.value }))} required />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Internal Notes</label>
              <input className={common.input} value={blockForm.notes} onChange={(e) => setBlockForm((p) => ({ ...p, notes: e.target.value }))} placeholder="Optional maintenance ticket / vendor details" />
            </div>
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 10 }}>
            <button type="submit" disabled={blockBusy} className={common.btnPrimary}>
              {blockBusy ? 'Saving...' : editingBlockId ? 'Update Block' : 'Save Block'}
            </button>
            <button type="button" className={common.btnSecondary} onClick={() => { setBlockOpen(false); setEditingBlockId(null); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Hotel Multi-Night Room-by-Date Stay Grid */}
      {isHotelMode && view === 'by_resource' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.75rem', color: 'var(--ub-text-muted)', alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: 'rgba(22,163,74,0.16)', border: '1px solid #16a34a' }} /> Available</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: 'rgba(37,99,235,0.2)', border: '1px solid #2563eb' }} /> Reserved</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: 'rgba(13,148,136,0.28)', border: '1px solid #0d9488' }} /> Occupied (In-house)</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: 'rgba(217,119,6,0.2)', border: '1px solid #d97706' }} /> Blocked</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: 'rgba(220,38,38,0.18)', border: '1px solid #dc2626' }} /> Out of Order / Maint.</span>
          </div>

          <div className={common.tableWrap} style={{ overflowX: 'auto' }}>
            <table className={common.table} style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th style={{ minWidth: 210, position: 'sticky', left: 0, background: 'var(--ub-surface)', zIndex: 2 }}>
                    Room & Housekeeping
                  </th>
                  {daysToShow.map((d) => (
                    <th
                      key={d}
                      className={common.mono}
                      style={{
                        minWidth: 78,
                        textAlign: 'center',
                        fontSize: '0.7rem',
                        background: d === todayIso ? 'rgba(13,148,136,0.08)' : undefined,
                      }}
                    >
                      {d.slice(5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hotelRoomsForGrid.length === 0 ? (
                  <tr>
                    <td colSpan={daysToShow.length + 1} style={{ padding: 20, color: 'var(--ub-text-muted)', textAlign: 'center' }}>
                      No rooms match your current filters.
                    </td>
                  </tr>
                ) : (
                  hotelRoomsForGrid.map((room) => {
                    const hk = room.housekeeping_status || 'clean';
                    const hks = hkStyle(hk);
                    const isOutOfOrder = ['maintenance', 'out_of_order'].includes(String(room.status || '').toLowerCase());
                    return (
                      <tr key={room.id}>
                        <td style={{ position: 'sticky', left: 0, background: 'var(--ub-surface)', zIndex: 1, verticalAlign: 'middle' }}>
                          <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                            {room.name} {room.code ? <span className={common.mono} style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>({room.code})</span> : null}
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                            {onUpdateHousekeeping ? (
                              <select
                                aria-label={`Housekeeping status for ${room.name}`}
                                value={hk}
                                onChange={(e) => onUpdateHousekeeping(room.id, e.target.value)}
                                style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  padding: '2px 6px',
                                  borderRadius: 6,
                                  border: '1px solid transparent',
                                  background: hks.bg,
                                  color: hks.color,
                                  cursor: 'pointer',
                                }}
                              >
                                {HOUSEKEEPING_STATES.map((st) => (
                                  <option key={st.id} value={st.id}>{st.label}</option>
                                ))}
                              </select>
                            ) : (
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: hks.bg, color: hks.color }}>
                                {hks.label}
                              </span>
                            )}
                            {isOutOfOrder && (
                              <span style={{ fontSize: '0.65rem', color: 'var(--ub-danger)', fontWeight: 700 }}>OOO</span>
                            )}
                          </div>
                        </td>
                        {daysToShow.map((dayStr) => {
                          const bookingOnDay = filteredBookings.find(
                            (b) =>
                              !['cancelled', 'rejected', 'no_show'].includes(b.status) &&
                              roomIdsOfBooking(b).has(Number(room.id)) &&
                              bookingCoversDay(b, dayStr)
                          );
                          const blockOnDay = filteredBlocks.find(
                            (bl) =>
                              ((bl.target_type === 'resource' && Number(bl.target_id) === Number(room.id)) ||
                                (bl.target_type === 'branch' && Number(bl.branch_id) === Number(room.branch_id))) &&
                              blockCoversDay(bl, dayStr)
                          );

                          if (bookingOnDay) {
                            const { start } = bookingDateRange(bookingOnDay);
                            const isStart = start === dayStr || dayStr === daysToShow[0];
                            const isOccupied = bookingOnDay.status === 'checked_in' || bookingOnDay.status === 'in_progress';
                            return (
                              <td key={dayStr} style={{ padding: 2 }}>
                                <button
                                  type="button"
                                  onClick={() => onSelectBooking(bookingOnDay)}
                                  title={`${bookingOnDay.reference_code} · ${bookingOnDay.customer_first_name} ${bookingOnDay.customer_last_name} (${statusDisplay(bookingOnDay.status).label})`}
                                  style={{
                                    width: '100%',
                                    minHeight: 34,
                                    border: `1px solid ${isOccupied ? '#0d9488' : '#2563eb'}`,
                                    background: isOccupied ? 'rgba(13,148,136,0.22)' : 'rgba(37,99,235,0.16)',
                                    color: isOccupied ? '#0f766e' : '#1d4ed8',
                                    borderRadius: isStart ? '6px 2px 2px 6px' : 2,
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '2px 4px',
                                    cursor: 'pointer',
                                    overflow: 'hidden',
                                    whiteSpace: 'nowrap',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {isStart ? `${bookingOnDay.customer_first_name || 'Guest'}` : '━━'}
                                </button>
                              </td>
                            );
                          }

                          if (blockOnDay || isOutOfOrder) {
                            return (
                              <td key={dayStr} style={{ padding: 2 }}>
                                <button
                                  type="button"
                                  onClick={() => (blockOnDay ? openEditBlockForm(blockOnDay) : null)}
                                  title={blockOnDay ? `Blocked: ${blockOnDay.reason || blockOnDay.category}` : 'Out of order'}
                                  style={{
                                    width: '100%',
                                    minHeight: 34,
                                    border: `1px solid ${isOutOfOrder ? '#dc2626' : '#d97706'}`,
                                    background: isOutOfOrder ? 'rgba(220,38,38,0.12)' : 'rgba(217,119,6,0.16)',
                                    color: isOutOfOrder ? '#b91c1c' : '#b45309',
                                    borderRadius: 4,
                                    fontSize: '0.65rem',
                                    fontWeight: 700,
                                    padding: '2px 4px',
                                    cursor: blockOnDay ? 'pointer' : 'default',
                                  }}
                                >
                                  {isOutOfOrder ? 'OOO' : (blockOnDay?.category || 'Blocked').slice(0, 5)}
                                </button>
                              </td>
                            );
                          }

                          return (
                            <td key={dayStr} style={{ padding: 2 }}>
                              <button
                                type="button"
                                onClick={() => openNewBlockForm({
                                  branch_id: room.branch_id,
                                  target_type: 'resource',
                                  target_id: room.id,
                                  start_at: `${dayStr}T14:00`,
                                  end_at: `${addDaysIso(dayStr, 1)}T11:00`,
                                })}
                                title={`Available on ${dayStr} — click to block`}
                                style={{
                                  width: '100%',
                                  minHeight: 34,
                                  border: '1px solid rgba(22,163,74,0.18)',
                                  background: 'rgba(22,163,74,0.06)',
                                  color: '#15803d',
                                  borderRadius: 4,
                                  fontSize: '0.65rem',
                                  cursor: 'pointer',
                                }}
                              >
                                Free
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Active Blocks Management Table */}
          {filteredBlocks.length > 0 && (
            <div className={common.card} style={{ padding: 14 }}>
              <h4 className={common.title} style={{ fontSize: '0.9375rem', margin: '0 0 10px' }}>
                Active Maintenance & Inventory Blocks ({filteredBlocks.length})
              </h4>
              <div className={common.tableWrap}>
                <table className={common.table}>
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th>Category</th>
                      <th>Window</th>
                      <th>Reason</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBlocks.map((bl) => {
                      const targetRoom = bl.target_type === 'resource' ? resources.find((r) => Number(r.id) === Number(bl.target_id)) : null;
                      const targetBranch = branches.find((b) => Number(b.id) === Number(bl.branch_id));
                      return (
                        <tr key={bl.id}>
                          <td style={{ fontWeight: 600 }}>
                            {bl.target_type === 'branch'
                              ? `Property: ${targetBranch?.name || bl.branch_id}`
                              : targetRoom
                              ? targetRoom.name
                              : `${bl.target_type} #${bl.target_id}`}
                          </td>
                          <td style={{ textTransform: 'capitalize' }}>{String(bl.category || 'other').replace(/_/g, ' ')}</td>
                          <td className={common.mono} style={{ fontSize: '0.78rem' }}>
                            {String(bl.start_at || '').slice(0, 16).replace('T', ' ')} → {String(bl.end_at || '').slice(0, 16).replace('T', ' ')}
                          </td>
                          <td>{bl.reason || '—'}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {onUpdateBlock && (
                                <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.75rem' }} onClick={() => openEditBlockForm(bl)}>
                                  Edit / Extend
                                </button>
                              )}
                              <button type="button" className={common.btnGhost} style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem', color: 'var(--ub-danger)' }} onClick={() => onDeleteBlock(bl.id)}>
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : view === 'agenda' ? (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Reference</th>
                <th>{isHotelMode ? 'Check-in → Out' : 'When'}</th>
                <th>{isHotelMode ? 'Guest' : 'Customer'}</th>
                <th>{isHotelMode ? 'Room Type' : 'Services'}</th>
                <th>Status</th>
                <th className={common.numCol}>Total</th>
              </tr>
            </thead>
            <tbody>
              {filteredBookings.map((b) => {
                const { start, end, isNight } = bookingDateRange(b);
                return (
                  <tr key={b.id} style={{ cursor: 'pointer' }} onClick={() => onSelectBooking(b)}>
                    <td className={common.mono}>{b.reference_code}</td>
                    <td>{isNight ? `${start} → ${end}` : formatDateTime(b.start_at, b.timezone)}</td>
                    <td>{b.customer_first_name} {b.customer_last_name}</td>
                    <td>{(b.items || []).map((i) => i.service_name_snapshot).join(', ')}</td>
                    <td>{statusDisplay(b.status).label}</td>
                    <td className={`${common.numCol} ${common.mono}`}>{formatMoney(b.total_minor, b.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : view === 'by_staff' || view === 'by_resource' ? (
        <div style={{ overflowX: 'auto' }}>
          <div className={common.tableWrap}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>{view === 'by_staff' ? (terminology.staffSingular || 'Staff Member') : (terminology.resourceSingular || 'Resource / Space')}</th>
                  <th>Scheduled {terminology.bookingPlural || 'Bookings'} on {focusDate}</th>
                </tr>
              </thead>
              <tbody>
                {(view === 'by_staff' ? staff : resources).map((lane) => {
                  const laneBookings = filteredBookings.filter((b) => {
                    if (String(b.start_at).slice(0, 10) !== focusDate) return false;
                    return (b.items || []).some((it) => {
                      if (view === 'by_staff') return Number(it.staff_id) === Number(lane.id);
                      const ids = Array.isArray(it.resource_ids) ? it.resource_ids.map(Number) : [];
                      return Number(it.resource_id) === Number(lane.id) || ids.includes(Number(lane.id));
                    });
                  });
                  return (
                    <tr key={lane.id}>
                      <td style={{ fontWeight: 600, width: 220 }}>
                        {view === 'by_staff' ? lane.display_name : lane.name}
                      </td>
                      <td>
                        {laneBookings.length === 0 ? (
                          <span style={{ fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>No bookings</span>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {laneBookings.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                className={adminStyles.calendarEvent}
                                onClick={() => onSelectBooking(b)}
                              >
                                {b.reference_code} · {b.customer_first_name} ({statusDisplay(b.status).label})
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <div
            className={adminStyles.calendarGrid}
            style={{ gridTemplateColumns: view === 'day' ? '1fr' : 'repeat(7, minmax(135px, 1fr))' }}
          >
            {daysToShow.map((dayStr) => {
              const dayBookings = filteredBookings.filter((b) =>
                isHotelMode ? bookingCoversDay(b, dayStr) : String(b.start_at).slice(0, 10) === dayStr
              );
              const dayBlocks = filteredBlocks.filter((bl) =>
                isHotelMode ? blockCoversDay(bl, dayStr) : String(bl.start_at).slice(0, 10) === dayStr
              );
              const isDropActive = dragOverTarget === dayStr;
              return (
                <div
                  key={dayStr}
                  className={adminStyles.calendarCell}
                  style={isDropActive ? { outline: '2px dashed var(--ub-accent)', outlineOffset: -2 } : undefined}
                  onDragOver={(e) => {
                    if (!onRescheduleBooking || !draggingBooking || isHotelMode) return;
                    e.preventDefault();
                    setDragOverTarget(dayStr);
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget === dayStr) setDragOverTarget(null);
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDragOverTarget(null);
                    if (!onRescheduleBooking || !draggingBooking || isHotelMode) return;
                    const oldIso = String(draggingBooking.start_at || '');
                    const timePart = oldIso.includes('T') ? oldIso.split('T')[1] : '09:00:00.000Z';
                    const newStartAt = `${dayStr}T${timePart}`;
                    if (oldIso.slice(0, 10) === dayStr) {
                      setDraggingBooking(null);
                      return;
                    }
                    const targetBooking = draggingBooking;
                    setDraggingBooking(null);
                    await onRescheduleBooking(targetBooking.id, newStartAt);
                  }}
                >
                  <div className={common.mono} style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ub-text-subtle)' }}>
                    {dayStr}
                  </div>
                  {dayBookings.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      draggable={Boolean(onRescheduleBooking) && !isHotelMode}
                      onDragStart={() => setDraggingBooking(b)}
                      onDragEnd={() => {
                        setDraggingBooking(null);
                        setDragOverTarget(null);
                      }}
                      className={adminStyles.calendarEvent}
                      onClick={() => onSelectBooking(b)}
                      title={onRescheduleBooking && !isHotelMode ? 'Drag onto another day to reschedule' : undefined}
                    >
                      {b.reference_code} · {b.customer_first_name}
                    </button>
                  ))}
                  {dayBlocks.map((bl) => (
                    <div
                      key={`bl_${bl.id}`}
                      style={{
                        fontSize: '0.7rem',
                        padding: '3px 6px',
                        borderRadius: 4,
                        background: 'var(--ub-surface-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <span>Block: {bl.reason || bl.target_type}</span>
                      <button
                        type="button"
                        style={{ border: 'none', background: 'transparent', color: 'var(--ub-danger)', cursor: 'pointer' }}
                        onClick={() => onDeleteBlock(bl.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
