'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Plus,
  Power,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatMoney } from '../../booking/utils/formatters.js';
import { MediaFrame } from '../../booking/components/ui/MediaFrame.jsx';
import { ImagePickerField } from '../../booking/components/ui/ImagePickerField.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAYS = [
  { dow: 1, label: 'Mon', full: 'Monday' },
  { dow: 2, label: 'Tue', full: 'Tuesday' },
  { dow: 3, label: 'Wed', full: 'Wednesday' },
  { dow: 4, label: 'Thu', full: 'Thursday' },
  { dow: 5, label: 'Fri', full: 'Friday' },
  { dow: 6, label: 'Sat', full: 'Saturday' },
  { dow: 0, label: 'Sun', full: 'Sunday' },
];

const EMPTY_FORM = {
  id: null,
  display_name: '',
  title: '',
  email: '',
  phone: '',
  bio: '',
  avatar_url: '',
  experience_years: '',
  max_daily_appointments: '',
  travel_buffer_minutes: 0,
  is_active: true,
  customer_visible: true,
  branchIds: [],
  categorySpecializations: [], // { category_id, branch_id, auto_inherit_new_services, assigned_at }
  services: [], // { service_id, custom_price_minor, custom_duration_minutes }
  exclusions: [], // { service_id, branch_id, reason }
  shifts: [], // { branch_id, day_of_week, start_time, end_time, is_overnight }
  breaks: [], // { day_of_week, start_time, end_time, label }
};

function normalizeHHMM(val) {
  if (!val) return '09:00';
  return String(val).slice(0, 5);
}

function formatTime12h(hhmm) {
  const clean = normalizeHHMM(hhmm);
  const [hStr = '0', mStr = '0'] = clean.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return clean;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function formatStaffCode(member) {
  if (member?.code) return member.code;
  const created = member?.created_at ? new Date(member.created_at) : null;
  const ym =
    created && !Number.isNaN(created.getTime())
      ? `${created.getFullYear()}${String(created.getMonth() + 1).padStart(2, '0')}`
      : 'STAFF';
  return `PRO-${ym}-${String(member?.id ?? 0).padStart(4, '0')}`;
}

function formatShortDate(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function hydrateStaffForm(member) {
  return {
    id: member.id,
    display_name: member.display_name || '',
    title: member.title || '',
    email: member.email || '',
    phone: member.phone || '',
    bio: member.bio || '',
    avatar_url: member.avatar_url || '',
    experience_years: member.experience_years ?? '',
    max_daily_appointments: member.max_daily_appointments ?? '',
    travel_buffer_minutes: member.travel_buffer_minutes ?? 0,
    is_active: member.is_active !== false && member.is_active !== 0,
    customer_visible: member.customer_visible !== false && member.customer_visible !== 0,
    branchIds: [...new Set((member.branchIds || []).map(Number))],
    categorySpecializations: (member.categorySpecializations || []).map((cs) =>
      typeof cs === 'object'
        ? {
            category_id: Number(cs.category_id),
            branch_id: cs.branch_id ?? null,
            auto_inherit_new_services: cs.auto_inherit_new_services !== false && cs.auto_inherit_new_services !== 0,
            assigned_at: cs.assigned_at || null,
          }
        : { category_id: Number(cs), branch_id: null, auto_inherit_new_services: true, assigned_at: null }
    ),
    services: (member.services || []).map((s) => ({
      service_id: Number(s.service_id ?? s),
      custom_price_minor: s.custom_price_minor ?? null,
      custom_duration_minutes: s.custom_duration_minutes ?? null,
    })),
    exclusions: (member.exclusions || member.excludedServiceIds || []).map((ex) =>
      typeof ex === 'object'
        ? { service_id: Number(ex.service_id), branch_id: ex.branch_id ?? null, reason: ex.reason || '' }
        : { service_id: Number(ex), branch_id: null, reason: '' }
    ),
    shifts: (member.shifts || []).map((sh) => ({
      branch_id: Number(sh.branch_id),
      day_of_week: Number(sh.day_of_week),
      start_time: normalizeHHMM(sh.start_time),
      end_time: normalizeHHMM(sh.end_time),
      is_overnight: Boolean(sh.is_overnight),
    })),
    breaks: (member.breaks || []).map((br) => ({
      day_of_week: br.day_of_week != null ? Number(br.day_of_week) : 1,
      start_time: normalizeHHMM(br.start_time),
      end_time: normalizeHHMM(br.end_time),
      label: br.label || 'Break',
    })),
  };
}

function isServiceInactive(svc) {
  return ['archived', 'inactive', 'draft'].includes(String(svc?.status || '').toLowerCase());
}

/**
 * Mirrors server-side eligibilityService precedence for displaying checked state
 * inside category specialization panels.
 */
function isServiceCheckedForForm(form, svc) {
  if (!form || !svc) return false;
  const svcId = Number(svc.id);
  if ((form.exclusions || []).some((ex) => Number(ex.service_id) === svcId)) {
    return false;
  }
  if ((form.services || []).some((s) => Number(s.service_id) === svcId)) {
    return true;
  }
  const spec = (form.categorySpecializations || []).find(
    (cs) => Number(cs.category_id) === Number(svc.category_id)
  );
  if (!spec) return false;
  if (!spec.auto_inherit_new_services && spec.assigned_at && svc.created_at) {
    if (new Date(svc.created_at).getTime() > new Date(spec.assigned_at).getTime()) {
      return false;
    }
  }
  return true;
}

function computeEligibleServiceCount(member, services = []) {
  if (!member || !services.length) return 0;
  const formLike = hydrateStaffForm(member);
  let count = 0;
  for (const svc of services) {
    if (isServiceInactive(svc)) continue;
    if (isServiceCheckedForForm(formLike, svc)) count += 1;
  }
  return count;
}

function computeClientShiftInfo(sh = {}, maxShiftHours = 16) {
  const toMins = (t) => {
    const [hh = 0, mm = 0] = String(t || '00:00').split(':').map(Number);
    return hh * 60 + mm;
  };
  const startRaw = toMins(sh.start_time);
  const endRaw = toMins(sh.end_time);
  const flaggedOvernight = Boolean(sh.is_overnight);
  const accidentalExtended = flaggedOvernight && endRaw > startRaw;
  const crossesMidnight = endRaw < startRaw || (flaggedOvernight && endRaw === startRaw);
  const durationMinutes = crossesMidnight ? 1440 - startRaw + endRaw : Math.max(0, endRaw - startRaw);
  const rawIfWrappedMinutes = 1440 - startRaw + endRaw;
  const exceedsMax = !accidentalExtended && durationMinutes > maxShiftHours * 60;
  return {
    startRaw,
    endRaw,
    isOvernight: crossesMidnight,
    accidentalExtended,
    exceedsMax,
    durationMinutes,
    durationHours: Math.round((durationMinutes / 60) * 100) / 100,
    rawIfWrappedHours: Math.round((rawIfWrappedMinutes / 60) * 100) / 100,
    endsNextDay: crossesMidnight,
  };
}

function expandShiftIntervals(shifts = []) {
  const intervals = [];
  for (const sh of shifts) {
    const dow = Number(sh.day_of_week);
    const branchId = Number(sh.branch_id);
    const info = computeClientShiftInfo(sh);
    const { startRaw, endRaw, isOvernight, accidentalExtended, exceedsMax } = info;
    const rangeLabel = `${normalizeHHMM(sh.start_time)}–${normalizeHHMM(sh.end_time)}`;
    if (accidentalExtended) {
      intervals.push({
        dayOfWeek: dow,
        branchId,
        start: startRaw,
        end: endRaw,
        rangeLabel,
        invalidOvernight: true,
        rawIfWrappedHours: info.rawIfWrappedHours,
        sourceDay: dow,
      });
      continue;
    }
    if (exceedsMax) {
      intervals.push({
        dayOfWeek: dow,
        branchId,
        start: startRaw,
        end: endRaw,
        rangeLabel,
        invalidMaxDuration: true,
        durationHours: info.durationHours,
        sourceDay: dow,
      });
      continue;
    }
    if (startRaw === endRaw && !sh.is_overnight) {
      intervals.push({
        dayOfWeek: dow,
        branchId,
        start: startRaw,
        end: startRaw,
        rangeLabel,
        invalidZeroLength: true,
        sourceDay: dow,
      });
      continue;
    }
    if (isOvernight) {
      intervals.push({
        dayOfWeek: dow,
        branchId,
        start: startRaw,
        end: 1440,
        rangeLabel,
        isOvernight: true,
        sourceDay: dow,
      });
      if (endRaw > 0) {
        intervals.push({
          dayOfWeek: (dow + 1) % 7,
          branchId,
          start: 0,
          end: endRaw,
          rangeLabel: `${rangeLabel} (overnight from ${WEEKDAY_NAMES[dow] || `Day ${dow}`})`,
          isOvernight: true,
          sourceDay: dow,
        });
      }
    } else {
      intervals.push({
        dayOfWeek: dow,
        branchId,
        start: startRaw,
        end: endRaw,
        rangeLabel,
        isOvernight: false,
        sourceDay: dow,
      });
    }
  }
  return intervals;
}

function findShiftConflicts(shifts = [], travelBufferMinutes = 0, branchNameMap = new Map()) {
  const conflicts = [];
  const seenKeys = new Set();
  const buffer = Math.max(0, Number(travelBufferMinutes) || 0);
  const bName = (id) => branchNameMap.get(Number(id)) || `Branch #${id}`;
  const intervals = expandShiftIntervals(shifts);

  for (const iv of intervals) {
    const dayName = WEEKDAY_NAMES[iv.dayOfWeek] || `Day ${iv.dayOfWeek}`;
    if (iv.invalidOvernight) {
      conflicts.push({
        dayOfWeek: iv.dayOfWeek,
        branchA: iv.branchId,
        branchB: iv.branchId,
        shiftA: iv.rangeLabel,
        shiftB: iv.rangeLabel,
        type: 'invalid_overnight',
        message: `Invalid overnight shift on ${dayName} at ${bName(iv.branchId)} (${iv.rangeLabel}). Checking Overnight with end time after start time creates a ${iv.rawIfWrappedHours}h shift. Uncheck Overnight for a daytime shift or set an end time earlier than start time.`,
      });
    } else if (iv.invalidMaxDuration) {
      conflicts.push({
        dayOfWeek: iv.dayOfWeek,
        branchA: iv.branchId,
        branchB: iv.branchId,
        shiftA: iv.rangeLabel,
        shiftB: iv.rangeLabel,
        type: 'invalid_duration',
        message: `Shift on ${dayName} at ${bName(iv.branchId)} (${iv.rangeLabel}) spans ${iv.durationHours}h, exceeding the 16-hour shift limit.`,
      });
    } else if (iv.invalidZeroLength) {
      conflicts.push({
        dayOfWeek: iv.dayOfWeek,
        branchA: iv.branchId,
        branchB: iv.branchId,
        shiftA: iv.rangeLabel,
        shiftB: iv.rangeLabel,
        type: 'invalid_duration',
        message: `Invalid zero-length shift on ${dayName} at ${bName(iv.branchId)} (${iv.rangeLabel}). Set an end time later than start time or mark Overnight.`,
      });
    }
  }

  for (let i = 0; i < intervals.length; i += 1) {
    const a = intervals[i];
    if (a.invalidZeroLength || a.invalidOvernight || a.invalidMaxDuration) continue;
    for (let j = i + 1; j < intervals.length; j += 1) {
      const b = intervals[j];
      if (b.invalidZeroLength || b.invalidOvernight || b.invalidMaxDuration) continue;
      if (a.dayOfWeek !== b.dayOfWeek) continue;

      const sameBranch = a.branchId === b.branchId;
      const identicalRange = a.start === b.start && a.end === b.end;
      const directOverlap = a.start < b.end && b.start < a.end;
      const bufferOverlap = !sameBranch && !directOverlap && buffer > 0 && a.start < b.end + buffer && b.start < a.end + buffer;
      if (!directOverlap && !bufferOverlap) continue;

      let type = 'overlap';
      if (sameBranch && identicalRange) type = 'duplicate';
      else if (sameBranch) type = 'same_branch_overlap';
      else if (directOverlap) type = 'overlap';
      else type = 'travel_buffer';

      const key = `${type}|${a.dayOfWeek}|${Math.min(a.branchId, b.branchId)}|${Math.max(a.branchId, b.branchId)}|${a.rangeLabel}|${b.rangeLabel}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const dayName = WEEKDAY_NAMES[a.dayOfWeek] || `Day ${a.dayOfWeek}`;
      let message;
      if (type === 'duplicate') {
        message = `Duplicate shift on ${dayName} at ${bName(a.branchId)} (${a.rangeLabel}). Remove the duplicate entry.`;
      } else if (type === 'same_branch_overlap') {
        message = `Overlapping shifts on ${dayName} at ${bName(a.branchId)}: ${a.rangeLabel} overlaps ${b.rangeLabel}.`;
      } else if (type === 'travel_buffer') {
        message = `Insufficient travel buffer (${buffer}m) on ${dayName} between ${bName(a.branchId)} (${a.rangeLabel}) and ${bName(b.branchId)} (${b.rangeLabel}).`;
      } else {
        message = `Cross-branch shift conflict on ${dayName}: ${bName(a.branchId)} (${a.rangeLabel}) overlaps ${bName(b.branchId)} (${b.rangeLabel}).`;
      }

      conflicts.push({
        dayOfWeek: a.dayOfWeek,
        branchA: a.branchId,
        branchB: b.branchId,
        shiftA: a.rangeLabel,
        shiftB: b.rangeLabel,
        type,
        message,
      });
    }
  }
  return conflicts;
}

function getBranchDayHours(branch, dow) {
  const hours = branch?.operatingHours || branch?.operating_hours || [];
  const row = hours.find((h) => Number(h.day_of_week) === Number(dow));
  if (!row) return null;
  if (row.is_closed) return { closed: true, label: 'Closed' };
  const open = normalizeHHMM(row.open_time);
  const close = normalizeHHMM(row.close_time);
  return {
    closed: false,
    open,
    close,
    is_overnight: Boolean(row.is_overnight),
    label: `${formatTime12h(open)} – ${formatTime12h(close)}`,
  };
}

function getTodayShiftLabel(shifts = [], todayDow) {
  const todayShifts = (shifts || []).filter((s) => Number(s.day_of_week) === todayDow);
  if (!todayShifts.length) return { on: false, label: 'Off' };
  const sorted = [...todayShifts].sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  const first = sorted[0];
  return {
    on: true,
    label: `${formatTime12h(first.start_time)} – ${formatTime12h(first.end_time)}${sorted.length > 1 ? ` (+${sorted.length - 1})` : ''}`,
  };
}

function bookingBelongsToStaff(booking, staffId) {
  if (!booking || !staffId) return false;
  const sid = Number(staffId);
  if (Number(booking.staff_id) === sid) return true;
  return (booking.items || []).some((it) => Number(it.staff_id) === sid);
}

function ToggleSwitch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      style={{
        position: 'relative',
        width: 40,
        height: 22,
        borderRadius: 999,
        borderWidth: 0,
        padding: 0,
        cursor: disabled ? 'not-allowed' : 'pointer',
        backgroundColor: checked ? 'var(--ub-primary)' : 'var(--ub-border-strong, var(--ub-border))',
        transition: 'background-color 0.16s ease',
        flexShrink: 0,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: checked ? 20 : 2,
          width: 18,
          height: 18,
          borderRadius: '50%',
          backgroundColor: '#fff',
          boxShadow: '0 1px 2px rgba(0,0,0,0.18)',
          transition: 'left 0.16s ease',
        }}
      />
    </button>
  );
}

function StarRow({ rating = 0, size = 13 }) {
  const rounded = Math.round(Number(rating) || 0);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          fill={n <= rounded ? 'var(--ub-warning)' : 'none'}
          color={n <= rounded ? 'var(--ub-warning)' : 'var(--ub-text-subtle)'}
        />
      ))}
    </span>
  );
}

export function AdminStaffManager({
  adminApi,
  staff = [],
  branches = [],
  categories = [],
  services = [],
  bookings = [],
  reviews = [],
  activeBranchId = null,
  allowMultiBranchStaff = false,
  terminology = {},
  screenHints = {},
  notify,
  onReload,
}) {
  // Editor modal state
  const [editing, setEditing] = useState(null);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [editorTab, setEditorTab] = useState('profile'); // profile | overrides | schedule | preview | timeoff
  const [multiBranchOptIn, setMultiBranchOptIn] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [serverConflictBanner, setServerConflictBanner] = useState(null);
  const [effectivePreview, setEffectivePreview] = useState(null);
  const [previewBranchId, setPreviewBranchId] = useState('');
  const [impactData, setImpactData] = useState(null);
  const [timeOffForm, setTimeOffForm] = useState({ start_date: '', end_date: '', reason: '' });
  const [showAvatarUrlInput, setShowAvatarUrlInput] = useState(false);
  const avatarFileRef = useRef(null);

  // Category -> Service specialization picker state
  const [activeSpecCatId, setActiveSpecCatId] = useState(null);
  const [specSortDir, setSpecSortDir] = useState('asc'); // asc | desc
  const catScrollRef = useRef(null);

  // Focused Work Schedule modal state (matches screenshot "Manage Work Schedule")
  const [scheduleTarget, setScheduleTarget] = useState(null);
  const [scheduleBranchId, setScheduleBranchId] = useState(null);
  const [scheduleShifts, setScheduleShifts] = useState([]);
  const [scheduleBreaks, setScheduleBreaks] = useState([]);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleApplyRange, setScheduleApplyRange] = useState({ start: '09:00', end: '17:00' });
  const [showAdvancedSchedule, setShowAdvancedSchedule] = useState(false);
  const [copySourceDow, setCopySourceDow] = useState(1);

  // Confirmation & Drawer state
  const [confirmDeactivate, setConfirmDeactivate] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);
  const [detailImpact, setDetailImpact] = useState(null);
  const [moderatingReviewId, setModeratingReviewId] = useState(null);

  // Integrity Review state
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [integrityLoading, setIntegrityLoading] = useState(false);
  const [integrityReport, setIntegrityReport] = useState(null);
  const [repairBranchSelection, setRepairBranchSelection] = useState({});
  const [repairingStaffId, setRepairingStaffId] = useState(null);

  // Directory filters & sort
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | inactive
  const [sortBy, setSortBy] = useState('name'); // name | rating | reviews
  const [sortDir, setSortDir] = useState('asc'); // asc | desc
  const [viewMode, setViewMode] = useState('grid'); // grid | table

  const staffPlural = terminology.staffPlural || 'Professionals';
  const staffSingular = terminology.staffSingular || 'Professional';
  const todayDow = useMemo(() => new Date().getDay(), []);

  const branchNameById = useMemo(() => {
    const map = new Map();
    for (const b of branches) {
      map.set(Number(b.id), b.name);
    }
    return map;
  }, [branches]);

  const branchById = useMemo(() => {
    const map = new Map();
    for (const b of branches) {
      map.set(Number(b.id), b);
    }
    return map;
  }, [branches]);

  const categoryById = useMemo(() => {
    const map = new Map();
    for (const c of categories) {
      map.set(Number(c.id), c);
    }
    return map;
  }, [categories]);

  const servicesByCategoryId = useMemo(() => {
    const map = new Map();
    for (const s of services) {
      const cid = s.category_id != null ? Number(s.category_id) : -1;
      if (!map.has(cid)) map.set(cid, []);
      map.get(cid).push(s);
    }
    for (const list of map.values()) {
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    return map;
  }, [services]);

  const sortedCategoriesForSpec = useMemo(() => {
    const list = [...categories].filter((c) => c && c.status !== 'archived');
    list.sort((a, b) => {
      const cmp = String(a.name || '').localeCompare(String(b.name || ''));
      return specSortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [categories, specSortDir]);

  // Index bookings & reviews per staff member
  const bookingById = useMemo(() => {
    const map = new Map();
    for (const b of bookings) map.set(Number(b.id), b);
    return map;
  }, [bookings]);

  const reviewsByStaffId = useMemo(() => {
    const map = new Map();
    for (const rev of reviews || []) {
      const staffIds = new Set();
      if (rev.staff_id != null) {
        staffIds.add(Number(rev.staff_id));
      } else if (rev.booking_id != null) {
        const bk = bookingById.get(Number(rev.booking_id));
        if (bk) {
          if (bk.staff_id != null) staffIds.add(Number(bk.staff_id));
          for (const it of bk.items || []) {
            if (it.staff_id != null) staffIds.add(Number(it.staff_id));
          }
        }
      }
      for (const sid of staffIds) {
        if (!map.has(sid)) map.set(sid, []);
        map.get(sid).push(rev);
      }
    }
    return map;
  }, [reviews, bookingById]);

  const staffStatsById = useMemo(() => {
    const map = new Map();
    const nowMs = Date.now();
    for (const st of staff) {
      const sid = Number(st.id);
      const stReviews = reviewsByStaffId.get(sid) || [];
      const visibleReviews = stReviews.filter((r) => r.status !== 'hidden');
      const avgRating =
        visibleReviews.length > 0
          ? Number((visibleReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / visibleReviews.length).toFixed(1))
          : null;
      const stBookings = (bookings || []).filter((b) => bookingBelongsToStaff(b, sid));
      let upcoming = 0;
      let completed = 0;
      const revByCurrency = new Map();
      for (const b of stBookings) {
        const stLower = String(b.status || '').toLowerCase();
        if (stLower === 'completed') completed += 1;
        else if (!['cancelled', 'rejected', 'no_show'].includes(stLower)) {
          const startMs = b.start_at ? new Date(b.start_at).getTime() : NaN;
          if (!Number.isNaN(startMs) && startMs >= nowMs - 86400000) upcoming += 1;
        }
        const paid = Number(b.paid_minor || 0);
        if (paid > 0) {
          const cur = b.currency || 'USD';
          revByCurrency.set(cur, (revByCurrency.get(cur) || 0) + paid);
        }
      }
      const distinctDays = new Set((st.shifts || []).map((sh) => Number(sh.day_of_week))).size;
      const eligibleServices = computeEligibleServiceCount(st, services);
      map.set(sid, {
        reviews: stReviews,
        reviewCount: stReviews.length,
        avgRating,
        totalBookings: stBookings.length,
        upcomingBookings: upcoming,
        completedBookings: completed,
        revenueByCurrency: revByCurrency,
        recentBookings: [...stBookings]
          .sort((a, b) => new Date(b.start_at || b.created_at || 0).getTime() - new Date(a.start_at || a.created_at || 0).getTime())
          .slice(0, 8),
        daysOn: distinctDays,
        eligibleServices,
        todayShift: getTodayShiftLabel(st.shifts || [], todayDow),
      });
    }
    return map;
  }, [staff, bookings, reviewsByStaffId, services, todayDow]);

  const scopedStaff = useMemo(() => {
    return staff.filter((st) => {
      if (activeBranchId && !(st.branchIds || []).map(Number).includes(Number(activeBranchId))) {
        return false;
      }
      return true;
    });
  }, [staff, activeBranchId]);

  const directoryKpis = useMemo(() => {
    const total = scopedStaff.length;
    const active = scopedStaff.filter((s) => s.is_active).length;
    const availableToday = scopedStaff.filter((s) => {
      if (!s.is_active) return false;
      return staffStatsById.get(Number(s.id))?.todayShift?.on;
    }).length;
    const rated = scopedStaff
      .map((s) => staffStatsById.get(Number(s.id))?.avgRating)
      .filter((r) => r != null);
    const avgRating = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : null;
    return {
      total,
      active,
      inactive: total - active,
      availableToday,
      avgRating,
    };
  }, [scopedStaff, staffStatsById]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedStaff.filter((st) => {
      if (statusFilter === 'active' && !st.is_active) return false;
      if (statusFilter === 'inactive' && st.is_active) return false;
      if (!q) return true;
      const names = (st.branchIds || []).map((id) => branchNameById.get(Number(id)) || '').join(' ');
      const code = formatStaffCode(st).toLowerCase();
      return (
        String(st.display_name || '').toLowerCase().includes(q) ||
        String(st.title || '').toLowerCase().includes(q) ||
        String(st.email || '').toLowerCase().includes(q) ||
        code.includes(q) ||
        names.toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      const sa = staffStatsById.get(Number(a.id)) || {};
      const sb = staffStatsById.get(Number(b.id)) || {};
      let cmp = 0;
      if (sortBy === 'rating') cmp = (sa.avgRating ?? -1) - (sb.avgRating ?? -1);
      else if (sortBy === 'reviews') cmp = (sa.reviewCount ?? 0) - (sb.reviewCount ?? 0);
      else cmp = String(a.display_name || '').localeCompare(String(b.display_name || ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [scopedStaff, statusFilter, searchQuery, branchNameById, sortBy, sortDir, staffStatsById]);

  const isDirty = useMemo(() => {
    if (!editing) return false;
    return JSON.stringify(editing) !== initialSnapshot;
  }, [editing, initialSnapshot]);

  const shiftConflicts = useMemo(() => {
    if (!editing) return [];
    return findShiftConflicts(editing.shifts, editing.travel_buffer_minutes, branchNameById);
  }, [editing, branchNameById]);

  const scheduleModalConflicts = useMemo(() => {
    if (!scheduleTarget) return [];
    return findShiftConflicts(scheduleShifts, scheduleTarget.travel_buffer_minutes || 0, branchNameById);
  }, [scheduleTarget, scheduleShifts, branchNameById]);

  useEffect(() => {
    if (!editing?.id || editorTab !== 'preview') return;
    let active = true;
    adminApi
      .getStaffEffectiveServices(editing.id, previewBranchId ? Number(previewBranchId) : null)
      .then((res) => {
        if (active) setEffectivePreview(res);
      })
      .catch(() => {
        if (active) setEffectivePreview(null);
      });
    return () => {
      active = false;
    };
  }, [adminApi, editing?.id, editorTab, previewBranchId]);

  const openNew = () => {
    const preselectedBranch =
      activeBranchId != null
        ? [Number(activeBranchId)]
        : branches.length === 1
        ? [Number(branches[0].id)]
        : [];
    const form = {
      ...EMPTY_FORM,
      branchIds: preselectedBranch,
      services: [],
      shifts: [],
      breaks: [],
      categorySpecializations: [],
      exclusions: [],
    };
    setServerConflictBanner(null);
    setEffectivePreview(null);
    setImpactData(null);
    setShowAvatarUrlInput(false);
    setPreviewBranchId(preselectedBranch[0] ? String(preselectedBranch[0]) : '');
    setEditorTab('profile');
    setMultiBranchOptIn(Boolean(allowMultiBranchStaff));
    setActiveSpecCatId(null);
    setEditing(form);
    setInitialSnapshot(JSON.stringify(form));
  };

  const openEdit = async (member, initialTab = 'profile') => {
    const form = hydrateStaffForm(member);
    setServerConflictBanner(null);
    setEditorTab(initialTab);
    setEffectivePreview(null);
    setImpactData(null);
    setShowAvatarUrlInput(false);
    setPreviewBranchId(form.branchIds[0] ? String(form.branchIds[0]) : '');
    setMultiBranchOptIn(Boolean(allowMultiBranchStaff) || form.branchIds.length > 1);
    const firstCatId =
      form.categorySpecializations.length > 0
        ? Number(form.categorySpecializations[0].category_id)
        : null;
    setActiveSpecCatId(firstCatId);
    setEditing(form);
    setInitialSnapshot(JSON.stringify(form));
    try {
      const impact = await adminApi.getStaffImpact(member.id);
      setImpactData(impact);
    } catch {
      setImpactData(null);
    }
  };

  const openDuplicate = (member) => {
    const base = hydrateStaffForm(member);
    const cloned = {
      ...base,
      id: null,
      display_name: `${base.display_name} (Copy)`,
      email: '',
    };
    setServerConflictBanner(null);
    setEditorTab('profile');
    setEffectivePreview(null);
    setImpactData(null);
    setShowAvatarUrlInput(false);
    setPreviewBranchId(cloned.branchIds[0] ? String(cloned.branchIds[0]) : '');
    setMultiBranchOptIn(Boolean(allowMultiBranchStaff) || cloned.branchIds.length > 1);
    setActiveSpecCatId(cloned.categorySpecializations[0]?.category_id ?? null);
    setEditing(cloned);
    setInitialSnapshot(JSON.stringify(EMPTY_FORM));
    notify(`Creating a copy of ${member.display_name}. Review name, email, and branch before saving.`, 'info');
  };

  const openDetails = async (member) => {
    setDetailTarget(member);
    setDetailImpact(null);
    try {
      const impact = await adminApi.getStaffImpact(member.id);
      setDetailImpact(impact);
    } catch {
      setDetailImpact(null);
    }
  };

  const openScheduleModal = (member) => {
    const memberBranches = (member.branchIds || []).map(Number);
    const defaultBrId =
      (activeBranchId && memberBranches.includes(Number(activeBranchId)) ? Number(activeBranchId) : null) ||
      memberBranches[0] ||
      branches[0]?.id ||
      1;
    const shiftsCopy = (member.shifts || []).map((sh) => ({
      branch_id: Number(sh.branch_id),
      day_of_week: Number(sh.day_of_week),
      start_time: normalizeHHMM(sh.start_time),
      end_time: normalizeHHMM(sh.end_time),
      is_overnight: Boolean(sh.is_overnight),
    }));
    const breaksCopy = (member.breaks || []).map((br) => ({
      day_of_week: br.day_of_week != null ? Number(br.day_of_week) : 1,
      start_time: normalizeHHMM(br.start_time),
      end_time: normalizeHHMM(br.end_time),
      label: br.label || 'Break',
    }));
    const firstBrShift = shiftsCopy.find((s) => Number(s.branch_id) === Number(defaultBrId));
    setScheduleApplyRange({
      start: firstBrShift ? firstBrShift.start_time : '09:00',
      end: firstBrShift ? firstBrShift.end_time : '17:00',
    });
    setScheduleTarget(member);
    setScheduleBranchId(Number(defaultBrId));
    setScheduleShifts(shiftsCopy);
    setScheduleBreaks(breaksCopy);
    setShowAdvancedSchedule(false);
  };

  const saveQuickSchedule = async () => {
    if (!scheduleTarget) return;
    if (scheduleModalConflicts.length > 0) {
      notify(scheduleModalConflicts[0].message, 'error');
      return;
    }
    setScheduleSaving(true);
    try {
      await adminApi.saveStaff({
        id: Number(scheduleTarget.id),
        shifts: scheduleShifts.map((sh) => ({
          ...sh,
          branch_id: Number(sh.branch_id),
          day_of_week: Number(sh.day_of_week),
          start_time: `${normalizeHHMM(sh.start_time)}:00`,
          end_time: `${normalizeHHMM(sh.end_time)}:00`,
        })),
        breaks: scheduleBreaks.map((br) => ({
          ...br,
          day_of_week: Number(br.day_of_week),
          start_time: `${normalizeHHMM(br.start_time)}:00`,
          end_time: `${normalizeHHMM(br.end_time)}:00`,
        })),
      });
      notify(`Work schedule updated for ${scheduleTarget.display_name}.`, 'success');
      if (detailTarget?.id === scheduleTarget.id) {
        setDetailTarget((prev) => (prev ? { ...prev, shifts: scheduleShifts, breaks: scheduleBreaks } : prev));
      }
      setScheduleTarget(null);
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to save work schedule.', 'error');
    } finally {
      setScheduleSaving(false);
    }
  };

  const openIntegrityReview = async () => {
    setIntegrityOpen(true);
    setIntegrityLoading(true);
    try {
      const report = await adminApi.getStaffIntegrity();
      setIntegrityReport(report);
      const defaults = {};
      for (const issue of report?.shiftIssues || []) {
        const branchIds = issue.branchIds || [];
        if (branchIds.length > 0) {
          defaults[issue.staffId] = branchIds[0];
        }
      }
      setRepairBranchSelection(defaults);
    } catch (err) {
      notify(err.message || 'Unable to load staff integrity report.', 'error');
      setIntegrityReport(null);
    } finally {
      setIntegrityLoading(false);
    }
  };

  const handleRepairShifts = async (staffId, staffName) => {
    const keepBranchId = repairBranchSelection[staffId];
    setRepairingStaffId(staffId);
    try {
      await adminApi.repairStaffShifts(staffId, keepBranchId ? { keepBranchId: Number(keepBranchId) } : {});
      notify(`Repaired duplicate/conflicting shifts for ${staffName}.`, 'success');
      await onReload();
      await openIntegrityReview();
    } catch (err) {
      notify(err.message || 'Unable to repair shifts.', 'error');
    } finally {
      setRepairingStaffId(null);
    }
  };

  const toggleStaffActive = async (member, nextActive) => {
    try {
      await adminApi.saveStaff({
        id: Number(member.id),
        display_name: member.display_name,
        is_active: nextActive,
      });
      notify(`${member.display_name} ${nextActive ? 'activated' : 'deactivated'}.`, 'success');
      if (detailTarget?.id === member.id) {
        setDetailTarget((prev) => (prev ? { ...prev, is_active: nextActive } : prev));
      }
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to update status.', 'error');
    }
  };

  const handleToggleReviewVisibility = async (review) => {
    if (!adminApi.moderateReview) return;
    const nextStatus = review.status === 'hidden' ? 'published' : 'hidden';
    setModeratingReviewId(review.id);
    try {
      await adminApi.moderateReview(review.id, { status: nextStatus });
      notify(`Review ${nextStatus === 'hidden' ? 'hidden from customers' : 'published'}.`, 'success');
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to update review visibility.', 'error');
    } finally {
      setModeratingReviewId(null);
    }
  };

  const closeModal = () => {
    setEditing(null);
    setServerConflictBanner(null);
    setInitialSnapshot('');
    setEffectivePreview(null);
    setImpactData(null);
    setActiveSpecCatId(null);
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    if (!editing || savingRef.current) return;
    if (!editing.display_name.trim()) {
      setEditorTab('profile');
      notify(`${staffSingular} name is required.`, 'error');
      return;
    }
    if (!editing.branchIds || editing.branchIds.length === 0) {
      setEditorTab('profile');
      notify(`Select at least one explicit branch for this ${staffSingular.toLowerCase()}.`, 'error');
      return;
    }
    const blockingTypes = new Set(['overlap', 'same_branch_overlap', 'duplicate', 'invalid_duration', 'invalid_overnight', 'travel_buffer']);
    const blockingErrors = shiftConflicts.filter((c) => blockingTypes.has(c.type));
    if (blockingErrors.length > 0) {
      setEditorTab('schedule');
      notify(
        blockingErrors[0].message || `Cannot save: ${blockingErrors.length} shift conflict(s) detected.`,
        'error'
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setServerConflictBanner(null);
    try {
      const payload = {
        ...editing,
        id: editing.id ? Number(editing.id) : undefined,
        display_name: editing.display_name.trim(),
        avatar_url: editing.avatar_url || null,
        experience_years: editing.experience_years === '' ? null : Number(editing.experience_years),
        max_daily_appointments: editing.max_daily_appointments === '' ? null : Number(editing.max_daily_appointments),
        travel_buffer_minutes: Number(editing.travel_buffer_minutes || 0),
        shifts: editing.shifts.map((sh) => ({
          ...sh,
          branch_id: Number(sh.branch_id),
          day_of_week: Number(sh.day_of_week),
          start_time: `${normalizeHHMM(sh.start_time)}:00`,
          end_time: `${normalizeHHMM(sh.end_time)}:00`,
        })),
        breaks: editing.breaks.map((br) => ({
          ...br,
          day_of_week: Number(br.day_of_week),
          start_time: `${normalizeHHMM(br.start_time)}:00`,
          end_time: `${normalizeHHMM(br.end_time)}:00`,
        })),
      };
      const saved = await adminApi.saveStaff(payload);
      const resolvedId = editing.id ? Number(editing.id) : saved?.id ? Number(saved.id) : null;
      notify(editing.id ? `${staffSingular} updated.` : `${staffSingular} created.`, 'success');
      const nextForm = { ...editing, id: resolvedId };
      setEditing(nextForm);
      setInitialSnapshot(JSON.stringify(nextForm));
      await onReload();
    } catch (err) {
      if (err?.conflicts?.length) {
        setServerConflictBanner({
          message: err.message,
          conflicts: err.conflicts,
        });
        setEditorTab('schedule');
      }
      notify(err.message, 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Avatar upload inside the compact circular picker
  const handleAvatarFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      notify('Image must be under 1.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEditing((p) => (p ? { ...p, avatar_url: reader.result } : p));
      }
    };
    reader.readAsDataURL(file);
  };

  const selectSingleBranch = (branchId) => {
    const id = Number(branchId);
    setEditing((prev) => ({
      ...prev,
      branchIds: Number.isFinite(id) && id > 0 ? [id] : [],
    }));
  };

  const toggleBranch = (branchId) => {
    const id = Number(branchId);
    setEditing((prev) => ({
      ...prev,
      branchIds: prev.branchIds.includes(id)
        ? prev.branchIds.filter((x) => x !== id)
        : [...prev.branchIds, id],
    }));
  };

  const toggleMultiBranchMode = (checked) => {
    setMultiBranchOptIn(checked);
    if (!checked && editing && editing.branchIds.length > 1) {
      setEditing((prev) => ({ ...prev, branchIds: [prev.branchIds[0]] }));
    }
  };

  // Category -> Service specialization helpers matching screenshot workflow
  const assignOrFocusCategory = (categoryId) => {
    const cid = Number(categoryId);
    setActiveSpecCatId(cid);
    setEditing((prev) => {
      if (!prev) return prev;
      const alreadyAssigned = prev.categorySpecializations.some((c) => Number(c.category_id) === cid);
      if (alreadyAssigned) return prev;
      const catServices = servicesByCategoryId.get(cid) || [];
      const activeIds = catServices.filter((s) => !isServiceInactive(s)).map((s) => Number(s.id));
      const existingDirectIds = new Set(prev.services.map((s) => Number(s.service_id)));
      const newDirectRows = activeIds
        .filter((sid) => !existingDirectIds.has(sid))
        .map((sid) => ({ service_id: sid, custom_price_minor: null, custom_duration_minutes: null }));
      const catServiceIdSet = new Set(catServices.map((s) => Number(s.id)));
      return {
        ...prev,
        categorySpecializations: [
          ...prev.categorySpecializations,
          { category_id: cid, branch_id: null, auto_inherit_new_services: false, assigned_at: new Date().toISOString() },
        ],
        services: [...prev.services, ...newDirectRows],
        exclusions: prev.exclusions.filter((ex) => !catServiceIdSet.has(Number(ex.service_id))),
      };
    });
  };

  const removeCategorySpec = (categoryId) => {
    const cid = Number(categoryId);
    const catServices = servicesByCategoryId.get(cid) || [];
    const catSvcIds = new Set(catServices.map((s) => Number(s.id)));
    if (editing && Number(activeSpecCatId) === cid) {
      const remaining = editing.categorySpecializations.filter((c) => Number(c.category_id) !== cid);
      setActiveSpecCatId(remaining[0] ? Number(remaining[0].category_id) : null);
    }
    setEditing((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        categorySpecializations: prev.categorySpecializations.filter((c) => Number(c.category_id) !== cid),
        services: prev.services.filter((s) => !catSvcIds.has(Number(s.service_id))),
        exclusions: prev.exclusions.filter((ex) => !catSvcIds.has(Number(ex.service_id))),
      };
    });
  };

  const toggleServiceInSpec = (svc) => {
    const sid = Number(svc.id);
    setEditing((prev) => {
      if (!prev) return prev;
      const currentlyChecked = isServiceCheckedForForm(prev, svc);
      if (currentlyChecked) {
        // Uncheck -> remove direct & explicitly exclude so backend never inherits it back
        return {
          ...prev,
          services: prev.services.filter((s) => Number(s.service_id) !== sid),
          exclusions: prev.exclusions.some((ex) => Number(ex.service_id) === sid)
            ? prev.exclusions
            : [...prev.exclusions, { service_id: sid, branch_id: null, reason: '' }],
        };
      }
      // Check -> remove exclusion & add direct assignment
      return {
        ...prev,
        exclusions: prev.exclusions.filter((ex) => Number(ex.service_id) !== sid),
        services: prev.services.some((s) => Number(s.service_id) === sid)
          ? prev.services
          : [...prev.services, { service_id: sid, custom_price_minor: null, custom_duration_minutes: null }],
      };
    });
  };

  const setAllServicesInCategory = (cid, selectAll) => {
    const catServices = servicesByCategoryId.get(Number(cid)) || [];
    const catSvcIds = new Set(catServices.map((s) => Number(s.id)));
    setEditing((prev) => {
      if (!prev) return prev;
      if (selectAll) {
        const activeIds = catServices.filter((s) => !isServiceInactive(s)).map((s) => Number(s.id));
        const existingDirect = new Set(prev.services.map((s) => Number(s.service_id)));
        const addRows = activeIds
          .filter((id) => !existingDirect.has(id))
          .map((id) => ({ service_id: id, custom_price_minor: null, custom_duration_minutes: null }));
        return {
          ...prev,
          services: [...prev.services, ...addRows],
          exclusions: prev.exclusions.filter((ex) => !catSvcIds.has(Number(ex.service_id))),
        };
      }
      // Deselect all -> remove direct & exclude all in this category
      const existingExcl = new Set(prev.exclusions.map((e) => Number(e.service_id)));
      const addExcls = catServices
        .filter((s) => !existingExcl.has(Number(s.id)))
        .map((s) => ({ service_id: Number(s.id), branch_id: null, reason: '' }));
      return {
        ...prev,
        services: prev.services.filter((s) => !catSvcIds.has(Number(s.service_id))),
        exclusions: [...prev.exclusions, ...addExcls],
      };
    });
  };

  const toggleCategoryAutoInherit = (categoryId) => {
    const id = Number(categoryId);
    setEditing((prev) => ({
      ...prev,
      categorySpecializations: prev.categorySpecializations.map((c) =>
        Number(c.category_id) === id ? { ...c, auto_inherit_new_services: !c.auto_inherit_new_services } : c
      ),
    }));
  };

  const toggleDirectService = (serviceId) => {
    const id = Number(serviceId);
    setEditing((prev) => {
      const exists = prev.services.some((s) => Number(s.service_id) === id);
      return {
        ...prev,
        services: exists
          ? prev.services.filter((s) => Number(s.service_id) !== id)
          : [...prev.services, { service_id: id, custom_price_minor: null, custom_duration_minutes: null }],
        exclusions: exists ? prev.exclusions : prev.exclusions.filter((e) => Number(e.service_id) !== id),
      };
    });
  };

  const updateServiceOverride = (serviceId, field, value) => {
    const id = Number(serviceId);
    setEditing((prev) => ({
      ...prev,
      services: prev.services.map((s) =>
        Number(s.service_id) === id ? { ...s, [field]: value === '' ? null : Number(value) } : s
      ),
    }));
  };

  const toggleExclusion = (serviceId) => {
    const id = Number(serviceId);
    setEditing((prev) => {
      const exists = prev.exclusions.some((e) => Number(e.service_id) === id);
      return {
        ...prev,
        exclusions: exists
          ? prev.exclusions.filter((e) => Number(e.service_id) !== id)
          : [...prev.exclusions, { service_id: id, branch_id: null, reason: '' }],
      };
    });
  };

  const updateExclusionReason = (serviceId, reason) => {
    const id = Number(serviceId);
    setEditing((prev) => ({
      ...prev,
      exclusions: prev.exclusions.map((e) => (Number(e.service_id) === id ? { ...e, reason } : e)),
    }));
  };

  const addShift = (dow) => {
    const defaultBranchId = editing.branchIds[0] || branches[0]?.id || 1;
    setEditing((prev) => ({
      ...prev,
      shifts: [...prev.shifts, { branch_id: Number(defaultBranchId), day_of_week: dow, start_time: '09:00', end_time: '17:00', is_overnight: false }],
    }));
  };

  const copyDayToAllWeekdays = (sourceDow) => {
    const srcShifts = editing.shifts.filter((s) => Number(s.day_of_week) === Number(sourceDow));
    if (!srcShifts.length) {
      notify('Add at least one shift on the source day first.', 'info');
      return;
    }
    const targetDays = [1, 2, 3, 4, 5].filter((d) => d !== Number(sourceDow));
    setEditing((prev) => ({
      ...prev,
      shifts: [
        ...prev.shifts.filter((s) => !targetDays.includes(Number(s.day_of_week))),
        ...targetDays.flatMap((d) => srcShifts.map((sh) => ({ ...sh, day_of_week: d }))),
      ],
    }));
    notify('Copied shifts to Mon–Fri.', 'success');
  };

  const copyFromBranchHours = () => {
    const branchId = editing.branchIds[0] || branches[0]?.id;
    const branch = branchById.get(Number(branchId));
    const hours = branch?.operatingHours || branch?.operating_hours || [];
    if (!branch || !hours.length) {
      notify('Selected branch has no operating hours configured.', 'warning');
      return;
    }
    const nextShifts = hours
      .filter((h) => !h.is_closed)
      .map((h) => ({
        branch_id: Number(branch.id),
        day_of_week: Number(h.day_of_week),
        start_time: normalizeHHMM(h.open_time),
        end_time: normalizeHHMM(h.close_time),
        is_overnight: Boolean(h.is_overnight),
      }));
    setEditing((prev) => ({ ...prev, shifts: nextShifts }));
    notify(`Copied operating hours from ${branch.name}. Review and save.`, 'success');
  };

  const addBreak = (dow) => {
    setEditing((prev) => ({
      ...prev,
      breaks: [...prev.breaks, { day_of_week: dow, start_time: '13:00', end_time: '13:30', label: 'Lunch Break' }],
    }));
  };

  const submitTimeOff = async (e) => {
    e.preventDefault();
    if (!editing?.id || !timeOffForm.start_date || !timeOffForm.end_date) return;
    try {
      await adminApi.addStaffTimeOff(editing.id, {
        ...timeOffForm,
        branch_id: editing.branchIds[0] || null,
      });
      notify('Time off recorded.', 'success');
      setTimeOffForm({ start_date: '', end_date: '', reason: '' });
      await onReload();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  // Focused schedule modal helpers
  const scheduleBranch = branchById.get(Number(scheduleBranchId));
  const scheduleDaysOnCount = useMemo(() => {
    const set = new Set(
      scheduleShifts
        .filter((s) => Number(s.branch_id) === Number(scheduleBranchId))
        .map((s) => Number(s.day_of_week))
    );
    return set.size;
  }, [scheduleShifts, scheduleBranchId]);

  const toggleScheduleDay = (dow) => {
    const bid = Number(scheduleBranchId);
    setScheduleShifts((prev) => {
      const exists = prev.some((s) => Number(s.branch_id) === bid && Number(s.day_of_week) === dow);
      if (exists) {
        return prev.filter((s) => !(Number(s.branch_id) === bid && Number(s.day_of_week) === dow));
      }
      const brHours = getBranchDayHours(scheduleBranch, dow);
      const start = scheduleApplyRange.start || (!brHours?.closed && brHours?.open) || '09:00';
      const end = scheduleApplyRange.end || (!brHours?.closed && brHours?.close) || '17:00';
      return [...prev, { branch_id: bid, day_of_week: dow, start_time: start, end_time: end, is_overnight: false }];
    });
  };

  const updateScheduleDayTime = (dow, field, value) => {
    const bid = Number(scheduleBranchId);
    setScheduleShifts((prev) =>
      prev.map((s) =>
        Number(s.branch_id) === bid && Number(s.day_of_week) === dow ? { ...s, [field]: value } : s
      )
    );
  };

  const applyRangeToSelectedDays = (nextRange) => {
    setScheduleApplyRange(nextRange);
    const bid = Number(scheduleBranchId);
    setScheduleShifts((prev) =>
      prev.map((s) =>
        Number(s.branch_id) === bid ? { ...s, start_time: nextRange.start, end_time: nextRange.end } : s
      )
    );
  };

  const scheduleSelectAllDays = () => {
    const bid = Number(scheduleBranchId);
    setScheduleShifts((prev) => {
      const otherBranches = prev.filter((s) => Number(s.branch_id) !== bid);
      return [
        ...otherBranches,
        ...DAYS.map((d) => ({
          branch_id: bid,
          day_of_week: d.dow,
          start_time: scheduleApplyRange.start || '09:00',
          end_time: scheduleApplyRange.end || '17:00',
          is_overnight: false,
        })),
      ];
    });
  };

  const scheduleClearDays = () => {
    const bid = Number(scheduleBranchId);
    setScheduleShifts((prev) => prev.filter((s) => Number(s.branch_id) !== bid));
  };

  const scheduleApplyDefaultBranchHours = () => {
    const bid = Number(scheduleBranchId);
    const br = branchById.get(bid);
    const hours = br?.operatingHours || br?.operating_hours || [];
    if (!br || !hours.length) {
      notify('This branch has no operating hours configured.', 'warning');
      return;
    }
    setScheduleShifts((prev) => {
      const otherBranches = prev.filter((s) => Number(s.branch_id) !== bid);
      const next = hours
        .filter((h) => !h.is_closed)
        .map((h) => ({
          branch_id: bid,
          day_of_week: Number(h.day_of_week),
          start_time: normalizeHHMM(h.open_time),
          end_time: normalizeHHMM(h.close_time),
          is_overnight: Boolean(h.is_overnight),
        }));
      return [...otherBranches, ...next];
    });
    notify(`Applied default hours from ${br.name}.`, 'info');
  };

  const scrollCategoryTabs = (delta) => {
    if (catScrollRef.current) {
      catScrollRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    }
  };

  const activeBranchName = activeBranchId ? branchNameById.get(Number(activeBranchId)) : null;

  // Derived active category info for Specialization picker
  const assignedCatIds = editing ? editing.categorySpecializations.map((c) => Number(c.category_id)) : [];
  const effectiveActiveCatId =
    activeSpecCatId && assignedCatIds.includes(Number(activeSpecCatId))
      ? Number(activeSpecCatId)
      : assignedCatIds[0] ?? null;
  const activeCatObj = effectiveActiveCatId != null ? categoryById.get(effectiveActiveCatId) : null;
  const activeCatServices = effectiveActiveCatId != null ? servicesByCategoryId.get(effectiveActiveCatId) || [] : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <PageHeader
        title={screenHints.staffTitle || staffPlural}
        description={
          screenHints.staffSubtitle ||
          (activeBranchName
            ? `Manage team members assigned to ${activeBranchName}`
            : `Manage your ${staffPlural.toLowerCase()}, specializations, and schedules`)
        }
        badge={
          activeBranchName ? (
            <span className={common.branchChip}>
              <Building2 size={12} aria-hidden="true" /> {activeBranchName}
            </span>
          ) : (
            <span className={`${common.branchChip} ${common.branchChipGlobal}`}>All Branches (HQ)</span>
          )
        }
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={common.btnSecondary} onClick={openIntegrityReview}>
              <ShieldCheck size={15} /> Integrity Review
            </button>
            <button type="button" className={common.btnPrimary} onClick={openNew}>
              <UserPlus size={15} /> Add {staffSingular}
            </button>
          </div>
        }
      />

      {/* 4 KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
        }}
      >
        {[
          { label: `Total ${staffPlural}`, value: directoryKpis.total, icon: Users, tone: 'var(--ub-primary)' },
          { label: `Active ${staffPlural}`, value: directoryKpis.active, icon: UserCheck, tone: 'var(--ub-success)' },
          { label: 'Available Today', value: directoryKpis.availableToday, icon: Calendar, tone: 'var(--ub-info, var(--ub-primary))' },
          { label: 'Avg. Rating', value: directoryKpis.avgRating ?? '—', icon: Star, tone: 'var(--ub-warning)' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={common.card}
              style={{
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  backgroundColor: 'var(--ub-bg-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: kpi.tone,
                  flexShrink: 0,
                }}
              >
                <Icon size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className={common.tabular} style={{ fontSize: '1.35rem', fontWeight: 700, lineHeight: 1.15 }}>
                  {kpi.value}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>{kpi.label}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter & Sort Toolbar Card */}
      <div className={common.card} style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '0 14px',
            borderBottomWidth: 1,
            borderBottomStyle: 'solid',
            borderBottomColor: 'var(--ub-border)',
          }}
        >
          <div style={{ display: 'flex', gap: 4 }}>
            {[
              { id: 'all', label: 'All', count: directoryKpis.total },
              { id: 'active', label: 'Active', count: directoryKpis.active },
              { id: 'inactive', label: 'Inactive', count: directoryKpis.inactive },
            ].map((tabItem) => {
              const active = statusFilter === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setStatusFilter(tabItem.id)}
                  style={{
                    background: 'transparent',
                    borderWidth: 0,
                    borderBottomWidth: 2,
                    borderBottomStyle: 'solid',
                    borderBottomColor: active ? 'var(--ub-primary)' : 'transparent',
                    color: active ? 'var(--ub-primary)' : 'var(--ub-text-muted)',
                    fontWeight: active ? 600 : 500,
                    fontSize: '0.84rem',
                    padding: '12px 10px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {tabItem.label}
                  <span
                    className={common.tabular}
                    style={{
                      fontSize: '0.72rem',
                      padding: '1px 7px',
                      borderRadius: 999,
                      backgroundColor: 'var(--ub-bg-subtle)',
                      color: active ? 'var(--ub-primary)' : 'var(--ub-text-muted)',
                    }}
                  >
                    {tabItem.count}
                  </span>
                </button>
              );
            })}
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 0' }}>
            <button
              type="button"
              className={viewMode === 'grid' ? common.btnPrimary : common.btnGhost}
              style={{ minHeight: 30, padding: '4px 8px' }}
              onClick={() => setViewMode('grid')}
              aria-label="Card grid view"
              title="Card grid view"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              className={viewMode === 'table' ? common.btnPrimary : common.btnGhost}
              style={{ minHeight: 30, padding: '4px 8px' }}
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              title="Table view"
            >
              <List size={14} />
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 14px',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 460 }}>
            <Search
              size={15}
              aria-hidden="true"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }}
            />
            <input
              type="search"
              className={common.input}
              style={{ paddingLeft: 32, minHeight: 36 }}
              placeholder={`Search ${staffPlural.toLowerCase()}...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--ub-text-subtle)', letterSpacing: '0.04em' }}>SORT</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {[
                { id: 'name', label: 'Name' },
                { id: 'rating', label: 'Rating' },
                { id: 'reviews', label: 'Reviews' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={sortBy === opt.id ? common.btnSecondary : common.btnGhost}
                  style={{
                    minHeight: 30,
                    padding: '4px 10px',
                    fontSize: '0.78rem',
                    fontWeight: sortBy === opt.id ? 600 : 500,
                    color: sortBy === opt.id ? 'var(--ub-text)' : 'var(--ub-text-muted)',
                  }}
                  onClick={() => {
                    if (sortBy === opt.id) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                    else {
                      setSortBy(opt.id);
                      setSortDir(opt.id === 'name' ? 'asc' : 'desc');
                    }
                  }}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                className={common.btnSecondary}
                style={{ minHeight: 30, width: 30, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                aria-label={`Toggle sort direction (${sortDir})`}
              >
                {sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
              </button>
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', whiteSpace: 'nowrap' }}>
              Showing <strong>{filteredStaff.length}</strong> of {scopedStaff.length}
            </span>
          </div>
        </div>
      </div>

      {/* Card Grid View (matches GlamAppoint screenshot) */}
      {viewMode === 'grid' && (
        filteredStaff.length === 0 ? (
          <div className={common.card} style={{ padding: 36, textAlign: 'center', color: 'var(--ub-text-muted)' }}>
            No {staffPlural.toLowerCase()} match the current scope and filter. Click &ldquo;Add {staffSingular}&rdquo; to create one with an explicit branch assignment.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
              gap: 14,
            }}
          >
            {filteredStaff.map((st) => {
              const stats = staffStatsById.get(Number(st.id)) || {
                reviewCount: 0,
                avgRating: null,
                daysOn: 0,
                eligibleServices: 0,
                todayShift: { on: false, label: 'Off' },
              };
              const conflicts = findShiftConflicts(st.shifts || [], st.travel_buffer_minutes || 0, branchNameById);
              return (
                <div
                  key={st.id}
                  className={common.card}
                  style={{
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    minWidth: 0,
                  }}
                >
                  {/* Card Header */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        overflow: 'hidden',
                        flexShrink: 0,
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: 'var(--ub-border)',
                      }}
                    >
                      <MediaFrame src={st.avatar_url} alt={st.display_name} fallbackLabel={st.display_name} variant="avatar" height={48} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.96rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {st.display_name}
                        </div>
                        <span
                          className={`${common.statusText} ${st.is_active ? common.statusConfirmed : common.statusNeutral}`}
                          style={{ fontSize: '0.7rem', padding: '2px 8px', flexShrink: 0 }}
                        >
                          {st.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4, alignItems: 'center' }}>
                        <span
                          className={common.mono}
                          style={{
                            fontSize: '0.68rem',
                            color: 'var(--ub-text-muted)',
                            backgroundColor: 'var(--ub-bg-subtle)',
                            padding: '2px 6px',
                            borderRadius: 6,
                          }}
                        >
                          {formatStaffCode(st)}
                        </span>
                        {st.title && (
                          <span
                            style={{
                              fontSize: '0.7rem',
                              fontWeight: 500,
                              color: 'var(--ub-primary)',
                              backgroundColor: 'var(--ub-bg-subtle)',
                              padding: '2px 7px',
                              borderRadius: 6,
                            }}
                          >
                            {st.title}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bio */}
                  <div
                    style={{
                      fontSize: '0.8125rem',
                      color: 'var(--ub-text-muted)',
                      lineHeight: 1.45,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      minHeight: 36,
                    }}
                  >
                    {st.bio || `No bio provided yet for this ${staffSingular.toLowerCase()}.`}
                  </div>

                  {/* Rating + Today's Shift */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: '0.78rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Star
                        size={13}
                        fill={stats.avgRating != null ? 'var(--ub-warning)' : 'none'}
                        color={stats.avgRating != null ? 'var(--ub-warning)' : 'var(--ub-text-subtle)'}
                      />
                      <strong>{stats.avgRating != null ? stats.avgRating : '—'}</strong>
                      <span style={{ color: 'var(--ub-text-muted)' }}>({stats.reviewCount} review{stats.reviewCount === 1 ? '' : 's'})</span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: stats.todayShift.on ? 'var(--ub-text-muted)' : 'var(--ub-warning)' }}>
                      <Clock size={12} />
                      Today: {stats.todayShift.label}
                    </span>
                  </div>

                  {/* Branch / Conflict Chips (only when useful) */}
                  {(branches.length > 1 || conflicts.length > 0 || !st.customer_visible) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      {branches.length > 1 && (
                        <BranchBadge branchIds={st.branchIds || []} branches={branches} warnEmpty />
                      )}
                      {!st.customer_visible && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-muted)' }}>Hidden online</span>
                      )}
                      {conflicts.length > 0 && (
                        <button
                          type="button"
                          onClick={openIntegrityReview}
                          style={{
                            borderWidth: 0,
                            background: 'transparent',
                            padding: 0,
                            fontSize: '0.72rem',
                            color: 'var(--ub-danger)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer',
                          }}
                        >
                          <AlertTriangle size={12} /> {conflicts.length} shift conflict{conflicts.length === 1 ? '' : 's'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* 3-Stat Strip */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      backgroundColor: 'var(--ub-bg-subtle)',
                      borderRadius: 10,
                      padding: '8px 6px',
                      textAlign: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.64rem', fontWeight: 600, color: 'var(--ub-text-subtle)', letterSpacing: '0.04em' }}>REVIEWS</div>
                      <div className={common.tabular} style={{ fontSize: '0.95rem', fontWeight: 700, marginTop: 2 }}>{stats.reviewCount}</div>
                    </div>
                    <div style={{ borderLeftWidth: 1, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-border)', borderRightWidth: 1, borderRightStyle: 'solid', borderRightColor: 'var(--ub-border)' }}>
                      <div style={{ fontSize: '0.64rem', fontWeight: 600, color: 'var(--ub-text-subtle)', letterSpacing: '0.04em' }}>SERVICES</div>
                      <div className={common.tabular} style={{ fontSize: '0.95rem', fontWeight: 700, marginTop: 2 }}>{stats.eligibleServices}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.64rem', fontWeight: 600, color: 'var(--ub-text-subtle)', letterSpacing: '0.04em' }}>DAYS ON</div>
                      <div className={common.tabular} style={{ fontSize: '0.95rem', fontWeight: 700, marginTop: 2 }}>{stats.daysOn}</div>
                    </div>
                  </div>

                  {/* Card Footer Action Bar */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 'auto' }}>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ flex: 1, minHeight: 32, padding: '4px 8px', fontSize: '0.78rem' }}
                      onClick={() => openDetails(st)}
                    >
                      Manage
                    </button>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ flex: 1, minHeight: 32, padding: '4px 8px', fontSize: '0.78rem' }}
                      onClick={() => openScheduleModal(st)}
                    >
                      Schedule
                    </button>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ flex: 1, minHeight: 32, padding: '4px 8px', fontSize: '0.78rem' }}
                      onClick={() => openEdit(st)}
                    >
                      Edit
                    </button>
                    <div style={{ paddingLeft: 4 }}>
                      <ToggleSwitch
                        checked={Boolean(st.is_active)}
                        label={`${st.is_active ? 'Deactivate' : 'Activate'} ${st.display_name}`}
                        onChange={(nextActive) => {
                          if (!nextActive) setConfirmDeactivate(st);
                          else toggleStaffActive(st, true);
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Table View (preserved) */}
      {viewMode === 'table' && (
        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>{staffSingular}</th>
                <th>Role / Title</th>
                <th>Assigned Branches</th>
                <th>Categories / Direct</th>
                <th>Exclusions</th>
                <th>Shifts</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredStaff.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ color: 'var(--ub-text-muted)', padding: 24, textAlign: 'center' }}>
                    No {staffPlural.toLowerCase()} match the current scope and filter. Click &ldquo;Add {staffSingular}&rdquo; to create one with an explicit branch assignment.
                  </td>
                </tr>
              )}
              {filteredStaff.map((st) => {
                const noShifts = !(st.shifts || []).length;
                const conflicts = findShiftConflicts(st.shifts || [], st.travel_buffer_minutes || 0, branchNameById);
                return (
                  <tr key={st.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            overflow: 'hidden',
                            flexShrink: 0,
                            borderWidth: 1,
                            borderStyle: 'solid',
                            borderColor: 'var(--ub-border)',
                          }}
                        >
                          <MediaFrame src={st.avatar_url} alt={st.display_name} fallbackLabel={st.display_name} variant="avatar" height={34} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{st.display_name}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-muted)' }}>
                            {formatStaffCode(st)}{!st.customer_visible ? ' · Hidden online' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>{st.title || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <BranchBadge branchIds={st.branchIds || []} branches={branches} warnEmpty />
                        {conflicts.length > 0 && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--ub-danger)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <AlertTriangle size={12} /> {conflicts.length} shift conflict{conflicts.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={common.tabular}>
                      {(st.categorySpecializations || []).length} cat / {(st.services || []).length} direct
                    </td>
                    <td className={common.tabular}>{(st.exclusions || st.excludedServiceIds || []).length}</td>
                    <td className={common.tabular}>
                      {noShifts ? (
                        <span style={{ color: 'var(--ub-warning)' }}>0 shifts</span>
                      ) : (
                        `${st.shifts.length} shifts`
                      )}
                    </td>
                    <td>
                      <span className={`${common.statusText} ${st.is_active ? common.statusConfirmed : common.statusNeutral}`}>
                        {st.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className={common.btnSecondary}
                          style={{ fontSize: '0.78rem', minHeight: 32, padding: '4px 10px' }}
                          onClick={() => openDetails(st)}
                        >
                          <Eye size={13} /> Manage
                        </button>
                        <ActionMenu
                          ariaLabel={`Actions for ${st.display_name}`}
                          items={[
                            { label: 'Edit Profile & Specializations', onClick: () => openEdit(st) },
                            { label: 'Manage Work Schedule', onClick: () => openScheduleModal(st) },
                            { label: 'Duplicate as New', onClick: () => openDuplicate(st) },
                            ...(conflicts.length > 0
                              ? [{ label: 'Review & Repair Shifts', onClick: openIntegrityReview }]
                              : []),
                            st.is_active
                              ? { label: 'Deactivate', destructive: true, onClick: () => setConfirmDeactivate(st) }
                              : { label: 'Activate', onClick: () => toggleStaffActive(st, true) },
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

      {/* Add / Edit Professional Modal — matches GlamAppoint screenshots */}
      <Modal
        open={Boolean(editing)}
        onClose={closeModal}
        title={editing?.id ? `Edit ${staffSingular}` : `Add New ${staffSingular}`}
        subtitle={
          editing?.id
            ? 'Update profile, role, and service specializations.'
            : `Create a team member and assign the services they offer.`
        }
        size="lg"
        isDirty={isDirty}
        closeDisabled={saving}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={closeModal} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={common.btnPrimary} onClick={handleSave} disabled={saving}>
              <Check size={15} /> {saving ? 'Saving...' : editing?.id ? 'Save' : 'Create'}
            </button>
          </>
        }
      >
        {editing && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {impactData && impactData.upcomingCount > 0 && (
              <div
                className={common.card}
                style={{
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  borderLeftWidth: 3,
                  borderLeftStyle: 'solid',
                  borderLeftColor: 'var(--ub-warning)',
                }}
              >
                <AlertTriangle size={16} color="var(--ub-warning)" />
                <span style={{ fontSize: '0.8125rem' }}>
                  <strong>Booking impact:</strong> {impactData.upcomingCount} upcoming appointment(s) are assigned to this {staffSingular.toLowerCase()}. Review before changing branch or service eligibility.
                </span>
              </div>
            )}

            {(shiftConflicts.length > 0 || serverConflictBanner) && (
              <div
                className={common.card}
                style={{
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  borderLeftWidth: 3,
                  borderLeftStyle: 'solid',
                  borderLeftColor: 'var(--ub-danger)',
                }}
              >
                <AlertTriangle size={16} color="var(--ub-danger)" style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <strong>
                    {shiftConflicts.length > 0
                      ? `${shiftConflicts.length} shift conflict${shiftConflicts.length === 1 ? '' : 's'} detected:`
                      : 'Schedule conflict reported by server:'}
                  </strong>
                  {shiftConflicts.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: 16 }}>
                      {shiftConflicts.slice(0, 5).map((c, idx) => (
                        <li key={idx}>{c.message}</li>
                      ))}
                    </ul>
                  ) : (
                    <span>{serverConflictBanner?.message}</span>
                  )}
                </div>
              </div>
            )}

            {/* Compact Tab Navigation */}
            <div
              style={{
                display: 'flex',
                gap: 6,
                flexWrap: 'wrap',
                borderBottomWidth: 1,
                borderBottomStyle: 'solid',
                borderBottomColor: 'var(--ub-border)',
                paddingBottom: 10,
              }}
            >
              {[
                { id: 'profile', label: 'Profile & Specializations' },
                { id: 'overrides', label: 'Contact & Overrides' },
                { id: 'schedule', label: `Work Schedule${shiftConflicts.length ? ` (${shiftConflicts.length}!)` : ''}` },
                { id: 'preview', label: 'Effective Preview' },
                ...(editing.id ? [{ id: 'timeoff', label: 'Time Off' }] : []),
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={editorTab === t.id ? common.btnPrimary : common.btnSecondary}
                  style={{ fontSize: '0.78rem', minHeight: 32, padding: '4px 12px' }}
                  onClick={() => setEditorTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: Profile & Category -> Service Specializations (matches screenshots) */}
            {editorTab === 'profile' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Avatar + Full Name + Role Row */}
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <input
                      ref={avatarFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      onChange={handleAvatarFile}
                    />
                    <button
                      type="button"
                      onClick={() => avatarFileRef.current?.click()}
                      title="Upload portrait"
                      style={{
                        position: 'relative',
                        width: 68,
                        height: 68,
                        borderRadius: '50%',
                        padding: 0,
                        overflow: 'hidden',
                        borderWidth: 2,
                        borderStyle: 'solid',
                        borderColor: 'var(--ub-primary)',
                        backgroundColor: 'var(--ub-bg-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <MediaFrame
                        src={editing.avatar_url || null}
                        alt={editing.display_name || staffSingular}
                        fallbackLabel={editing.display_name || staffSingular}
                        variant="avatar"
                        height={64}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAvatarUrlInput((v) => !v)}
                      style={{
                        borderWidth: 0,
                        background: 'transparent',
                        fontSize: '0.68rem',
                        color: 'var(--ub-primary)',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      <Upload size={11} /> {showAvatarUrlInput ? 'Hide URL' : 'Photo URL'}
                    </button>
                  </div>

                  <div style={{ flex: 1, minWidth: 240, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                    <div className={common.fieldGroup}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className={common.label} style={{ margin: 0 }}>Full Name</label>
                        <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>Required</span>
                      </div>
                      <input
                        className={common.input}
                        value={editing.display_name}
                        onChange={(e) => setEditing((p) => ({ ...p, display_name: e.target.value }))}
                        placeholder={`e.g., Alex Morgan`}
                        required
                      />
                    </div>
                    <div className={common.fieldGroup}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className={common.label} style={{ margin: 0 }}>Role</label>
                        <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>Required</span>
                      </div>
                      <input
                        className={common.input}
                        value={editing.title}
                        onChange={(e) => setEditing((p) => ({ ...p, title: e.target.value }))}
                        placeholder={`e.g., Senior ${staffSingular}`}
                      />
                    </div>
                  </div>
                </div>

                {showAvatarUrlInput && (
                  <ImagePickerField
                    label="Portrait Image URL"
                    value={editing.avatar_url}
                    onChange={(url) => setEditing((p) => ({ ...p, avatar_url: url }))}
                    fallbackLabel={editing.display_name || staffSingular}
                    variant="avatar"
                  />
                )}

                {/* Bio with live counter */}
                <div className={common.fieldGroup}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className={common.label} style={{ margin: 0 }}>Bio</label>
                    <span
                      className={common.tabular}
                      style={{
                        fontSize: '0.7rem',
                        color: (editing.bio || '').length > 100 ? 'var(--ub-warning)' : 'var(--ub-text-subtle)',
                      }}
                    >
                      {(editing.bio || '').length}/100
                    </span>
                  </div>
                  <textarea
                    className={common.textarea}
                    rows={3}
                    placeholder="Background & experience..."
                    value={editing.bio}
                    onChange={(e) => setEditing((p) => ({ ...p, bio: e.target.value }))}
                  />
                </div>

                {/* Specialization (Category -> Services) Section — exact screenshot UX */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span className={common.label} style={{ margin: 0 }}>Specialization</span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>Required</span>
                    </div>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.74rem', gap: 5 }}
                      onClick={() => setSpecSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      title="Sort categories alphabetically"
                    >
                      {specSortDir === 'asc' ? 'A→Z' : 'Z→A'}
                      {specSortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                    </button>
                  </div>

                  <div
                    style={{
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: 'var(--ub-border)',
                      borderRadius: 12,
                      padding: 14,
                      backgroundColor: 'var(--ub-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 14,
                    }}
                  >
                    {/* Assign Specializations scrollable category tab bar */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>
                        ASSIGN SPECIALIZATIONS
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ub-text-muted)' }}>
                        Click a category to assign it and edit its services. Click × on an assigned pill below to remove it.
                      </div>
                      {sortedCategoriesForSpec.length === 0 ? (
                        <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', padding: '8px 0' }}>
                          No categories configured yet. Add categories in the Catalog tab first.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 30, width: 28, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            onClick={() => scrollCategoryTabs(-180)}
                            aria-label="Scroll categories left"
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <div
                            ref={catScrollRef}
                            style={{
                              display: 'flex',
                              gap: 6,
                              overflowX: 'auto',
                              scrollbarWidth: 'thin',
                              paddingBottom: 2,
                              flex: 1,
                              minWidth: 0,
                            }}
                          >
                            {sortedCategoriesForSpec.map((cat) => {
                              const cid = Number(cat.id);
                              const isAssigned = assignedCatIds.includes(cid);
                              const isFocused = effectiveActiveCatId === cid;
                              return (
                                <button
                                  key={cid}
                                  type="button"
                                  onClick={() => assignOrFocusCategory(cid)}
                                  style={{
                                    flexShrink: 0,
                                    whiteSpace: 'nowrap',
                                    minHeight: 32,
                                    padding: '5px 12px',
                                    borderRadius: 8,
                                    fontSize: '0.78rem',
                                    fontWeight: isAssigned ? 600 : 500,
                                    cursor: 'pointer',
                                    borderWidth: 1,
                                    borderStyle: 'solid',
                                    borderColor: isAssigned ? 'var(--ub-primary)' : 'var(--ub-border)',
                                    backgroundColor: isFocused
                                      ? 'var(--ub-primary)'
                                      : isAssigned
                                      ? 'var(--ub-primary-soft, var(--ub-bg-subtle))'
                                      : 'var(--ub-surface)',
                                    color: isFocused
                                      ? 'var(--ub-primary-contrast, #fff)'
                                      : isAssigned
                                      ? 'var(--ub-primary)'
                                      : 'var(--ub-text)',
                                    transition: 'all 0.14s ease',
                                  }}
                                >
                                  {cat.name}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 30, width: 28, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            onClick={() => scrollCategoryTabs(180)}
                            aria-label="Scroll categories right"
                          >
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Assigned Specializations removable pill strip */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>
                        ASSIGNED SPECIALIZATIONS
                      </div>
                      {assignedCatIds.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>
                          None selected yet. Tap a category above to assign it and pick its services.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {assignedCatIds.map((cid) => {
                            const cat = categoryById.get(cid);
                            const isFocused = effectiveActiveCatId === cid;
                            const catSvcs = servicesByCategoryId.get(cid) || [];
                            const checkedCount = catSvcs.filter((s) => isServiceCheckedForForm(editing, s)).length;
                            return (
                              <span
                                key={cid}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  padding: '4px 8px 4px 10px',
                                  borderRadius: 999,
                                  fontSize: '0.76rem',
                                  fontWeight: 600,
                                  borderWidth: 1,
                                  borderStyle: 'solid',
                                  borderColor: isFocused ? 'var(--ub-primary)' : 'var(--ub-border)',
                                  backgroundColor: isFocused ? 'var(--ub-primary)' : 'var(--ub-bg-subtle)',
                                  color: isFocused ? 'var(--ub-primary-contrast, #fff)' : 'var(--ub-primary)',
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => setActiveSpecCatId(cid)}
                                  style={{
                                    borderWidth: 0,
                                    background: 'transparent',
                                    color: 'inherit',
                                    font: 'inherit',
                                    cursor: 'pointer',
                                    padding: 0,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                >
                                  <span>{cat?.name || `Category #${cid}`}</span>
                                  <span style={{ opacity: 0.78, fontSize: '0.68rem' }}>
                                    ({checkedCount}/{catSvcs.length})
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeCategorySpec(cid)}
                                  aria-label={`Remove ${cat?.name || 'category'} specialization`}
                                  style={{
                                    borderWidth: 0,
                                    background: 'transparent',
                                    color: 'inherit',
                                    cursor: 'pointer',
                                    padding: 2,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    borderRadius: '50%',
                                  }}
                                >
                                  <X size={12} />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Per-Category 2-Column Services Checkbox Grid */}
                    {activeCatObj && (
                      <div
                        style={{
                          borderWidth: 1,
                          borderStyle: 'solid',
                          borderColor: 'var(--ub-border)',
                          borderRadius: 10,
                          padding: 12,
                          backgroundColor: 'var(--ub-bg-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{activeCatObj.name}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                              Uncheck services they don&apos;t offer. Deactivated services stay listed for reference.
                            </div>
                          </div>
                          {activeCatServices.length > 0 && (
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button
                                type="button"
                                className={common.btnGhost}
                                style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.74rem' }}
                                onClick={() => setAllServicesInCategory(activeCatObj.id, true)}
                              >
                                Select all
                              </button>
                              <button
                                type="button"
                                className={common.btnGhost}
                                style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.74rem', color: 'var(--ub-text-muted)' }}
                                onClick={() => setAllServicesInCategory(activeCatObj.id, false)}
                              >
                                Clear
                              </button>
                            </div>
                          )}
                        </div>

                        {activeCatServices.length === 0 ? (
                          <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>
                            No services exist under this category yet.
                          </div>
                        ) : (
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                              gap: 8,
                            }}
                          >
                            {activeCatServices.map((svc) => {
                              const checked = isServiceCheckedForForm(editing, svc);
                              const inactive = isServiceInactive(svc);
                              return (
                                <label
                                  key={svc.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    padding: '9px 11px',
                                    borderRadius: 8,
                                    borderWidth: 1,
                                    borderStyle: 'solid',
                                    borderColor: checked ? 'var(--ub-primary)' : 'var(--ub-border)',
                                    backgroundColor: 'var(--ub-surface)',
                                    cursor: 'pointer',
                                    opacity: inactive ? 0.72 : 1,
                                    fontSize: '0.8125rem',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleServiceInSpec(svc)}
                                    style={{ accentColor: 'var(--ub-primary)', width: 15, height: 15, flexShrink: 0 }}
                                  />
                                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: checked ? 600 : 400 }}>
                                    {svc.name}
                                  </span>
                                  {inactive && (
                                    <span style={{ fontSize: '0.66rem', color: 'var(--ub-text-muted)', flexShrink: 0 }}>
                                      Inactive
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Explicit Branch Assignment (compact right below Specialization) */}
                <div
                  style={{
                    borderTopWidth: 1,
                    borderTopStyle: 'solid',
                    borderTopColor: 'var(--ub-border)',
                    paddingTop: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span className={common.label} style={{ margin: 0 }}>Branch Assignment</span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>Required</span>
                    </div>
                    {branches.length > 1 && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={multiBranchOptIn}
                          onChange={(e) => toggleMultiBranchMode(e.target.checked)}
                        />
                        Allow multi-branch assignment
                      </label>
                    )}
                  </div>

                  {!multiBranchOptIn ? (
                    <select
                      className={common.select}
                      style={{ maxWidth: 340 }}
                      value={editing.branchIds[0] || ''}
                      onChange={(e) => selectSingleBranch(e.target.value)}
                      required
                    >
                      <option value="">Select a branch...</option>
                      {branches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      {branches.map((br) => (
                        <label
                          key={br.id}
                          className={common.card}
                          style={{
                            padding: '6px 11px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 7,
                            cursor: 'pointer',
                            fontSize: '0.8125rem',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={editing.branchIds.includes(Number(br.id))}
                            onChange={() => toggleBranch(br.id)}
                          />
                          {br.name}
                        </label>
                      ))}
                    </div>
                  )}

                  {editing.branchIds.length === 0 && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--ub-danger)' }}>
                      Please select an explicit branch before saving. {staffPlural} cannot be left unassigned.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Contact, Visibility, Overrides & Advanced Inheritance */}
            {editorTab === 'overrides' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Email</label>
                    <input
                      type="email"
                      className={common.input}
                      value={editing.email}
                      onChange={(e) => setEditing((p) => ({ ...p, email: e.target.value }))}
                    />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Phone</label>
                    <input
                      className={common.input}
                      value={editing.phone}
                      onChange={(e) => setEditing((p) => ({ ...p, phone: e.target.value }))}
                    />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Experience (Years)</label>
                    <input
                      type="number"
                      min="0"
                      className={common.input}
                      value={editing.experience_years}
                      onChange={(e) => setEditing((p) => ({ ...p, experience_years: e.target.value }))}
                    />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Max Daily Appointments</label>
                    <input
                      type="number"
                      min="1"
                      className={common.input}
                      value={editing.max_daily_appointments}
                      onChange={(e) => setEditing((p) => ({ ...p, max_daily_appointments: e.target.value }))}
                      placeholder="Unlimited"
                    />
                  </div>
                  {multiBranchOptIn && (
                    <div className={common.fieldGroup}>
                      <label className={common.label}>Travel Buffer Between Branches (min)</label>
                      <input
                        type="number"
                        min="0"
                        step="5"
                        className={common.input}
                        value={editing.travel_buffer_minutes ?? 0}
                        onChange={(e) =>
                          setEditing((p) => ({ ...p, travel_buffer_minutes: e.target.value === '' ? 0 : Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                    <input
                      type="checkbox"
                      checked={editing.is_active}
                      onChange={(e) => setEditing((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                    Active {staffSingular.toLowerCase()}
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                    <input
                      type="checkbox"
                      checked={editing.customer_visible}
                      onChange={(e) => setEditing((p) => ({ ...p, customer_visible: e.target.checked }))}
                    />
                    Visible for customer self-booking
                  </label>
                </div>

                {editing.categorySpecializations.length > 0 && (
                  <div className={common.card} style={{ padding: 14 }}>
                    <h4 style={{ margin: '0 0 6px', fontSize: '0.9rem' }}>Category Auto-Inherit Rules</h4>
                    <p style={{ margin: '0 0 10px', fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                      Leave auto-inherit off if you want newly created services in a category to require manual approval for this {staffSingular.toLowerCase()}.
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {editing.categorySpecializations.map((cs) => {
                        const cat = categoryById.get(Number(cs.category_id));
                        return (
                          <label key={cs.category_id} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(cs.auto_inherit_new_services)}
                              onChange={() => toggleCategoryAutoInherit(cs.category_id)}
                            />
                            <strong>{cat?.name || `Category #${cs.category_id}`}</strong> — auto-inherit future services
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={common.card} style={{ padding: 14 }}>
                  <h4 style={{ margin: '0 0 6px', fontSize: '0.9rem' }}>Service Price/Duration Overrides & Exclusion Reasons</h4>
                  <p style={{ margin: '0 0 10px', fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                    Exclusions always override direct and category assignments. Price override is in minor units (e.g. cents).
                  </p>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>Service</th>
                          <th>Direct</th>
                          <th>Price (¢)</th>
                          <th>Duration (m)</th>
                          <th>Exclude</th>
                          <th>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {services.map((svc) => {
                          const direct = editing.services.find((s) => Number(s.service_id) === Number(svc.id));
                          const excl = editing.exclusions.find((e) => Number(e.service_id) === Number(svc.id));
                          return (
                            <tr key={svc.id}>
                              <td style={{ fontWeight: 500 }}>
                                {svc.name}
                                {isServiceInactive(svc) && (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-muted)', marginLeft: 6 }}>(inactive)</span>
                                )}
                              </td>
                              <td>
                                <input type="checkbox" checked={Boolean(direct)} onChange={() => toggleDirectService(svc.id)} />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  className={common.input}
                                  style={{ width: 92, minHeight: 30, padding: '4px 8px' }}
                                  disabled={!direct}
                                  value={direct?.custom_price_minor ?? ''}
                                  placeholder={String(svc.price_minor ?? 0)}
                                  onChange={(e) => updateServiceOverride(svc.id, 'custom_price_minor', e.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  className={common.input}
                                  style={{ width: 80, minHeight: 30, padding: '4px 8px' }}
                                  disabled={!direct}
                                  value={direct?.custom_duration_minutes ?? ''}
                                  placeholder={String(svc.duration_minutes ?? 30)}
                                  onChange={(e) => updateServiceOverride(svc.id, 'custom_duration_minutes', e.target.value)}
                                />
                              </td>
                              <td>
                                <input type="checkbox" checked={Boolean(excl)} onChange={() => toggleExclusion(svc.id)} />
                              </td>
                              <td>
                                <input
                                  className={common.input}
                                  style={{ minHeight: 30, padding: '4px 8px' }}
                                  disabled={!excl}
                                  placeholder="Optional reason..."
                                  value={excl?.reason || ''}
                                  onChange={(e) => updateExclusionReason(svc.id, e.target.value)}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Full Shifts & Breaks */}
            {editorTab === 'schedule' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  className={common.card}
                  style={{
                    padding: 14,
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 10,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <select
                      className={common.select}
                      style={{ width: 'auto', minHeight: 34 }}
                      value={copySourceDow}
                      onChange={(e) => setCopySourceDow(Number(e.target.value))}
                    >
                      {DAYS.map((d) => (
                        <option key={d.dow} value={d.dow}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={common.btnSecondary}
                      style={{ fontSize: '0.8rem', minHeight: 34 }}
                      onClick={() => copyDayToAllWeekdays(copySourceDow)}
                    >
                      <Copy size={14} /> Copy Day to Mon–Fri
                    </button>
                  </div>
                  <button
                    type="button"
                    className={common.btnSecondary}
                    style={{ fontSize: '0.8rem', minHeight: 34 }}
                    onClick={copyFromBranchHours}
                  >
                    <CalendarClock size={14} /> Copy from Branch Hours
                  </button>
                </div>

                {DAYS.map((day) => {
                  const dayShifts = editing.shifts
                    .map((s, idx) => ({ ...s, _idx: idx }))
                    .filter((s) => Number(s.day_of_week) === day.dow);
                  const dayBreaks = editing.breaks
                    .map((b, idx) => ({ ...b, _idx: idx }))
                    .filter((b) => Number(b.day_of_week) === day.dow);
                  const allowedBranches =
                    editing.branchIds.length > 0
                      ? branches.filter((b) => editing.branchIds.includes(Number(b.id)))
                      : branches;
                  const primaryBranch = branchById.get(Number(editing.branchIds[0] || branches[0]?.id));
                  const bh = getBranchDayHours(primaryBranch, day.dow);
                  return (
                    <div key={day.dow} className={common.card} style={{ padding: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <strong>{day.full}</strong>
                          {bh && (
                            <span style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                              Business hours: {bh.label}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ fontSize: '0.76rem', minHeight: 28, padding: '2px 9px' }}
                            onClick={() => addShift(day.dow)}
                          >
                            <Plus size={12} /> Shift
                          </button>
                          <button
                            type="button"
                            className={common.btnGhost}
                            style={{ fontSize: '0.76rem', minHeight: 28, padding: '2px 9px' }}
                            onClick={() => addBreak(day.dow)}
                          >
                            <Plus size={12} /> Break
                          </button>
                        </div>
                      </div>
                      {dayShifts.length === 0 && dayBreaks.length === 0 && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>Day off</div>
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {dayShifts.map((sh) => (
                          <div key={`sh_${sh._idx}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: '0.74rem', fontWeight: 600, width: 42 }}>Shift</span>
                            <select
                              className={common.select}
                              style={{ width: 165, minHeight: 32, padding: '4px 8px' }}
                              value={sh.branch_id}
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  shifts: p.shifts.map((item, i) =>
                                    i === sh._idx ? { ...item, branch_id: Number(e.target.value) } : item
                                  ),
                                }))
                              }
                            >
                              {allowedBranches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="time"
                              className={common.input}
                              style={{ width: 118, minHeight: 32, padding: '4px 8px' }}
                              value={sh.start_time}
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  shifts: p.shifts.map((item, i) =>
                                    i === sh._idx ? { ...item, start_time: e.target.value } : item
                                  ),
                                }))
                              }
                            />
                            <span>→</span>
                            <input
                              type="time"
                              className={common.input}
                              style={{ width: 118, minHeight: 32, padding: '4px 8px' }}
                              value={sh.end_time}
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  shifts: p.shifts.map((item, i) =>
                                    i === sh._idx ? { ...item, end_time: e.target.value } : item
                                  ),
                                }))
                              }
                            />
                            <label style={{ fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(sh.is_overnight)}
                                onChange={(e) =>
                                  setEditing((p) => ({
                                    ...p,
                                    shifts: p.shifts.map((item, i) =>
                                      i === sh._idx ? { ...item, is_overnight: e.target.checked } : item
                                    ),
                                  }))
                                }
                              />
                              Overnight
                            </label>
                            {(() => {
                              const info = computeClientShiftInfo(sh);
                              if (info.accidentalExtended) {
                                return (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--ub-danger)', fontWeight: 600 }}>
                                    Invalid overnight ({info.rawIfWrappedHours}h) — uncheck Overnight
                                  </span>
                                );
                              }
                              return (
                                <span style={{ fontSize: '0.72rem', color: info.exceedsMax ? 'var(--ub-danger)' : 'var(--ub-text-subtle)' }}>
                                  {info.durationHours}h · {info.endsNextDay ? 'Ends next day' : 'Ends same day'}
                                </span>
                              );
                            })()}
                            <button
                              type="button"
                              className={common.btnGhost}
                              style={{ minHeight: 32, padding: 6 }}
                              onClick={() => setEditing((p) => ({ ...p, shifts: p.shifts.filter((_, i) => i !== sh._idx) }))}
                              aria-label="Remove shift"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                        {dayBreaks.map((br) => (
                          <div key={`br_${br._idx}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, opacity: 0.9 }}>
                            <span style={{ fontSize: '0.74rem', color: 'var(--ub-text-muted)', width: 42 }}>Break</span>
                            <input
                              className={common.input}
                              style={{ width: 165, minHeight: 32, padding: '4px 8px' }}
                              value={br.label}
                              placeholder="Break label"
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  breaks: p.breaks.map((item, i) =>
                                    i === br._idx ? { ...item, label: e.target.value } : item
                                  ),
                                }))
                              }
                            />
                            <input
                              type="time"
                              className={common.input}
                              style={{ width: 118, minHeight: 32, padding: '4px 8px' }}
                              value={br.start_time}
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  breaks: p.breaks.map((item, i) =>
                                    i === br._idx ? { ...item, start_time: e.target.value } : item
                                  ),
                                }))
                              }
                            />
                            <span>→</span>
                            <input
                              type="time"
                              className={common.input}
                              style={{ width: 118, minHeight: 32, padding: '4px 8px' }}
                              value={br.end_time}
                              onChange={(e) =>
                                setEditing((p) => ({
                                  ...p,
                                  breaks: p.breaks.map((item, i) =>
                                    i === br._idx ? { ...item, end_time: e.target.value } : item
                                  ),
                                }))
                              }
                            />
                            <button
                              type="button"
                              className={common.btnGhost}
                              style={{ minHeight: 32, padding: 6 }}
                              onClick={() => setEditing((p) => ({ ...p, breaks: p.breaks.filter((_, i) => i !== br._idx) }))}
                              aria-label="Remove break"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB 4: Effective Services Preview */}
            {editorTab === 'preview' && (
              <div className={common.card} style={{ padding: 16 }}>
                {!editing.id ? (
                  <div style={{ fontSize: '0.85rem', color: 'var(--ub-text-muted)' }}>
                    Save this {staffSingular.toLowerCase()} first to evaluate the authoritative server-side Effective Services Preview.
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                        marginBottom: 14,
                      }}
                    >
                      <div>
                        <h4 style={{ margin: 0, fontSize: '1rem' }}>Effective Services Preview</h4>
                        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>
                          Computed by the exact same server evaluator used by availability and booking validation.
                        </p>
                      </div>
                      <select
                        className={common.select}
                        style={{ width: 'auto', minHeight: 34 }}
                        value={previewBranchId}
                        onChange={(e) => setPreviewBranchId(e.target.value)}
                      >
                        <option value="">All Branches</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {effectivePreview && (
                      <div className={common.tableWrap}>
                        <table className={common.table}>
                          <thead>
                            <tr>
                              <th>Service</th>
                              <th>Category</th>
                              <th>Status</th>
                              <th>Source</th>
                              <th>Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {effectivePreview.services.map((row) => (
                              <tr key={row.serviceId}>
                                <td style={{ fontWeight: 500 }}>{row.serviceName}</td>
                                <td>{row.categoryName || '—'}</td>
                                <td>
                                  <span
                                    style={{
                                      fontWeight: 600,
                                      color: row.eligible ? 'var(--ub-success)' : 'var(--ub-text-muted)',
                                    }}
                                  >
                                    {row.eligible ? 'Eligible' : 'Ineligible'}
                                  </span>
                                </td>
                                <td className={common.mono} style={{ fontSize: '0.75rem' }}>
                                  {row.source}
                                </td>
                                <td style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>{row.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 5: Time Off */}
            {editorTab === 'timeoff' && editing.id && (
              <form className={common.card} style={{ padding: 16 }} onSubmit={submitTimeOff}>
                <h4 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Add Time Off / Leave</h4>
                <div className={adminStyles.formGrid}>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Start Date</label>
                    <input
                      type="date"
                      className={common.input}
                      required
                      value={timeOffForm.start_date}
                      onChange={(e) => setTimeOffForm((p) => ({ ...p, start_date: e.target.value }))}
                    />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>End Date</label>
                    <input
                      type="date"
                      className={common.input}
                      required
                      value={timeOffForm.end_date}
                      onChange={(e) => setTimeOffForm((p) => ({ ...p, end_date: e.target.value }))}
                    />
                  </div>
                  <div className={common.fieldGroup}>
                    <label className={common.label}>Reason</label>
                    <input
                      className={common.input}
                      placeholder="Vacation, training, etc."
                      value={timeOffForm.reason}
                      onChange={(e) => setTimeOffForm((p) => ({ ...p, reason: e.target.value }))}
                    />
                  </div>
                </div>
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className={common.btnPrimary}>
                    Record Time Off
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Focused Manage Work Schedule Modal (matches screenshot 18_31_51) */}
      <Modal
        open={Boolean(scheduleTarget)}
        onClose={() => setScheduleTarget(null)}
        title="Manage Work Schedule"
        subtitle={`Set working days and hours for ${scheduleTarget?.display_name || `this ${staffSingular.toLowerCase()}`}.`}
        size="md"
        closeDisabled={scheduleSaving}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setScheduleTarget(null)} disabled={scheduleSaving}>
              Cancel
            </button>
            <button type="button" className={common.btnPrimary} onClick={saveQuickSchedule} disabled={scheduleSaving}>
              {scheduleSaving ? 'Saving...' : `Save (${scheduleDaysOnCount} day${scheduleDaysOnCount === 1 ? '' : 's'})`}
            </button>
          </>
        }
      >
        {scheduleTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {scheduleModalConflicts.length > 0 && (
              <div
                className={common.card}
                style={{
                  padding: '10px 12px',
                  borderLeftWidth: 3,
                  borderLeftStyle: 'solid',
                  borderLeftColor: 'var(--ub-danger)',
                  fontSize: '0.8rem',
                  color: 'var(--ub-danger)',
                }}
              >
                {scheduleModalConflicts.map((c, idx) => (
                  <div key={idx}>{c.message}</div>
                ))}
              </div>
            )}

            {(scheduleTarget.branchIds || []).length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ub-text-muted)' }}>Branch:</span>
                <select
                  className={common.select}
                  style={{ width: 'auto', minHeight: 32, fontSize: '0.82rem' }}
                  value={scheduleBranchId || ''}
                  onChange={(e) => setScheduleBranchId(Number(e.target.value))}
                >
                  {(scheduleTarget.branchIds || []).map((bid) => (
                    <option key={bid} value={bid}>
                      {branchNameById.get(Number(bid)) || `Branch #${bid}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Apply to all days card */}
            <div
              className={common.card}
              style={{
                padding: 14,
                backgroundColor: 'var(--ub-bg-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Apply to all days</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>
                  Changing start/end updates every selected day below. Use All / Clear / Apply Default as needed.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className={common.btnSecondary} style={{ minHeight: 30, padding: '4px 12px', fontSize: '0.78rem' }} onClick={scheduleSelectAllDays}>
                  All
                </button>
                <button type="button" className={common.btnSecondary} style={{ minHeight: 30, padding: '4px 12px', fontSize: '0.78rem' }} onClick={scheduleClearDays}>
                  Clear
                </button>
                <button type="button" className={common.btnSecondary} style={{ minHeight: 30, padding: '4px 12px', fontSize: '0.78rem' }} onClick={scheduleApplyDefaultBranchHours}>
                  Apply Default
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="time"
                  className={common.input}
                  style={{ width: 130, minHeight: 34, backgroundColor: 'var(--ub-surface)' }}
                  value={scheduleApplyRange.start}
                  onChange={(e) => applyRangeToSelectedDays({ ...scheduleApplyRange, start: e.target.value })}
                />
                <span style={{ fontSize: '0.82rem', color: 'var(--ub-text-muted)' }}>to</span>
                <input
                  type="time"
                  className={common.input}
                  style={{ width: 130, minHeight: 34, backgroundColor: 'var(--ub-surface)' }}
                  value={scheduleApplyRange.end}
                  onChange={(e) => applyRangeToSelectedDays({ ...scheduleApplyRange, end: e.target.value })}
                />
              </div>
            </div>

            {/* Per-day rows */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ub-text-muted)' }}>Per day (optional override)</span>
                <button
                  type="button"
                  onClick={() => setShowAdvancedSchedule((v) => !v)}
                  style={{ borderWidth: 0, background: 'transparent', color: 'var(--ub-primary)', fontSize: '0.74rem', cursor: 'pointer', padding: 0 }}
                >
                  {showAdvancedSchedule ? 'Hide breaks' : 'Manage breaks & split shifts'}
                </button>
              </div>

              {DAYS.map((d) => {
                const row = scheduleShifts.find(
                  (s) => Number(s.branch_id) === Number(scheduleBranchId) && Number(s.day_of_week) === d.dow
                );
                const bh = getBranchDayHours(scheduleBranch, d.dow);
                return (
                  <div
                    key={d.dow}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                      padding: '10px 12px',
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: row ? 'var(--ub-border)' : 'var(--ub-border)',
                      borderRadius: 10,
                      backgroundColor: row ? 'var(--ub-surface)' : 'var(--ub-bg-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, width: 108, cursor: 'pointer', fontWeight: 600, fontSize: '0.84rem' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(row)}
                          onChange={() => toggleScheduleDay(d.dow)}
                          style={{ accentColor: 'var(--ub-primary)', width: 16, height: 16 }}
                        />
                        {d.full}
                      </label>
                      {row ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="time"
                            className={common.input}
                            style={{ width: 112, minHeight: 32, padding: '3px 8px', fontSize: '0.8rem' }}
                            value={row.start_time}
                            onChange={(e) => updateScheduleDayTime(d.dow, 'start_time', e.target.value)}
                          />
                          <span style={{ color: 'var(--ub-text-subtle)' }}>–</span>
                          <input
                            type="time"
                            className={common.input}
                            style={{ width: 112, minHeight: 32, padding: '3px 8px', fontSize: '0.8rem' }}
                            value={row.end_time}
                            onChange={(e) => updateScheduleDayTime(d.dow, 'end_time', e.target.value)}
                          />
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.8rem', color: 'var(--ub-text-subtle)' }}>Day off</span>
                      )}
                    </div>
                    {bh && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          color: bh.closed ? 'var(--ub-danger)' : 'var(--ub-text-muted)',
                          backgroundColor: 'var(--ub-bg-subtle)',
                          padding: '3px 8px',
                          borderRadius: 6,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Business hours: {bh.label}
                      </span>
                    )}
                  </div>
                );
              })}

              {showAdvancedSchedule && (
                <div style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', padding: '6px 4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>Need multiple split shifts, overnight shifts, or recurring lunch breaks?</span>
                  <button
                    type="button"
                    className={common.btnSecondary}
                    style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.74rem', flexShrink: 0 }}
                    onClick={() => {
                      const target = scheduleTarget;
                      setScheduleTarget(null);
                      openEdit(target, 'schedule');
                    }}
                  >
                    Open full shift editor
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Professional Details Drawer (matches screenshots 18_31_38 & 18_31_51) */}
      <Drawer
        open={Boolean(detailTarget)}
        onClose={() => { setDetailTarget(null); setDetailImpact(null); }}
        title={`${staffSingular} details`}
        subtitle="Profile, schedule, reviews, and appointments"
        size="lg"
      >
        {detailTarget && (() => {
          const stats = staffStatsById.get(Number(detailTarget.id)) || {
            reviews: [],
            reviewCount: 0,
            avgRating: null,
            totalBookings: 0,
            upcomingBookings: 0,
            completedBookings: 0,
            revenueByCurrency: new Map(),
            recentBookings: [],
          };
          const detailConflicts = findShiftConflicts(detailTarget.shifts || [], detailTarget.travel_buffer_minutes || 0, branchNameById);
          const assignedCats = (detailTarget.categorySpecializations || [])
            .map((cs) => categoryById.get(Number(cs.category_id ?? cs)))
            .filter(Boolean);
          const revenueEntries = Array.from(stats.revenueByCurrency.entries());
          const revenueLabel =
            revenueEntries.length === 0
              ? formatMoney(0, branches[0]?.currency || 'USD')
              : revenueEntries.map(([cur, minor]) => formatMoney(minor, cur)).join(' + ');

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Profile Header */}
              <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <div style={{ width: 60, height: 60, borderRadius: '50%', overflow: 'hidden', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)', flexShrink: 0 }}>
                  <MediaFrame src={detailTarget.avatar_url} alt={detailTarget.display_name} fallbackLabel={detailTarget.display_name} variant="avatar" height={60} />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '1.12rem' }}>{detailTarget.display_name}</span>
                    <span className={`${common.statusText} ${detailTarget.is_active ? common.statusConfirmed : common.statusNeutral}`} style={{ fontSize: '0.72rem' }}>
                      {detailTarget.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5, alignItems: 'center' }}>
                    {detailTarget.title && (
                      <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--ub-primary)', backgroundColor: 'var(--ub-bg-subtle)', padding: '2px 8px', borderRadius: 6 }}>
                        {detailTarget.title}
                      </span>
                    )}
                    <span className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-muted)', backgroundColor: 'var(--ub-bg-subtle)', padding: '2px 7px', borderRadius: 6 }}>
                      {formatStaffCode(detailTarget)}
                    </span>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 5, fontSize: '0.8rem' }}>
                    <Star
                      size={13}
                      fill={stats.avgRating != null ? 'var(--ub-warning)' : 'none'}
                      color={stats.avgRating != null ? 'var(--ub-warning)' : 'var(--ub-text-subtle)'}
                    />
                    <strong>{stats.avgRating != null ? stats.avgRating : '—'}</strong>
                    <span style={{ color: 'var(--ub-text-muted)' }}>{stats.reviewCount} review{stats.reviewCount === 1 ? '' : 's'}</span>
                  </div>
                </div>
              </div>

              {/* 3-Button Action Strip */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                <button
                  type="button"
                  className={common.btnSecondary}
                  style={{ minHeight: 36, fontSize: '0.8rem', justifyContent: 'center' }}
                  onClick={() => {
                    const target = detailTarget;
                    setDetailTarget(null);
                    openEdit(target);
                  }}
                >
                  <Edit3 size={14} /> Edit profile
                </button>
                <button
                  type="button"
                  className={common.btnSecondary}
                  style={{ minHeight: 36, fontSize: '0.8rem', justifyContent: 'center' }}
                  onClick={() => openScheduleModal(detailTarget)}
                >
                  <Clock size={14} /> Schedule
                </button>
                <button
                  type="button"
                  className={common.btnSecondary}
                  style={{
                    minHeight: 36,
                    fontSize: '0.8rem',
                    justifyContent: 'center',
                    color: detailTarget.is_active ? 'var(--ub-danger)' : 'var(--ub-success)',
                  }}
                  onClick={() => {
                    if (detailTarget.is_active) setConfirmDeactivate(detailTarget);
                    else toggleStaffActive(detailTarget, true);
                  }}
                >
                  <Power size={14} /> {detailTarget.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </div>

              {/* About */}
              <div className={common.card} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>ABOUT</div>
                <div style={{ fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--ub-text)' }}>
                  {detailTarget.bio || `No bio provided yet.`}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                  {detailTarget.created_at && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Calendar size={12} /> Joined {formatShortDate(detailTarget.created_at)}
                    </span>
                  )}
                  {detailTarget.email && <span>{detailTarget.email}</span>}
                  {detailTarget.phone && <span>{detailTarget.phone}</span>}
                </div>
                {branches.length > 0 && (
                  <div style={{ marginTop: 2 }}>
                    <BranchBadge branchIds={detailTarget.branchIds || []} branches={branches} warnEmpty />
                  </div>
                )}
              </div>

              {detailConflicts.length > 0 && (
                <div className={common.card} style={{ padding: 12, borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-danger)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--ub-danger)', marginBottom: 6, fontSize: '0.84rem' }}>
                    {detailConflicts.length} Shift Conflict{detailConflicts.length === 1 ? '' : 's'} Found
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.78rem' }}>
                    {detailConflicts.map((c, idx) => <li key={idx}>{c.message}</li>)}
                  </ul>
                  <button type="button" className={common.btnSecondary} style={{ marginTop: 8, fontSize: '0.76rem', minHeight: 30 }} onClick={openIntegrityReview}>
                    Open Integrity Review
                  </button>
                </div>
              )}

              {/* 4 Mini Stat Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: 8 }}>
                {[
                  { label: 'BOOKINGS', value: stats.totalBookings },
                  { label: 'UPCOMING', value: detailImpact ? detailImpact.upcomingCount : stats.upcomingBookings },
                  { label: 'COMPLETED', value: stats.completedBookings },
                  { label: 'REVENUE', value: revenueLabel },
                ].map((m) => (
                  <div key={m.label} className={common.card} style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.04em', color: 'var(--ub-text-subtle)' }}>{m.label}</div>
                    <div className={common.tabular} style={{ fontSize: '0.98rem', fontWeight: 700, marginTop: 3 }}>{m.value}</div>
                  </div>
                ))}
              </div>

              {/* Specializations Pills */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>SPECIALIZATIONS</div>
                {assignedCats.length === 0 && !(detailTarget.services || []).length ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>No specializations assigned yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {assignedCats.map((cat) => (
                      <span
                        key={cat.id}
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          color: 'var(--ub-primary)',
                          backgroundColor: 'var(--ub-bg-subtle)',
                          padding: '4px 10px',
                          borderRadius: 999,
                        }}
                      >
                        {cat.name}
                      </span>
                    ))}
                    {(detailTarget.services || []).length > 0 && assignedCats.length === 0 && (
                      <span style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                        {(detailTarget.services || []).length} direct service(s) assigned
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Work Schedule */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>WORK SCHEDULE</div>
                  <button
                    type="button"
                    className={common.btnPrimary}
                    style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.74rem' }}
                    onClick={() => openScheduleModal(detailTarget)}
                  >
                    <Clock size={12} /> Manage
                  </button>
                </div>
                <div className={common.card} style={{ padding: 0, overflow: 'hidden' }}>
                  {[0, 1, 2, 3, 4, 5, 6].map((dow, i) => {
                    const rows = (detailTarget.shifts || []).filter((s) => Number(s.day_of_week) === dow);
                    return (
                      <div
                        key={dow}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          padding: '8px 12px',
                          fontSize: '0.8rem',
                          borderTopWidth: i === 0 ? 0 : 1,
                          borderTopStyle: 'solid',
                          borderTopColor: 'var(--ub-border)',
                        }}
                      >
                        <strong>{WEEKDAY_NAMES[dow]}</strong>
                        {rows.length === 0 ? (
                          <span style={{ color: 'var(--ub-text-subtle)' }}>Off</span>
                        ) : (
                          <div style={{ textAlign: 'right' }}>
                            {rows.map((r, idx) => (
                              <div key={idx} className={common.tabular} style={{ color: 'var(--ub-text-muted)' }}>
                                {branches.length > 1 ? `${branchNameById.get(Number(r.branch_id)) || `#${r.branch_id}`}: ` : ''}
                                {formatTime12h(r.start_time)} – {formatTime12h(r.end_time)}
                                {r.is_overnight ? ' (+1d)' : ''}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recent Reviews */}
              {stats.reviews.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>
                    RECENT REVIEWS ({stats.reviews.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {stats.reviews.slice(0, 6).map((rev) => {
                      const isHidden = rev.status === 'hidden';
                      return (
                        <div key={rev.id} className={common.card} style={{ padding: 12, opacity: isHidden ? 0.65 : 1 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <div>
                              <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                                {rev.customer_name || `Booking #${rev.booking_id}`}
                              </div>
                              <div style={{ marginTop: 2 }}>
                                <StarRow rating={rev.rating} />
                              </div>
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>
                                {formatShortDate(rev.created_at)}
                              </span>
                              {adminApi.moderateReview && (
                                <button
                                  type="button"
                                  className={common.btnGhost}
                                  style={{ minHeight: 26, padding: 4 }}
                                  disabled={moderatingReviewId === rev.id}
                                  title={isHidden ? 'Show review to customers' : 'Hide review from customers'}
                                  aria-label={isHidden ? 'Show review' : 'Hide review'}
                                  onClick={() => handleToggleReviewVisibility(rev)}
                                >
                                  {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                                </button>
                              )}
                            </div>
                          </div>
                          {rev.comment && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)', marginTop: 6 }}>
                              {rev.comment}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Recent Appointments with financial breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ub-text-subtle)' }}>
                  RECENT APPOINTMENTS
                </div>
                {stats.recentBookings.length === 0 ? (
                  <div className={common.card} style={{ padding: 14, fontSize: '0.8rem', color: 'var(--ub-text-muted)', textAlign: 'center' }}>
                    No appointments recorded for this {staffSingular.toLowerCase()} yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {stats.recentBookings.map((bk) => {
                      const cur = bk.currency || 'USD';
                      const total = Number(bk.total_minor || 0);
                      const paid = Number(bk.paid_minor || 0);
                      const refunded = Number(bk.refunded_minor || 0);
                      const cancelFee = Number(bk.cancellation_fee_minor || 0);
                      const waived = Number(bk.waived_fee_minor || 0);
                      const isCancelled = ['cancelled', 'rejected'].includes(String(bk.status || '').toLowerCase());
                      const due = isCancelled ? 0 : Math.max(0, total - paid - waived);
                      const svcNames = (bk.items || [])
                        .map((it) => it.service_name_snapshot || it.service_name || '')
                        .filter(Boolean)
                        .join(', ');
                      const custName = `${bk.customer_first_name || ''} ${bk.customer_last_name || ''}`.trim() || bk.customer_email || 'Guest';
                      const when = bk.start_at ? new Date(bk.start_at) : null;
                      const whenLabel =
                        when && !Number.isNaN(when.getTime())
                          ? `${when.toISOString().slice(0, 10)} · ${when.toTimeString().slice(0, 5)}`
                          : '';
                      return (
                        <div key={bk.id} className={common.card} style={{ padding: 12, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{custName}</div>
                            {svcNames && (
                              <div style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', marginTop: 1 }}>{svcNames}</div>
                            )}
                            <div className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)', marginTop: 3 }}>
                              {whenLabel}{bk.reference_code ? ` · ${bk.reference_code}` : ''}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-end' }}>
                            <span className={`${common.statusText} ${bk.status === 'completed' || bk.status === 'confirmed' ? common.statusConfirmed : bk.status === 'cancelled' || bk.status === 'rejected' ? common.statusCancelled : common.statusNeutral}`} style={{ fontSize: '0.7rem' }}>
                              {bk.status}
                            </span>
                            <div className={common.tabular} style={{ fontSize: '0.74rem', color: 'var(--ub-text-muted)' }}>
                              {isCancelled ? `Booking · Voided` : due > 0 ? `Booking · Due` : `Booking · Paid`}{' '}
                              <strong>{formatMoney(total, cur)}</strong>
                            </div>
                            {cancelFee > 0 && (
                              <div className={common.tabular} style={{ fontSize: '0.72rem', color: 'var(--ub-warning)' }}>
                                Fee: {formatMoney(cancelFee, cur)}
                              </div>
                            )}
                            {refunded > 0 && (
                              <div className={common.tabular} style={{ fontSize: '0.72rem', color: 'var(--ub-danger)' }}>
                                Refund: {formatMoney(refunded, cur)}
                              </div>
                            )}
                            {isCancelled && paid > refunded && (
                              <div className={common.tabular} style={{ fontSize: '0.72rem', color: 'var(--ub-success)' }}>
                                Retained: {formatMoney(paid - refunded, cur)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Integrity Review Modal */}
      <Modal
        open={integrityOpen}
        onClose={() => setIntegrityOpen(false)}
        title="Staff Integrity & Shift Conflict Review"
        subtitle="Inspect suspected duplicate professionals and conflicting weekly shifts. Ambiguous records are never auto-deleted."
        size="xl"
        footer={
          <button type="button" className={common.btnSecondary} onClick={() => setIntegrityOpen(false)}>
            Close
          </button>
        }
      >
        {integrityLoading ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--ub-text-muted)' }}>Running integrity check...</div>
        ) : !integrityReport ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--ub-text-muted)' }}>No integrity data available.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <h4 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>
                Shift Conflicts ({(integrityReport.shiftIssues || []).length})
              </h4>
              {(integrityReport.shiftIssues || []).length === 0 ? (
                <div className={common.card} style={{ padding: 14, color: 'var(--ub-success)', fontSize: '0.85rem' }}>
                  No duplicate or overlapping weekly shifts detected across {staffPlural.toLowerCase()}.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {integrityReport.shiftIssues.map((item) => (
                    <div key={item.staffId} className={common.card} style={{ padding: 14, borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-danger)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <div>
                          <strong>{item.displayName}</strong>{' '}
                          <span style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                            ({item.shiftCount} shifts · {item.bookingCount || 0} bookings)
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          {(item.branchIds || []).length > 1 && (
                            <select
                              className={common.select}
                              style={{ width: 'auto', minHeight: 32, fontSize: '0.8rem' }}
                              value={repairBranchSelection[item.staffId] || item.branchIds[0]}
                              onChange={(e) => setRepairBranchSelection((prev) => ({ ...prev, [item.staffId]: Number(e.target.value) }))}
                            >
                              {item.branchIds.map((bid) => (
                                <option key={bid} value={bid}>
                                  Keep {branchNameById.get(Number(bid)) || `Branch #${bid}`}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            className={common.btnPrimary}
                            style={{ minHeight: 32, fontSize: '0.8rem' }}
                            disabled={repairingStaffId === item.staffId}
                            onClick={() => handleRepairShifts(item.staffId, item.displayName)}
                          >
                            {repairingStaffId === item.staffId ? 'Repairing...' : 'Repair Duplicate Shifts'}
                          </button>
                        </div>
                      </div>
                      <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: '0.8rem' }}>
                        {(item.conflicts || []).map((c, idx) => (
                          <li key={idx}>{c.message || `${WEEKDAY_NAMES[c.dayOfWeek] || `Day ${c.dayOfWeek}`}: ${c.shiftA} vs ${c.shiftB}`}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>
                Suspected Duplicate Profiles ({(integrityReport.duplicateGroups || []).length})
              </h4>
              {(integrityReport.duplicateGroups || []).length === 0 ? (
                <div className={common.card} style={{ padding: 14, color: 'var(--ub-success)', fontSize: '0.85rem' }}>
                  No suspected duplicate professional profiles found.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {integrityReport.duplicateGroups.map((grp, idx) => (
                    <div key={idx} className={common.card} style={{ padding: 14, borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: 'var(--ub-warning)' }}>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', marginBottom: 6 }}>
                        {grp.reason || `Matched by ${grp.key}`}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', marginBottom: 8 }}>
                        Review manually before deactivating any duplicate so booking history and external user mappings stay intact.
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {(grp.records || []).map((m) => (
                          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', padding: '6px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)', borderRadius: 6 }}>
                            <div>
                              <strong>{m.display_name}</strong> (ID #{m.id}) · {m.email || 'no email'} · {(m.branchNames || (m.branchIds || []).map((id) => branchNameById.get(Number(id)) || `#${id}`)).join(', ') || 'No branch'} · {m.shiftCount || 0} shifts · {m.bookingCount || 0} bookings
                            </div>
                            <span className={`${common.statusText} ${m.is_active ? common.statusConfirmed : common.statusNeutral}`}>
                              {m.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        destructive
        title={`Deactivate ${confirmDeactivate?.display_name}?`}
        message="They will no longer appear for new bookings. Existing appointments remain preserved in history."
        confirmLabel="Deactivate"
        onCancel={() => setConfirmDeactivate(null)}
        onConfirm={async () => {
          const target = confirmDeactivate;
          setConfirmDeactivate(null);
          if (target) {
            await toggleStaffActive(target, false);
          }
        }}
      />
    </div>
  );
}
