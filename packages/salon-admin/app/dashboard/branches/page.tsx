'use client';

import { useEffect, useState, useRef, useMemo } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { api, asList, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useSalon } from '@/lib/salon-context';
import { slugifySalonName } from '@/lib/salon-scope';
import { DEFAULT_SALON_BUSINESS_HOURS } from '@/lib/default-business-hours';
import { Store, Plus, Building2, User, Pencil, UserPlus, RefreshCw, Eye, EyeOff, AlertCircle, Check, Trash2, Search } from 'lucide-react';
import { BranchCard, type BranchCardStats } from '@/components/branches/BranchCard';
import { BranchesStatsRow } from '@/components/branches/BranchesStatsRow';
import { format, startOfMonth, endOfMonth, subMonths, subDays, startOfDay } from 'date-fns';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTxTotalsMap,
  expandPaymentLookupIds,
  getCollectedPolicyFeesOutsideVisitRevenue,
  getRevenueAmountForAppointment,
} from '@/lib/revenue-metrics';
import { useRouter } from 'next/navigation';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import 'react-phone-number-input/style.css';
import {
  applyPhoneFieldChange,
  rebuildPhoneForCountry,
  resolveCountryCode,
  validateNationalPhoneLength,
} from '@/lib/phone-utils';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { LimitedPhoneInputField } from '@/components/phone/LimitedPhoneInputField';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';
import { cn } from '@/lib/utils';
import { CharCount } from '@/components/ui/char-count';
import {
  FORM_LIMITS,
  clampText,
  isValidEmailAddress,
  lettersNameError,
  passwordError,
  textLengthError,
} from '@/lib/form-limits';
import { fetchAuthNamesMap } from '@/lib/customer-display';
import { BranchDetailsSheet } from '@/components/branches/BranchDetailsSheet';
import { RemoveBranchDialog } from '@/components/branches/RemoveBranchDialog';
import { type BranchManagerRecord } from '@/components/branches/BranchManagerDialog';
import {
  fetchBranchDeleteBlockers,
  softDeleteBranch,
  type BranchDeleteBlocker,
} from '@/lib/branch-lifecycle';

const phoneFieldShell =
  'flex items-center h-9 rounded-md border border-[var(--admin-border)] bg-white px-2 focus-within:ring-2 focus-within:ring-[var(--admin-blue)] focus-within:ring-offset-0';

const DAY_ORDER = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

function parseBusinessHours(raw: unknown): Record<string, string> | null {
  if (!raw) return null;
  let bhObj = raw;
  if (typeof raw === 'string') {
    try {
      bhObj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof bhObj !== 'object' || !bhObj) return null;
  return bhObj as Record<string, string>;
}

function summarizeBusinessHours(raw: unknown): string {
  const bh = parseBusinessHours(raw);
  if (!bh) return 'Not set';
  const openDays = DAY_ORDER.filter((day) => {
    const value = (bh[day] ?? '').toString().trim();
    return value && value.toUpperCase() !== 'OFF';
  });
  if (openDays.length === 0) return 'All days closed / not set';
  const sample = openDays.slice(0, 2).map((day) => {
    const label = day.charAt(0).toUpperCase() + day.slice(1, 3);
    return `${label} ${bh[day]}`;
  });
  const more = openDays.length > 2 ? ` · +${openDays.length - 2} more` : '';
  return `${openDays.length} days open · ${sample.join(' · ')}${more}`;
}

/** Compact hours for branch cards — prefer today's hours, else a common open range. */
function cardHoursSummary(raw: unknown): string {
  const bh = parseBusinessHours(raw);
  if (!bh) return 'Not set';
  const todayKey = DAY_ORDER[(new Date().getDay() + 6) % 7]; // Monday-first
  const todayValue = (bh[todayKey] ?? '').toString().trim();
  if (todayValue && todayValue.toUpperCase() !== 'OFF') return todayValue;

  const openValues = DAY_ORDER.map((day) => (bh[day] ?? '').toString().trim()).filter(
    (value) => value && value.toUpperCase() !== 'OFF'
  );
  if (openValues.length === 0) return 'Closed today';

  const counts = new Map<string, number>();
  for (const value of openValues) counts.set(value, (counts.get(value) || 0) + 1);
  let best = openValues[0];
  let bestCount = 0;
  counts.forEach((count, value) => {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  });
  return best;
}

function summarizeCancellationPolicy(row: any): string {
  if (!row) return 'Not configured';
  const parts: string[] = [];
  if (row.fee_policy_enabled) {
    parts.push(
      `${Number(row.fee_percentage ?? 0)}% fee within ${row.fee_window_hours ?? '—'}h of appointment`
    );
  }
  if (row.cutoff_policy_enabled) {
    parts.push(`No cancel within ${row.cutoff_hours_before ?? '—'}h`);
  }
  return parts.length ? parts.join(' · ') : 'Saved, no fee or cutoff rules enabled';
}

function summarizeReschedulePolicy(row: any): string {
  if (!row) return 'Not configured';
  const parts: string[] = [];
  if (row.fee_policy_enabled) {
    parts.push(
      `${Number(row.fee_percentage ?? 0)}% fee within ${row.fee_window_hours ?? '—'}h`
    );
  }
  if (row.cutoff_policy_enabled) {
    parts.push(`No reschedule within ${row.cutoff_hours_before ?? '—'}h`);
  }
  if (row.max_reschedules_enabled) {
    parts.push(`Max ${row.max_reschedules ?? '—'} reschedules`);
  }
  return parts.length ? parts.join(' · ') : 'Saved, no fee/cutoff/limit rules enabled';
}

function summarizeTaxPolicy(row: any): string {
  if (!row) return 'Not configured';
  if (!row.tax_enabled) return 'Tax disabled';
  return `${Number(row.tax_percentage ?? 0)}% tax enabled`;
}

/** MySQL returns tinyint 0/1; treat only explicit falsey active flags as hidden. */
function isBranchActive(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0');
}

type BranchRow = {
  id: string;
  name: string;
  city: string | null;
  slug: string | null;
  location: string | null;
  email?: string | null;
  phone?: string | null;
  description?: string | null;
  is_active: boolean | number | null;
  is_hq?: boolean | number | null;
  currency: string | null;
};

const EMPTY_BRANCH = {
  name: '',
  city: '',
  address: '',
  email: '',
  phone: '',
  phoneCountry: 'US' as CountryCode,
  about: '',
  copyFromId: '__fresh__',
};
const EMPTY_MANAGER = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  phone: '',
  countryCode: 'US' as CountryCode,
};

function emptyBranchForm(phoneCountry: CountryCode, copyFromId = '__fresh__'): typeof EMPTY_BRANCH {
  return { ...EMPTY_BRANCH, phoneCountry, copyFromId };
}

function emptyManagerForm(countryCode: CountryCode): typeof EMPTY_MANAGER {
  return { ...EMPTY_MANAGER, countryCode };
}

const LEGACY_CREATE_DRAFT_KEY = 'salon-admin:branch-create-draft';

type CreateDraft = {
  branch: typeof EMPTY_BRANCH;
  manager: typeof EMPTY_MANAGER;
  step: 1 | 2 | 3;
};

function createDraftHasContent(draft: { branch: typeof EMPTY_BRANCH; manager: typeof EMPTY_MANAGER }) {
  const b = draft.branch;
  const m = draft.manager;
  return Boolean(
    b.name.trim() ||
      b.city.trim() ||
      b.address.trim() ||
      b.email.trim() ||
      b.phone.trim() ||
      b.about.trim() ||
      m.name.trim() ||
      m.email.trim() ||
      m.phone.trim()
  );
}

const ERROR_FIELD_CLASS = 'border-red-500 focus-visible:ring-red-500';
const BRANCH_FORM_INPUT =
  'text-sm h-9 border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)] focus-visible:ring-offset-0';
const BRANCH_FORM_TEXTAREA =
  'text-sm min-h-[72px] border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)] focus-visible:ring-offset-0';
const BRANCH_FORM_CARD =
  'rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-3.5 shadow-sm';
const BRANCH_PRIMARY_BTN =
  'bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white';
const BRANCH_ERROR_KEYS = ['branchName', 'city', 'phone', 'address', 'email', 'about'] as const;
const MANAGER_ERROR_KEYS = [
  'managerName',
  'managerEmail',
  'password',
  'confirmPassword',
  'managerPhone',
] as const;

const FIELD_ERROR_LABELS: Record<string, string> = {
  branchName: 'Branch name',
  city: 'City',
  phone: 'Branch phone',
  address: 'Address',
  email: 'Branch contact email',
  about: 'About this branch',
  managerName: 'Manager full name',
  managerEmail: 'Manager login email',
  password: 'Password',
  confirmPassword: 'Confirm password',
  managerPhone: 'Manager phone',
};

const FIELD_ANCHOR_IDS: Record<string, string> = {
  branchName: 'branch-field-name',
  city: 'branch-field-city',
  phone: 'branch-field-phone',
  address: 'branch-field-address',
  email: 'branch-field-email',
  about: 'branch-field-about',
  managerName: 'branch-field-manager-name',
  managerEmail: 'branch-field-manager-email',
  password: 'branch-field-manager-password',
  confirmPassword: 'branch-field-manager-confirm',
  managerPhone: 'branch-field-manager-phone',
};

function getPasswordMatchState(password: string, confirm: string): 'idle' | 'match' | 'mismatch' {
  if (!confirm) return 'idle';
  return password === confirm ? 'match' : 'mismatch';
}

function validateRequiredPhone(
  value: string,
  country?: CountryCode | null
): string | undefined {
  return (
    validateNationalPhoneLength(value, { required: true, country: country || undefined }) ||
    undefined
  );
}

function validateBranchFields(
  data: typeof EMPTY_BRANCH,
  existingBranches: { id: string; name: string }[] = [],
  editingId?: string | null
): Record<string, string> {
  const next: Record<string, string> = {};
  const nameErr = textLengthError(data.name, {
    required: true,
    min: FORM_LIMITS.name.min,
    max: FORM_LIMITS.name.max,
    label: 'Branch name',
  });
  if (nameErr) next.branchName = nameErr;
  else if (
    existingBranches.some(
      (row) =>
        row.id !== editingId &&
        row.name.trim().toLowerCase() === data.name.trim().toLowerCase()
    )
  ) {
    next.branchName = 'A branch with this name already exists';
  }

  const cityErr = textLengthError(data.city, {
    required: true,
    min: FORM_LIMITS.city.min,
    max: FORM_LIMITS.city.max,
    label: 'City',
  });
  if (cityErr) next.city = cityErr;

  const phoneError = validateRequiredPhone(data.phone, data.phoneCountry);
  if (phoneError) next.phone = phoneError;

  const addressErr = textLengthError(data.address, {
    required: true,
    min: FORM_LIMITS.address.min,
    max: FORM_LIMITS.address.max,
    label: 'Address',
  });
  if (addressErr) next.address = addressErr;

  if (!data.email.trim()) next.email = 'Contact email is required';
  else if (!isValidEmailAddress(data.email)) next.email = 'Enter a valid email';

  const aboutErr = textLengthError(data.about, {
    required: true,
    min: FORM_LIMITS.branchAbout.min,
    max: FORM_LIMITS.branchAbout.max,
    label: 'About',
  });
  if (aboutErr) next.about = aboutErr;
  return next;
}

function validateManagerFields(
  data: typeof EMPTY_MANAGER,
  branchEmail = '',
  existingManagerEmails: string[] = []
): Record<string, string> {
  const next: Record<string, string> = {};
  const nameErr = lettersNameError(data.name, {
    required: true,
    min: FORM_LIMITS.name.min,
    max: FORM_LIMITS.name.max,
    label: 'Manager name',
  });
  if (nameErr) next.managerName = nameErr;

  const loginEmail = data.email.trim().toLowerCase();
  if (!data.email.trim()) next.managerEmail = 'Login email is required';
  else if (!isValidEmailAddress(data.email)) next.managerEmail = 'Enter a valid email';
  else if (branchEmail.trim() && loginEmail === branchEmail.trim().toLowerCase()) {
    next.managerEmail = 'Use a different email than the branch contact email';
  } else if (existingManagerEmails.some((email) => email.trim().toLowerCase() === loginEmail)) {
    next.managerEmail = 'This login email is already used by another manager';
  }

  const pwdErr = passwordError(data.password, { required: true });
  if (pwdErr) next.password = pwdErr;

  if (!data.confirmPassword.trim()) next.confirmPassword = 'Confirm your password';
  else if (data.password !== data.confirmPassword) next.confirmPassword = 'Passwords do not match';

  const phoneError = validateRequiredPhone(data.phone, data.countryCode);
  if (phoneError) next.managerPhone = phoneError;

  return next;
}

function firstErrorKey(fieldErrors: Record<string, string>, preferredOrder: readonly string[]) {
  return preferredOrder.find((key) => fieldErrors[key]) || Object.keys(fieldErrors)[0];
}

function scrollToFieldError(fieldErrors: Record<string, string>, preferredOrder: readonly string[]) {
  const key = firstErrorKey(fieldErrors, preferredOrder);
  if (!key) return;
  const el = document.getElementById(FIELD_ANCHOR_IDS[key] || '');
  if (!el) return;
  requestAnimationFrame(() => {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const focusable = el.querySelector<HTMLElement>('input, textarea, select, [tabindex]') || el;
    if (typeof focusable.focus === 'function') {
      focusable.focus({ preventScroll: true });
    }
  });
}

function errorCountLabel(fieldErrors: Record<string, string>) {
  const labels = Object.keys(fieldErrors)
    .map((key) => FIELD_ERROR_LABELS[key])
    .filter(Boolean);
  if (labels.length === 0) return '';
  if (labels.length === 1) return `${labels[0]} needs attention`;
  if (labels.length === 2) return `${labels[0]} and ${labels[1]} need attention`;
  return `${labels.length} required fields need attention`;
}

export default function BranchesPage() {
  const { toast } = useToast();
  const router = useRouter();
  const { user } = useAuth();
  const { isHQ, salonReady, reloadSalons, selectSalon, salonId } = useSalon();
  const defaultPhoneCountry = useDefaultPhoneCountry();
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [managersBySalon, setManagersBySalon] = useState<Record<string, BranchManagerRecord>>({});
  const [loading, setLoading] = useState(true);
  useSignalPageReady(salonReady && !loading);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<BranchRow | null>(null);
  const [branch, setBranch] = useState(() => emptyBranchForm('US'));
  const [manager, setManager] = useState(() => emptyManagerForm('US'));
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Keep empty phone defaults in sync with Settings currency (do not rewrite typed numbers).
  useEffect(() => {
    setBranch((prev) => {
      if (prev.phone.trim() || prev.phoneCountry === defaultPhoneCountry) return prev;
      return { ...prev, phoneCountry: defaultPhoneCountry };
    });
    setManager((prev) => {
      if (prev.phone.trim() || prev.countryCode === defaultPhoneCountry) return prev;
      return { ...prev, countryCode: defaultPhoneCountry };
    });
  }, [defaultPhoneCountry]);
  const [selectedBranch, setSelectedBranch] = useState<BranchRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  /** Inline manager panel inside edit dialog — avoids a second modal. */
  const [managerPanelMode, setManagerPanelMode] = useState<'view' | 'edit' | 'replace' | 'add'>('view');
  const [managerSaving, setManagerSaving] = useState(false);
  const [setupPreview, setSetupPreview] = useState<{
    loading: boolean;
    hours: string;
    cancellation: string;
    reschedule: string;
    tax: string;
  } | null>(null);
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(1);
  const [managerCreateAttempted, setManagerCreateAttempted] = useState(false);
  const ignoreSubmitUntilRef = useRef(0);
  const [showManagerPassword, setShowManagerPassword] = useState(false);
  const [showManagerConfirmPassword, setShowManagerConfirmPassword] = useState(false);
  const [showInlinePassword, setShowInlinePassword] = useState(false);
  const [showInlineConfirmPassword, setShowInlineConfirmPassword] = useState(false);
  const createDraftRef = useRef<CreateDraft | null>(null);
  /** When true, closing the dialog must not re-save an in-progress create draft. */
  const suppressCreateDraftSnapshotRef = useRef(false);
  const [removeTarget, setRemoveTarget] = useState<BranchRow | null>(null);
  const [removeChecking, setRemoveChecking] = useState(false);
  const [removeSaving, setRemoveSaving] = useState(false);
  const [removeBlockers, setRemoveBlockers] = useState<BranchDeleteBlocker | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [activeConfirmTarget, setActiveConfirmTarget] = useState<{
    row: BranchRow;
    action: 'activate' | 'hide';
  } | null>(null);
  const [activeConfirmSaving, setActiveConfirmSaving] = useState(false);
  const [branchSearch, setBranchSearch] = useState('');
  const [branchStatusFilter, setBranchStatusFilter] = useState<'all' | 'active' | 'hidden' | 'hq'>(
    'all'
  );
  const [branchSort, setBranchSort] = useState<'newest' | 'name-asc' | 'name-desc'>('newest');
  const [branchCardStats, setBranchCardStats] = useState<Record<string, BranchCardStats>>({});

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_CREATE_DRAFT_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!user || !salonReady) return;
    if (!isHQ) {
      router.replace('/dashboard');
      return;
    }
    void loadBranches();
  }, [user, isHQ, salonReady, router]);

  useEffect(() => {
    const sourceId =
      dialogOpen && !editing && branch.copyFromId && branch.copyFromId !== '__fresh__'
        ? branch.copyFromId
        : null;

    if (!sourceId) {
      setSetupPreview(null);
      return;
    }

    let cancelled = false;
    setSetupPreview({
      loading: true,
      hours: 'Loading…',
      cancellation: 'Loading…',
      reschedule: 'Loading…',
      tax: 'Loading…',
    });

    (async () => {
      const salonRow = (await api.salon(sourceId).catch(() => null)) as any;
      const policies = (await api.policies(sourceId).catch(() => null)) as any;
      const cancelRow = policies?.cancellation || null;
      const rescheduleRow = policies?.reschedule || null;
      const taxRow = policies?.tax || null;

      if (cancelled) return;
      setSetupPreview({
        loading: false,
        hours: summarizeBusinessHours(salonRow?.business_hours),
        cancellation: summarizeCancellationPolicy(cancelRow),
        reschedule: summarizeReschedulePolicy(rescheduleRow),
        tax: summarizeTaxPolicy(taxRow),
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [dialogOpen, editing, branch.copyFromId]);

  async function loadBranchCardStats(rows: BranchRow[]) {
    if (!rows.length) {
      setBranchCardStats({});
      return;
    }

    const loadingMap: Record<string, BranchCardStats> = {};
    for (const row of rows) {
      loadingMap[row.id] = {
        appointments: 0,
        appointmentsTrendPct: null,
        staff: 0,
        revenue: 0,
        loading: true,
      };
    }
    setBranchCardStats(loadingMap);

    const now = new Date();
    const monthStart = format(startOfMonth(now), 'yyyy-MM-dd');
    const monthEnd = format(endOfMonth(now), 'yyyy-MM-dd');
    const prevStart = format(startOfMonth(subMonths(now, 1)), 'yyyy-MM-dd');
    const prevEnd = format(endOfMonth(subMonths(now, 1)), 'yyyy-MM-dd');
    // Match Payments page window so branch revenue is comparable
    const historyStart = format(subDays(startOfDay(now), 90), 'yyyy-MM-dd');

    const summary = (await api.branchesSummary({
      salonIds: rows.map((row) => row.id).join(','),
      historyStart,
      monthStart,
      monthEnd,
      prevStart,
      prevEnd,
    }).catch(() => ({}))) as Record<string, { appointments?: number; appointmentsTrendPct?: number | null; staff?: number; revenue?: number }>;

    const results = await Promise.all(
      rows.map(async (row) => {
        try {
          const card = summary[row.id];
          if (card) {
            return [
              row.id,
              {
                appointments: Number(card.appointments || 0),
                appointmentsTrendPct: card.appointmentsTrendPct ?? 0,
                staff: Number(card.staff || 0),
                revenue: Number(card.revenue || 0),
                loading: false,
              } satisfies BranchCardStats,
            ] as const;
          }
          const [appointments, pros] = await Promise.all([
            fetchAllPages<any>((page, pageSize) =>
              api.appointments({ page, pageSize, from: historyStart }, row.id)
            ),
            api.professionals(row.id, false),
          ]);

          // Same revenue pipeline as Payments: visit revenue + collected policy dues
          const seedMaps = buildRescheduleMaps(appointments);
          let paymentLookupIds = expandPaymentLookupIds(
            appointments.map((appt) => appt.id).filter(Boolean),
            seedMaps
          );
          const knownIds = new Set(appointments.map((appt) => appt.id));
          const missingAncestorIds = paymentLookupIds
            .filter((id) => !knownIds.has(id))
            .slice(0, 20);
          let revenueAppointments = appointments;
          if (missingAncestorIds.length > 0) {
            const fetchedAncestors = (
              await Promise.all(
                missingAncestorIds.map((id) => api.appointment(id).catch(() => null))
              )
            ).filter(Boolean) as any[];
            if (fetchedAncestors.length > 0) {
              revenueAppointments = [...appointments, ...fetchedAncestors];
              paymentLookupIds = expandPaymentLookupIds(
                appointments.map((appt) => appt.id).filter(Boolean),
                buildRescheduleMaps(revenueAppointments)
              );
            }
          }

          const paymentTxs = await fetchPaymentsForAppointmentIds(
            paymentLookupIds,
            row.id
          );
          const paymentTransactionsMap: Record<string, any[]> = {};
          paymentTxs.forEach((tx: any) => {
            const id = tx.appointment_id;
            if (!id) return;
            paymentTransactionsMap[id] = [...(paymentTransactionsMap[id] || []), tx];
          });
          const txTotalsMap = buildTxTotalsMap(paymentTxs);
          const rescheduleMaps = buildRescheduleMaps(revenueAppointments);
          const sharedPaymentMaps = buildSharedPaymentMaps(revenueAppointments);
          const visitRevenue = revenueAppointments.reduce(
            (sum, appt) =>
              sum +
              getRevenueAmountForAppointment(
                appt,
                txTotalsMap,
                rescheduleMaps,
                sharedPaymentMaps
              ),
            0
          );
          const collectedDuesOutsideVisits = getCollectedPolicyFeesOutsideVisitRevenue(
            revenueAppointments,
            paymentTransactionsMap,
            txTotalsMap,
            rescheduleMaps,
            sharedPaymentMaps
          );
          const revenue = visitRevenue + collectedDuesOutsideVisits;

          const appointmentsThisMonth = appointments.filter(
            (appt) =>
              String(appt.appointment_date || '') >= monthStart &&
              String(appt.appointment_date || '') <= monthEnd
          ).length;
          const appointmentsPrevMonth = appointments.filter(
            (appt) =>
              String(appt.appointment_date || '') >= prevStart &&
              String(appt.appointment_date || '') <= prevEnd
          ).length;

          let appointmentsTrendPct: number | null = null;
          if (appointmentsPrevMonth > 0) {
            appointmentsTrendPct =
              ((appointmentsThisMonth - appointmentsPrevMonth) / appointmentsPrevMonth) * 100;
          } else if (appointmentsThisMonth > 0) {
            appointmentsTrendPct = 100;
          } else {
            appointmentsTrendPct = 0;
          }

          return [
            row.id,
            {
              appointments: appointmentsThisMonth,
              appointmentsTrendPct,
              staff: asList(pros).length,
              revenue,
              loading: false,
            } satisfies BranchCardStats,
          ] as const;
        } catch {
          return [
            row.id,
            {
              appointments: 0,
              appointmentsTrendPct: 0,
              staff: 0,
              revenue: 0,
              loading: false,
            } satisfies BranchCardStats,
          ] as const;
        }
      })
    );

    setBranchCardStats(Object.fromEntries(results));
  }

  async function loadBranches() {
    const data = asList<any>(await api.salons());
    const activeBranches = (data || []).filter((row: any) => !row.deleted_at);
    setBranches(activeBranches);
    setLoading(false);
    void loadBranchCardStats(activeBranches);
    const adminRows = asList<any>(await api.admins());
    {
      const userIds = Array.from(
        new Set((adminRows || []).map((row: { user_id?: string }) => row.user_id).filter(Boolean))
      ) as string[];

      // Manager login email lives in auth.users (not salons.email).
      // create-admin also deletes profiles, so profiles.email is often missing/wrong.
      const authById = await fetchAuthNamesMap(userIds);

      let profilesById: Record<
        string,
        { first_name?: string | null; last_name?: string | null; email?: string | null }
      > = {};
      if (userIds.length) {
        const profiles = adminRows.map((row: any) => ({
          id: row.user_id || row.userId,
          first_name: row.first_name || row.firstName || null,
          last_name: row.last_name || row.lastName || null,
          email: row.email || null,
        }));
        (profiles || []).forEach(
          (profile: {
            id: string;
            first_name?: string | null;
            last_name?: string | null;
            email?: string | null;
          }) => {
          profilesById[profile.id] = profile;
          }
        );
      }

      const map: Record<string, BranchManagerRecord> = {};
      (adminRows || []).forEach(
        (row: {
          id: string;
          salon_id: string | null;
          user_id?: string | null;
          mobile?: string | null;
          country_code?: string | null;
          is_active?: boolean | number | null;
          admin_type?: string | null;
          first_name?: string | null;
          last_name?: string | null;
          email?: string | null;
        }) => {
          // Only active branch admins count — deactivated (replaced) logins stay hidden.
          if (row.is_active === false || row.is_active === 0) return;
          if (row.admin_type === 'super_admin') return;
          if (!row.salon_id || map[row.salon_id] || !row.user_id) return;
          const auth = authById[row.user_id];
          const profile = profilesById[row.user_id];
          const nameFromRow = `${row.first_name || ''} ${row.last_name || ''}`.trim();
          const nameFromAuth = `${auth?.first_name || ''} ${auth?.last_name || ''}`.trim();
          const nameFromProfile = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim();
          const email = auth?.email || profile?.email || row.email || '';
          const emailLocal = email.includes('@') ? email.split('@')[0] : '';
          map[row.salon_id] = {
            adminId: row.id,
            userId: row.user_id,
            name: nameFromRow || nameFromAuth || nameFromProfile || emailLocal || 'Not assigned',
            // Prefer auth login email — never fall back to salon contact email
            email,
            phone: row.mobile || '',
            countryCode: resolveCountryCode(row.country_code, row.mobile),
          };
        }
      );
      setManagersBySalon(map);
    }
    setLoading(false);
  }

  function openManagerPanel(row: BranchRow, mode: 'edit' | 'replace' | 'add') {
    snapshotCreateDraft();
    setEditing(row);
    setBranch({
      name: row.name || '',
      city: row.city || '',
      address: row.location || '',
      email: row.email || '',
      phone: row.phone || '',
      phoneCountry: resolveCountryCode(null, row.phone, defaultPhoneCountry),
      about: row.description || '',
      copyFromId: '__fresh__',
    });
    setErrors({});
    setManagerPanelMode(mode);
    if (mode === 'edit') {
      const existing = managersBySalon[row.id];
      setManager({
        name: existing?.name || '',
        email: existing?.email || '',
        password: '',
        confirmPassword: '',
        phone: existing?.phone || '',
        countryCode:
          existing?.countryCode ||
          resolveCountryCode(null, existing?.phone, defaultPhoneCountry),
      });
    } else {
      setManager(emptyManagerForm(defaultPhoneCountry));
    }
    setDialogOpen(true);
    setDetailOpen(false);
  }

  function resetForm() {
    setEditing(null);
    setBranch(emptyBranchForm(defaultPhoneCountry));
    setManager(emptyManagerForm(defaultPhoneCountry));
    setErrors({});
    setManagerPanelMode('view');
    setCreateStep(1);
    setManagerCreateAttempted(false);
    setShowManagerPassword(false);
    setShowManagerConfirmPassword(false);
    setShowInlinePassword(false);
    setShowInlineConfirmPassword(false);
    setSetupPreview(null);
  }

  function clearCreateFormAfterSuccess() {
    suppressCreateDraftSnapshotRef.current = true;
    createDraftRef.current = null;
    resetForm();
  }

  function snapshotCreateDraft(
    nextBranch = branch,
    nextManager = manager,
    nextStep = createStep
  ) {
    if (suppressCreateDraftSnapshotRef.current) {
      createDraftRef.current = null;
      return;
    }
    if (createDraftHasContent({ branch: nextBranch, manager: nextManager })) {
      createDraftRef.current = {
        branch: { ...nextBranch },
        manager: { ...nextManager },
        step: nextStep,
      };
      return;
    }
    createDraftRef.current = null;
  }

  function applyCreateDraft(draft: CreateDraft) {
    let restoredStep = draft.step;
    if (restoredStep === 2 && branches.length === 0) restoredStep = 1;
    const restoredDetailErrors = validateBranchFields(draft.branch, branches);
    if (Object.keys(restoredDetailErrors).length > 0 && restoredStep !== 1) {
      restoredStep = 1;
      setErrors(restoredDetailErrors);
    } else {
      setErrors({});
    }
    setBranch(draft.branch);
    setManager(draft.manager);
    setCreateStep(restoredStep);
    snapshotCreateDraft(draft.branch, draft.manager, restoredStep);
  }

  function closeBranchDialog() {
    if (!editing) {
      if (suppressCreateDraftSnapshotRef.current) {
        createDraftRef.current = null;
        suppressCreateDraftSnapshotRef.current = false;
        resetForm();
      } else {
        snapshotCreateDraft();
        setErrors({});
        setManagerPanelMode('view');
        setShowManagerPassword(false);
        setShowManagerConfirmPassword(false);
        setManagerCreateAttempted(false);
      }
    } else {
      const draft = createDraftRef.current;
      if (draft && createDraftHasContent(draft)) {
        setBranch(draft.branch);
        setManager(draft.manager);
        setCreateStep(draft.step === 2 && branches.length === 0 ? 1 : draft.step);
      } else {
        resetForm();
      }
      setEditing(null);
      setErrors({});
      setManagerPanelMode('view');
      setShowInlinePassword(false);
      setShowInlineConfirmPassword(false);
    }
    setDialogOpen(false);
  }

  function openCreate() {
    // Branch creation is an HQ-wide action. Allow it on All branches, HQ, or any
    // selected branch — do not block when the sidebar is on "All branches".
    if (!isHQ) return;
    setEditing(null);
    setErrors({});
    setManagerPanelMode('view');
    setShowManagerPassword(false);
    setShowManagerConfirmPassword(false);
    setManagerCreateAttempted(false);
    suppressCreateDraftSnapshotRef.current = false;
    const draft = createDraftRef.current;
    // Only restore an intentional mid-flow draft (Close / accidental dismiss).
    // Never keep live form state after a successful create.
    if (draft && createDraftHasContent(draft)) {
      applyCreateDraft(draft);
    } else {
      createDraftRef.current = null;
      setBranch(
        emptyBranchForm(defaultPhoneCountry, branches[0]?.id || '__fresh__')
      );
      setManager(emptyManagerForm(defaultPhoneCountry));
      setCreateStep(1);
      setSetupPreview(null);
    }
    setDialogOpen(true);
  }

  function openEdit(row: BranchRow) {
    snapshotCreateDraft();
    setEditing(row);
    setBranch({
      name: row.name || '',
      city: row.city || '',
      address: row.location || '',
      email: row.email || '',
      phone: row.phone || '',
      phoneCountry: resolveCountryCode(null, row.phone, defaultPhoneCountry),
      about: row.description || '',
      copyFromId: '__fresh__',
    });
    setManager(emptyManagerForm(defaultPhoneCountry));
    setErrors({});
    const resolvedHqId =
      branches.find((b: any) => Boolean(b.is_hq))?.id || branches[0]?.id || null;
    const isHq = Boolean(row.is_hq || (resolvedHqId && row.id === resolvedHqId));
    // Non-HQ branches must always have a Branch Admin — open Add when missing.
    if (!isHq && !managersBySalon[row.id]) {
      setManagerPanelMode('add');
    } else {
      setManagerPanelMode('view');
    }
    setDialogOpen(true);
  }

  async function copyPolicies(sourceId: string, targetId: string) {
    const policies = (await api.policies(sourceId).catch(() => null)) as any;
    if (!policies) return;
    const strip = (row: any) => {
      if (!row) return undefined;
      const { id: _id, created_at: _c, updated_at: _u, salon_id: _s, ...rest } = row;
      return rest;
    };
    await api.savePolicies(
      {
        cancellation: strip(policies.cancellation),
        reschedule: strip(policies.reschedule),
        missed: strip(policies.missed),
        tax: strip(policies.tax),
      },
      targetId
    );
  }

  async function createBranchManager(
    salonId: string,
    data: {
      name: string;
      email: string;
      password: string;
      phone: string;
      countryCode: CountryCode;
    }
  ) {
    await api.createAdmin({
      email: data.email.trim(),
      password: data.password,
      displayName: data.name.trim(),
      adminType: 'admin',
      salonId,
      mobile: data.phone.trim() || undefined,
      countryCode: data.countryCode,
    });
  }

  async function updateExistingManager(
    existing: BranchManagerRecord,
    data: {
      name: string;
      email: string;
      password: string;
      phone: string;
      countryCode: CountryCode;
    }
  ) {
    await api.updateAdmin(existing.adminId, {
      displayName: data.name.trim(),
      mobile: data.phone.trim() || undefined,
      countryCode: data.countryCode || undefined,
    });
  }

  async function saveInlineManager() {
    if (!editing) return;
    const next: Record<string, string> = {};
    const nameErr = lettersNameError(manager.name, {
      required: true,
      min: FORM_LIMITS.name.min,
      max: FORM_LIMITS.name.max,
      label: 'Manager name',
    });
    if (nameErr) next.managerName = nameErr;
    if (!manager.email.trim()) next.managerEmail = 'Login email is required';
    else if (!isValidEmailAddress(manager.email)) {
      next.managerEmail = 'Enter a valid email';
    }
    if (managerPanelMode === 'edit') {
      if (manager.password || manager.confirmPassword) {
        const pwdErr = passwordError(manager.password, { required: true });
        if (pwdErr) next.password = pwdErr;
        if (manager.password !== manager.confirmPassword) {
          next.confirmPassword = 'Passwords do not match';
        }
      }
    } else {
      const pwdErr = passwordError(manager.password, { required: true });
      if (pwdErr) next.password = pwdErr;
      if (manager.password !== manager.confirmPassword) {
        next.confirmPassword = 'Passwords do not match';
      }
    }
    const phoneError = validateRequiredPhone(manager.phone, manager.countryCode);
    if (phoneError) next.managerPhone = phoneError;
    setErrors((prev) => ({ ...prev, ...next }));
    if (Object.keys(next).length > 0) return;

    // Demo mode: apiRequest intercepts writes into session JSON (no MySQL).

    setManagerSaving(true);
    try {
      if (managerPanelMode === 'edit') {
        const existing = managersBySalon[editing.id];
        if (!existing) throw new Error('No manager found for this branch');
        await updateExistingManager(existing, manager);
        toast({
          title: 'Manager updated',
          description: manager.password
            ? `${manager.name.trim()} saved. Login and password updated.`
            : `${manager.name.trim()} saved.`,
        });
      } else {
        try {
          const emailCheck = (await api.checkAdminEmailAvailable(manager.email.trim())) as {
            available?: boolean;
            message?: string;
          };
          if (emailCheck && emailCheck.available === false) {
            setErrors((prev) => ({
              ...prev,
              managerEmail:
                emailCheck.message ||
                'This email is already in use. Use a different email for Branch Admin.',
            }));
            toast({
              title: 'Email unavailable',
              description:
                emailCheck.message ||
                'This email is already in use. Use a different email for Branch Admin.',
              variant: 'destructive',
            });
            return;
          }
        } catch {
          /* atomic createAdmin still enforces uniqueness */
        }
        const previousManager =
          managerPanelMode === 'replace' ? managersBySalon[editing.id] : undefined;
        await createBranchManager(editing.id, manager);
        // Replace must never leave two active managers — deactivate the previous login.
        if (previousManager?.adminId) {
          try {
            await api.updateAdmin(previousManager.adminId, { isActive: false });
          } catch (deactivateError) {
            console.error('Failed to deactivate previous branch manager', deactivateError);
            toast({
              title: 'New manager created',
              description:
                'Could not deactivate the previous login automatically. Remove it from Admin Users if it still works.',
              variant: 'destructive',
            });
          }
        }
        toast({
          title: managerPanelMode === 'replace' ? 'Manager replaced' : 'Manager added',
          description: `They can sign in with ${manager.email.trim()}`,
        });
      }
      setManager(emptyManagerForm(defaultPhoneCountry));
      setManagerPanelMode('view');
      await loadBranches();
      await reloadSalons();
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to save manager',
        variant: 'destructive',
      });
    } finally {
      setManagerSaving(false);
    }
  }

  function beginInlineManagerMode(mode: 'edit' | 'replace' | 'add') {
    setErrors((prev) => {
      const { managerName, managerEmail, password, confirmPassword, managerPhone, ...rest } = prev;
      return rest;
    });
    setManagerPanelMode(mode);
    setShowInlinePassword(false);
    setShowInlineConfirmPassword(false);
    if (mode === 'edit' && editing) {
      const existing = managersBySalon[editing.id];
      setManager({
        name: existing?.name || '',
        email: existing?.email || '',
        password: '',
        confirmPassword: '',
        phone: existing?.phone || '',
        countryCode:
          existing?.countryCode ||
          resolveCountryCode(null, existing?.phone, defaultPhoneCountry),
      });
    } else {
      setManager(emptyManagerForm(defaultPhoneCountry));
    }
  }

  function cancelInlineManagerMode() {
    // Never return to an empty manager state — every non-HQ branch needs a Branch Admin.
    if (
      editing &&
      !isHqBranch &&
      !managersBySalon[editing.id] &&
      (managerPanelMode === 'add' || managerPanelMode === 'replace')
    ) {
      setManager(emptyManagerForm(defaultPhoneCountry));
      setManagerPanelMode('add');
      setShowInlinePassword(false);
      setShowInlineConfirmPassword(false);
      toast({
        title: 'Branch Admin required',
        description: 'This branch must have a Branch Admin. Add one before leaving this step.',
        variant: 'destructive',
      });
      return;
    }
    setManager(emptyManagerForm(defaultPhoneCountry));
    setManagerPanelMode('view');
    setShowInlinePassword(false);
    setShowInlineConfirmPassword(false);
    setErrors((prev) => {
      const { managerName, managerEmail, password, confirmPassword, ...rest } = prev;
      return rest;
    });
  }

  const hqSalonId = branches.find((b: any) => Boolean(b.is_hq))?.id || branches[0]?.id || null;
  const isHqBranch = Boolean(editing && (editing.is_hq || (hqSalonId && editing.id === hqSalonId)));

  const branchStats = useMemo(() => {
    let active = 0;
    let hq = 0;
    let hidden = 0;
    for (const row of branches) {
      const isHq = Boolean(row.is_hq || (hqSalonId && row.id === hqSalonId));
      if (isHq) hq += 1;
      if (isHq || isBranchActive(row.is_active)) active += 1;
      else hidden += 1;
    }
    return {
      total: branches.length,
      active,
      hq,
      hidden,
    };
  }, [branches, hqSalonId]);

  const filteredBranches = useMemo(() => {
    const query = branchSearch.trim().toLowerCase();
    const list = branches.filter((row) => {
      const isHq = Boolean(row.is_hq || (hqSalonId && row.id === hqSalonId));
      const isHidden = !isHq && !isBranchActive(row.is_active);
      if (branchStatusFilter === 'active' && isHidden) return false;
      if (branchStatusFilter === 'hidden' && !isHidden) return false;
      if (branchStatusFilter === 'hq' && !isHq) return false;
      if (!query) return true;
      const manager = managersBySalon[row.id];
      const haystack = [
        row.name,
        row.city,
        row.location,
        row.phone,
        row.email,
        manager?.name,
        manager?.email,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (branchSort === 'name-asc') return a.name.localeCompare(b.name);
      if (branchSort === 'name-desc') return b.name.localeCompare(a.name);
      // newest: HQ first, then keep API order as a stable fallback
      const aHq = Boolean(a.is_hq || (hqSalonId && a.id === hqSalonId));
      const bHq = Boolean(b.is_hq || (hqSalonId && b.id === hqSalonId));
      if (aHq !== bHq) return aHq ? -1 : 1;
      return 0;
    });
    return sorted;
  }, [
    branches,
    branchSearch,
    branchStatusFilter,
    branchSort,
    hqSalonId,
    managersBySalon,
  ]);
  const existingManager = editing ? managersBySalon[editing.id] : undefined;
  /** Manager login fields only appear when creating a non-HQ branch. */
  const showManagerLogin = !editing && !isHqBranch;

  const existingManagerEmails = Object.values(managersBySalon)
    .map((row) => row.email)
    .filter(Boolean);

  function currentBranchErrors() {
    return validateBranchFields(branch, branches, editing?.id);
  }

  function currentManagerErrors() {
    return validateManagerFields(manager, branch.email, existingManagerEmails);
  }

  function mergeErrors(fieldErrors: Record<string, string>) {
    setErrors((prev) => ({ ...prev, ...fieldErrors }));
  }

  function clearManagerErrors() {
    setErrors((prev) => {
      const next = { ...prev };
      MANAGER_ERROR_KEYS.forEach((key) => {
        delete next[key];
      });
      return next;
    });
  }

  function enterManagerStep() {
    ignoreSubmitUntilRef.current = Date.now() + 500;
    setManagerCreateAttempted(false);
    clearManagerErrors();
    setCreateStep(3);
  }

  function revealStepErrors(
    fieldErrors: Record<string, string>,
    preferredOrder: readonly string[],
    toastCopy?: { title?: string; description?: string; showToast?: boolean }
  ) {
    mergeErrors(fieldErrors);
    const keys = Object.keys(fieldErrors);
    // Only toast when caller passes toastCopy (scroll-only calls omit it).
    if (toastCopy && toastCopy.showToast !== false && keys.length > 0) {
      const firstKey = firstErrorKey(fieldErrors, preferredOrder);
      const firstMessage = (firstKey && fieldErrors[firstKey]) || 'Fix the highlighted fields.';
      const fieldLabel = firstKey ? FIELD_ERROR_LABELS[firstKey] : undefined;
      const description =
        toastCopy?.description ||
        (keys.length > 1 ? `${firstMessage} (+${keys.length - 1} more)` : firstMessage);
      toast({
        title:
          toastCopy?.title ||
          (fieldLabel ? `${fieldLabel} needs attention` : 'Check highlighted fields'),
        description,
        variant: 'destructive',
      });
    }
    scrollToFieldError(fieldErrors, preferredOrder);
  }

  function isBranchStepComplete(): boolean {
    return Object.keys(currentBranchErrors()).length === 0;
  }

  function isManagerStepComplete(): boolean {
    return Object.keys(currentManagerErrors()).length === 0;
  }

  function blockUntilDetailsComplete(_reason: 'next' | 'jump' | 'create'): boolean {
    const branchErrors = currentBranchErrors();
    if (Object.keys(branchErrors).length === 0) return false;
    setCreateStep(1);
    revealStepErrors(branchErrors, BRANCH_ERROR_KEYS, {
      title: 'Complete branch details first',
    });
    return true;
  }

  function goToCreateStep(target: 1 | 2 | 3) {
    if (target === createStep) return;

    if (target > 1 && blockUntilDetailsComplete('jump')) return;

    if (target === 3) {
      enterManagerStep();
      return;
    }

    setCreateStep(target);

    if (target === 1) {
      const branchErrors = currentBranchErrors();
      if (Object.keys(branchErrors).length > 0) {
        revealStepErrors(branchErrors, BRANCH_ERROR_KEYS);
      }
    }
  }

  function goCreateNext() {
    if (createStep === 1) {
      if (blockUntilDetailsComplete('next')) return;
      setCreateStep(2);
      return;
    }
    if (createStep === 2) {
      if (blockUntilDetailsComplete('next')) return;
      enterManagerStep();
    }
  }

  function goCreateBack() {
    if (createStep === 3) {
      setCreateStep(2);
      return;
    }
    if (createStep === 2) {
      setCreateStep(1);
      const branchErrors = currentBranchErrors();
      if (Object.keys(branchErrors).length > 0) {
        revealStepErrors(branchErrors, BRANCH_ERROR_KEYS);
      }
    }
  }

  const createStepItems = [
    { id: 1 as const, label: 'Details' },
    { id: 2 as const, label: 'Setup' },
    { id: 3 as const, label: 'Manager' },
  ];

  const branchStepComplete = isBranchStepComplete();
  const managerStepComplete = isManagerStepComplete();
  const canCreateBranch = branchStepComplete && managerStepComplete;
  /** Non-HQ edit: branch details complete AND an active Branch Admin must exist. */
  const editHasRequiredManager = isHqBranch || Boolean(existingManager);
  const canSaveEditBranch = branchStepComplete && editHasRequiredManager;
  const visibleStepErrors = Object.fromEntries(
    Object.entries(errors).filter(([key]) =>
      createStep === 1 || editing
        ? BRANCH_ERROR_KEYS.includes(key as (typeof BRANCH_ERROR_KEYS)[number])
        : createStep === 3 && managerCreateAttempted
          ? MANAGER_ERROR_KEYS.includes(key as (typeof MANAGER_ERROR_KEYS)[number])
          : false
    )
  );
  const laterStepsLocked = !editing && !branchStepComplete;
  const passwordMatch = getPasswordMatchState(manager.password, manager.confirmPassword);
  const passwordMatchClass =
    passwordMatch === 'mismatch'
      ? ERROR_FIELD_CLASS
      : passwordMatch === 'match'
        ? 'border-emerald-500 focus-visible:ring-emerald-500'
        : '';

  useEffect(() => {
    if (!dialogOpen) return;
    setErrors((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const branchNow = validateBranchFields(branch, branches, editing?.id);
      const managerNow = managerCreateAttempted
        ? validateManagerFields(manager, branch.email, existingManagerEmails)
        : {};
      const next = { ...prev };
      let changed = false;
      for (const key of Object.keys(prev)) {
        const isManagerKey = MANAGER_ERROR_KEYS.includes(key as (typeof MANAGER_ERROR_KEYS)[number]);
        if (isManagerKey && !managerCreateAttempted) {
          delete next[key];
          changed = true;
          continue;
        }
        const current = branchNow[key] || managerNow[key];
        if (current) {
          if (next[key] !== current) {
            next[key] = current;
            changed = true;
          }
        } else if (next[key]) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [branch, manager, branches, dialogOpen, editing?.id, managersBySalon, managerCreateAttempted]);

  async function handleSave(event?: { preventDefault?: () => void }) {
    event?.preventDefault?.();
    if (!editing && Date.now() < ignoreSubmitUntilRef.current) {
      return;
    }

    if (editing) {
      const branchErrors = currentBranchErrors();
      if (Object.keys(branchErrors).length > 0) {
        revealStepErrors(branchErrors, BRANCH_ERROR_KEYS, {
          title: 'Missing required fields',
        });
        return;
      }
      const editingIsHq = Boolean(
        editing.is_hq || (hqSalonId && editing.id === hqSalonId)
      );
      if (!editingIsHq && !managersBySalon[editing.id]) {
        beginInlineManagerMode('add');
        toast({
          title: 'Branch Admin required',
          description:
            'Every branch must have a Branch Admin. Add one before saving this branch.',
          variant: 'destructive',
        });
        return;
      }
    } else {
      if (createStep !== 3) {
        goCreateNext();
        return;
      }
      if (blockUntilDetailsComplete('create')) return;
      setManagerCreateAttempted(true);
      const managerErrors = currentManagerErrors();
      if (Object.keys(managerErrors).length > 0) {
        revealStepErrors(managerErrors, MANAGER_ERROR_KEYS, {
          title: 'Fix manager details',
        });
        return;
      }
    }

    // Demo mode: apiRequest intercepts writes into session JSON (no MySQL).

    const trimmedName = branch.name.trim();
    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        city: branch.city.trim() || null,
        location: branch.address.trim() || null,
        slug: slugifySalonName(trimmedName),
        email: branch.email.trim() || null,
        phone: branch.phone.trim() || null,
        description: branch.about.trim() || null,
      };

      if (editing) {
        await api.updateSalon(editing.id, payload);
        toast({ title: 'Saved', description: `${trimmedName} updated.` });
        setEditing(null);
        const draft = createDraftRef.current;
        if (draft && createDraftHasContent(draft)) {
          setBranch(draft.branch);
          setManager(draft.manager);
          setCreateStep(draft.step === 2 && branches.length === 0 ? 1 : draft.step);
        } else {
          resetForm();
        }
        setDialogOpen(false);
      } else {
        const sourceId =
          branch.copyFromId && branch.copyFromId !== '__fresh__' ? branch.copyFromId : '';
        const source = sourceId
          ? branches.find((row) => row.id === sourceId) || null
          : null;
        // Start fresh: seed bookable default hours (same as Salon Profile defaults).
        // Clone path: copy source hours when present; still fall back to defaults so
        // booking never sees NULL business_hours on a brand-new branch.
        let sourceHours: any = { ...DEFAULT_SALON_BUSINESS_HOURS };
        let sourceCurrency = source?.currency || branches[0]?.currency || 'USD';
        if (source?.id) {
          const sourceSalon = (await api.salon(source.id).catch(() => null)) as any;
          sourceHours = sourceSalon?.business_hours || sourceHours;
          sourceCurrency = sourceSalon?.currency || sourceCurrency;
        }

        // Never keep a branch without a successful Branch Admin (manager) login.
        setManagerCreateAttempted(true);
        const preflightManagerErrors = currentManagerErrors();
        if (Object.keys(preflightManagerErrors).length > 0) {
          setCreateStep(3);
          revealStepErrors(preflightManagerErrors, MANAGER_ERROR_KEYS, {
            title: 'Branch admin required',
          });
          return;
        }

        // Fast client-side email check so we show a clear field error before any write.
        try {
          const emailCheck = (await api.checkAdminEmailAvailable(manager.email.trim())) as {
            available?: boolean;
            message?: string;
          };
          if (emailCheck && emailCheck.available === false) {
            setCreateStep(3);
            revealStepErrors(
              {
                managerEmail:
                  emailCheck.message ||
                  'This email is already in use. Use a different email for Branch Admin.',
              },
              MANAGER_ERROR_KEYS,
              { title: 'Branch admin email unavailable' }
            );
            return;
          }
        } catch {
          // If the check endpoint fails, the atomic create below still protects consistency.
        }

        // Atomic create: salon + Branch Admin in one DB transaction (no orphan branch).
        let created: any;
        try {
          created = await api.createSalonWithAdmin({
            ...payload,
            is_active: true,
            currency: sourceCurrency,
            business_hours: sourceHours,
            manager: {
              email: manager.email.trim(),
              password: manager.password,
              displayName: manager.name.trim(),
              mobile: manager.phone.trim() || undefined,
              countryCode: manager.countryCode,
            },
          });
        } catch (managerError: any) {
          const message =
            managerError?.message ||
            'Branch Admin could not be added. The branch was not created. Fix the manager details and try again.';
          setCreateStep(3);
          const looksLikeEmail =
            /email/i.test(message) || /already in use/i.test(message) || /customer/i.test(message);
          if (looksLikeEmail) {
            revealStepErrors({ managerEmail: message }, MANAGER_ERROR_KEYS, {
              title: 'Branch not created',
            });
          } else {
            toast({
              title: 'Branch not created',
              description: message,
              variant: 'destructive',
            });
          }
          return;
        }

        if (!created?.id) throw new Error('Branch was not created');

        if (source?.id) {
          try {
            await copyPolicies(source.id, created.id);
          } catch {
            // Policies can be set later; manager is the hard requirement and already saved.
          }
        }

        toast({
          title: 'Branch created',
          description: source
            ? `Setup cloned from ${source.name}. HQ services are enabled for this branch (manage under Services). Manager can sign in with ${manager.email.trim()}.`
            : `HQ services are enabled for this branch (manage under Services). Configure hours & policies in Settings. Manager can sign in with ${manager.email.trim()}.`,
        });

        // Successful create must not leave Details / Setup / Manager fields for the next open.
        clearCreateFormAfterSuccess();
        setDialogOpen(false);
      }

      await loadBranches();
      await reloadSalons();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message || 'Failed to save branch', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  function requestToggleActive(row: BranchRow) {
    if (row.id === hqSalonId) return;
    const currentlyActive = isBranchActive(row.is_active);
    setActiveConfirmTarget({
      row,
      action: currentlyActive ? 'hide' : 'activate',
    });
  }

  async function confirmToggleActive() {
    if (!activeConfirmTarget) return;
    const { row, action } = activeConfirmTarget;
    if (row.id === hqSalonId) return;

    setActiveConfirmSaving(true);
    const next = action === 'activate';
    let error: any = null;
    try {
      await api.updateSalon(row.id, { is_active: next });
    } catch (err: any) {
      error = err;
    }

    setActiveConfirmSaving(false);

    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
      return;
    }

    // Optimistic UI — MySQL returns 0/1; update local state immediately so the card grays out.
    setBranches((prev) =>
      prev.map((b) => (b.id === row.id ? { ...b, is_active: next ? 1 : 0 } : b))
    );
    setSelectedBranch((prev) =>
      prev && prev.id === row.id ? { ...prev, is_active: next ? 1 : 0 } : prev
    );

    setActiveConfirmTarget(null);
    // If the hidden branch was selected in the sidebar, drop back to All branches.
    if (!next && salonId === row.id) {
      selectSalon(null);
    }
    toast({
      title: action === 'activate' ? 'Branch activated' : 'Branch hidden',
      description:
        action === 'activate'
          ? `${row.name} is now visible to customers.`
          : `${row.name} is hidden from customers.`,
    });
    await loadBranches();
    await reloadSalons();
  }

  async function openRemoveBranch(row: BranchRow) {
    if (row.id === hqSalonId) {
      toast({
        title: 'HQ cannot be removed',
        description: 'The headquarters branch has to stay. Hide other branches or keep HQ.',
        variant: 'destructive',
      });
      return;
    }
    setRemoveTarget(row);
    setRemoveBlockers(null);
    setRemoveError(null);
    setRemoveChecking(true);
    try {
      const blockers = await fetchBranchDeleteBlockers(row.id);
      setRemoveBlockers(blockers);
    } catch (error: any) {
      setRemoveError(error?.message || 'Could not check appointments for this branch.');
      setRemoveBlockers({ todayCount: 0, upcomingCount: 0, total: 0, sample: [] });
    } finally {
      setRemoveChecking(false);
    }
  }

  async function confirmRemoveBranch() {
    if (!removeTarget || removeTarget.id === hqSalonId) return;
    const target = removeTarget;
    setRemoveSaving(true);
    setRemoveError(null);
    try {
      await softDeleteBranch(target);
      setRemoveTarget(null);
      setRemoveBlockers(null);
      setDetailOpen(false);
      setSelectedBranch(null);
      toast({
        title: 'Branch removed',
        description: `${target.name} is hidden from the app. Historical records are still kept.`,
      });
      await loadBranches();
      await reloadSalons();
      if (salonId === target.id) {
        selectSalon(null);
      }
    } catch (error: any) {
      setRemoveError(error?.message || 'Could not remove this branch.');
    } finally {
      setRemoveSaving(false);
    }
  }

  if (!isHQ) return null;

  const fieldLabel = (
    text: string,
    required?: boolean,
    hasError?: boolean,
    count?: { length: number; max: number }
  ) => (
    <div className="flex items-center justify-between gap-2">
      <Label className={cn('text-xs font-medium', hasError && 'text-red-600')}>{text}</Label>
      <div className="flex items-center gap-2 shrink-0">
        {count ? <CharCount length={count.length} max={count.max} /> : null}
        <span className={cn('text-[10px] shrink-0', hasError ? 'text-red-500 font-medium' : 'text-slate-400')}>
          {required ? 'Required' : 'Optional'}
        </span>
      </div>
    </div>
  );

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Branches</h1>
            <p className="text-sm text-slate-600 mt-1">Manage salon branches</p>
          </div>
          <Button
            onClick={openCreate}
            className="w-full sm:w-auto bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)]"
          >
            <Plus className="h-4 w-4 mr-2" />
            <span className="hidden sm:inline">Add Branch</span>
            <span className="sm:hidden">Add</span>
          </Button>
        </div>

        <BranchesStatsRow
          total={branchStats.total}
          active={branchStats.active}
          hq={branchStats.hq}
          hidden={branchStats.hidden}
        />

        <div className="rounded-xl border border-[var(--admin-border)] bg-white p-3 sm:p-3.5 shadow-sm">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="relative md:col-span-1">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={branchSearch}
                onChange={(e) => setBranchSearch(e.target.value)}
                placeholder="Search branches"
                className="h-9 pl-8 border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]"
              />
            </div>
            <Select
              value={branchStatusFilter}
              onValueChange={(value: 'all' | 'active' | 'hidden' | 'hq') =>
                setBranchStatusFilter(value)
              }
            >
              <SelectTrigger className="h-9 border-[var(--admin-border)]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="hidden">Hidden</SelectItem>
                <SelectItem value="hq">HQ only</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={branchSort}
              onValueChange={(value: 'newest' | 'name-asc' | 'name-desc') => setBranchSort(value)}
            >
              <SelectTrigger className="h-9 border-[var(--admin-border)]">
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest First</SelectItem>
                <SelectItem value="name-asc">Name A–Z</SelectItem>
                <SelectItem value="name-desc">Name Z–A</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading && branches.length === 0 ? (
          <p className="text-sm text-slate-500">Loading branches…</p>
        ) : branches.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-8 sm:py-12 px-4">
              <p className="text-xs sm:text-sm text-slate-500">
                No branches yet. Add your first branch to get started.
              </p>
            </CardContent>
          </Card>
        ) : filteredBranches.length === 0 ? (
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="text-center py-8 sm:py-10 px-4">
              <p className="text-sm font-medium text-slate-700">No matching branches</p>
              <p className="text-xs text-slate-500 mt-1">Try a different search or filter.</p>
            </CardContent>
          </Card>
        ) : (
          <TooltipProvider delayDuration={200}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
              {filteredBranches.map((row) => {
                const isHq = Boolean(row.is_hq || (hqSalonId && row.id === hqSalonId));
                const isHidden = !isHq && !isBranchActive(row.is_active);
                return (
                  <BranchCard
                    key={row.id}
                    branch={row}
                    isHq={isHq}
                    isHidden={isHidden}
                    managerName={managersBySalon[row.id]?.name}
                    hoursSummary={cardHoursSummary((row as any).business_hours)}
                    stats={
                      branchCardStats[row.id] || {
                        appointments: 0,
                        appointmentsTrendPct: null,
                        staff: 0,
                        revenue: 0,
                        loading: true,
                      }
                    }
                    onOpen={() => {
                      setSelectedBranch(row);
                      setDetailOpen(true);
                    }}
                    onEdit={() => openEdit(row)}
                    onManage={() => {
                      selectSalon(row.id, { name: row.name, city: row.city });
                      router.push('/dashboard');
                    }}
                    onRemove={
                      isHq
                        ? undefined
                        : () => {
                            openRemoveBranch(row);
                          }
                    }
                    onToggleActive={
                      isHq
                        ? undefined
                        : () => {
                            requestToggleActive(row);
                          }
                    }
                  />
                );
              })}
            </div>
          </TooltipProvider>
        )}
      </div>

      <BranchDetailsSheet
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) setSelectedBranch(null);
        }}
        branch={
          selectedBranch
            ? branches.find((b) => b.id === selectedBranch.id) || selectedBranch
            : null
        }
        isHq={Boolean(selectedBranch && (selectedBranch.is_hq || (hqSalonId && selectedBranch.id === hqSalonId)))}
        manager={selectedBranch ? managersBySalon[selectedBranch.id] || null : null}
        onEdit={(row) => {
          setDetailOpen(false);
          openEdit(row as BranchRow);
        }}
        onManage={(row) => {
          selectSalon(row.id, { name: row.name, city: row.city });
          router.push('/dashboard');
        }}
        onToggleActive={(row) => requestToggleActive(row as BranchRow)}
        onEditManager={(row) => {
          openManagerPanel(row as BranchRow, 'edit');
        }}
        onReplaceManager={(row) => {
          openManagerPanel(row as BranchRow, 'replace');
        }}
        onAddManager={(row) => {
          openManagerPanel(row as BranchRow, 'add');
        }}
        onRemove={(row) => {
          openRemoveBranch(row as BranchRow);
        }}
      />

      <RemoveBranchDialog
        open={Boolean(removeTarget)}
        branchName={removeTarget?.name || 'this branch'}
        checking={removeChecking}
        removing={removeSaving}
        blockers={removeBlockers}
        error={removeError}
        onOpenChange={(open) => {
          if (!open && !removeSaving) {
            setRemoveTarget(null);
            setRemoveBlockers(null);
            setRemoveError(null);
          }
        }}
        onConfirm={() => void confirmRemoveBranch()}
        onOpenAppointments={() => {
          if (!removeTarget) return;
          selectSalon(removeTarget.id, { name: removeTarget.name, city: removeTarget.city });
          setRemoveTarget(null);
          router.push('/dashboard/appointments');
        }}
      />

      <AlertDialog
        open={Boolean(activeConfirmTarget)}
        onOpenChange={(open) => {
          if (!open && !activeConfirmSaving) setActiveConfirmTarget(null);
        }}
      >
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">
              {activeConfirmTarget?.action === 'activate'
                ? 'Activate Branch?'
                : 'Hide Branch?'}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-slate-600">
              {activeConfirmTarget?.action === 'activate' ? (
                <>
                  Are you sure you want to{' '}
                  <span className="font-medium text-green-700">activate</span>{' '}
                  <span className="font-medium text-slate-800">
                    {activeConfirmTarget.row.name}
                  </span>
                  ? It will become visible to customers again.
                </>
              ) : (
                <>
                  Are you sure you want to{' '}
                  <span className="font-medium text-orange-700">hide</span>{' '}
                  <span className="font-medium text-slate-800">
                    {activeConfirmTarget?.row.name}
                  </span>
                  ? Customers will no longer see this branch.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel
              className="h-8 px-4 text-xs"
              disabled={activeConfirmSaving}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className={`h-8 px-4 text-xs ${
                activeConfirmTarget?.action === 'activate'
                  ? 'bg-green-600 hover:bg-green-700'
                  : 'bg-orange-600 hover:bg-orange-700'
              }`}
              disabled={activeConfirmSaving}
              onClick={(event) => {
                event.preventDefault();
                void confirmToggleActive();
              }}
            >
              {activeConfirmSaving
                ? 'Saving…'
                : activeConfirmTarget?.action === 'activate'
                  ? 'Yes, Activate'
                  : 'Yes, Hide'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) closeBranchDialog();
          else setDialogOpen(true);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0 border-[var(--admin-border)] shadow-xl">
          <div className="shrink-0 px-4 sm:px-5 pt-3 sm:pt-4 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
            <DialogHeader className="space-y-1">
              <DialogTitle className="text-base sm:text-lg font-semibold tracking-tight break-words pr-8 text-slate-900">
                {editing ? 'Edit branch' : 'Add new branch'}
              </DialogTitle>
              <DialogDescription className="text-[11px] text-slate-600">
                {editing
                  ? 'Update location details. Manager access is below.'
                  : 'Finish required fields on a step before continuing. You can go back to review. If you close by accident, your progress stays until you reload the page.'}
              </DialogDescription>
            </DialogHeader>

            {!editing && (
              <div className="mt-3.5 flex justify-center">
                <div className="inline-flex items-center gap-2 max-w-full rounded-full border border-[var(--admin-border)] bg-white/90 px-2 py-1.5 shadow-sm">
                  {createStepItems.map((step, index) => {
                    const active = createStep === step.id;
                    const visited = step.id < createStep;
                    const locked = step.id > 1 && laterStepsLocked;
                    const detailsInvalid = step.id === 1 && Object.keys(visibleStepErrors).length > 0;
                    const completed =
                      (step.id === 1 && branchStepComplete) ||
                      (step.id === 2 && visited && branchStepComplete) ||
                      (step.id === 3 && managerStepComplete && branchStepComplete);
                    return (
                      <div key={step.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => goToCreateStep(step.id)}
                          title={
                            locked
                              ? 'Complete required Details fields first'
                              : detailsInvalid
                                ? 'Required Details fields are missing'
                                : `View ${step.label} fields`
                          }
                          aria-current={active ? 'step' : undefined}
                          aria-disabled={locked}
                          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-semibold transition-colors ${
                            locked
                              ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                              : active
                                ? detailsInvalid
                                  ? 'bg-red-600 text-white shadow-sm'
                                  : 'bg-[var(--admin-blue)] text-white shadow-sm'
                                : visited || completed
                                  ? 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] hover:bg-[var(--admin-canvas)]'
                                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${
                              active
                                ? 'bg-white/20'
                                : detailsInvalid
                                  ? 'bg-red-100 text-red-700'
                                  : completed
                                    ? 'bg-[var(--admin-blue)] text-white'
                                    : 'bg-white text-slate-600 border border-[var(--admin-border)]'
                            }`}
                          >
                            {completed && !active ? <Check className="h-2.5 w-2.5" /> : index + 1}
                          </span>
                          {step.label}
                        </button>
                        {index < createStepItems.length - 1 && (
                          <div
                            className={`h-0.5 w-6 sm:w-10 rounded-full ${
                              visited || active ? 'bg-[var(--admin-blue)]/40' : 'bg-slate-200'
                            }`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (editing) {
                void handleSave(event);
                return;
              }
              if (createStep !== 3) {
                goCreateNext();
                return;
              }
              void handleSave(event);
            }}
            autoComplete="off"
            className="flex min-h-0 flex-1 flex-col min-w-0 overflow-hidden"
          >
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-3 space-y-3.5 bg-[var(--admin-canvas)]/40">
              {Object.keys(visibleStepErrors).length > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 shadow-sm"
                >
                  <AlertCircle className="h-3.5 w-3.5 text-red-600 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-red-800">
                      {errorCountLabel(visibleStepErrors)}
                    </p>
                    <p className="text-[10px] text-red-700 mt-0.5">
                      {createStep === 3
                        ? 'Add the missing manager details, then press Create branch again.'
                        : 'Fill the highlighted fields before going to the next step.'}
                    </p>
                  </div>
                </div>
              )}
              {/* ── 1. Branch details ── */}
              {(editing || createStep === 1) && (
              <section className="space-y-2">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 h-5 w-1 rounded-full bg-[var(--admin-blue)]" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {editing ? '1. Branch details' : 'Branch details'}
                    </h3>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Public location info. Branch contact email is not the manager login.
                    </p>
                  </div>
                </div>
                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${BRANCH_FORM_CARD}`}>
                  <div id="branch-field-name" className="space-y-1 sm:col-span-2">
                    {fieldLabel('Branch name', true, Boolean(errors.branchName))}
                  <Input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      name="branch-name"
                    value={branch.name}
                    onChange={(event) =>
                      setBranch((prev) => ({
                        ...prev,
                        name: clampText(event.target.value, FORM_LIMITS.name.max),
                      }))
                    }
                    placeholder="Downtown branch"
                      maxLength={FORM_LIMITS.name.max}
                      aria-invalid={Boolean(errors.branchName)}
                      className={`${BRANCH_FORM_INPUT} ${errors.branchName ? ERROR_FIELD_CLASS : ''}`}
                  />
                  {errors.branchName && <p className="text-[11px] leading-tight text-red-600">{errors.branchName}</p>}
                </div>
                  <div id="branch-field-city" className="space-y-1">
                    {fieldLabel('City', true, Boolean(errors.city))}
                  <Input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      name="branch-city"
                    value={branch.city}
                    onChange={(event) =>
                      setBranch((prev) => ({
                        ...prev,
                        city: clampText(event.target.value, FORM_LIMITS.city.max),
                      }))
                    }
                    placeholder="Lahore"
                      maxLength={FORM_LIMITS.city.max}
                      aria-invalid={Boolean(errors.city)}
                      className={`${BRANCH_FORM_INPUT} ${errors.city ? ERROR_FIELD_CLASS : ''}`}
                  />
                  {errors.city && <p className="text-[11px] leading-tight text-red-600">{errors.city}</p>}
                </div>
                  <div id="branch-field-phone" className="space-y-1">
                    {fieldLabel('Branch phone', true, Boolean(errors.phone))}
                    <div
                      className={`${phoneFieldShell} ${
                        errors.phone ? 'border-red-500' : 'border-[var(--admin-border)]'
                      }`}
                    >
                      <PhoneInput
                        international
                        withCountryCallingCode
                        countryCallingCodeEditable={false}
                        limitMaxLength
                        smartCaret
                        country={branch.phoneCountry || defaultPhoneCountry}
                        defaultCountry={branch.phoneCountry || defaultPhoneCountry}
                        value={branch.phone || undefined}
                        onCountryChange={(nextCountry) => {
                          if (!nextCountry) return;
                          setBranch((prev) => ({
                            ...prev,
                            phoneCountry: nextCountry,
                            phone: rebuildPhoneForCountry(
                              prev.phone,
                              nextCountry,
                              prev.phoneCountry
                            ),
                          }));
                        }}
                        onChange={(value) =>
                          setBranch((prev) => {
                            const next = applyPhoneFieldChange(
                              value,
                              prev.phoneCountry || defaultPhoneCountry
                            );
                            return {
                              ...prev,
                              phone: next.phone,
                              phoneCountry: next.country,
                            };
                          })
                        }
                        inputComponent={LimitedPhoneInputField}
                        countrySelectProps={{ className: 'text-xs font-medium text-slate-700' }}
                        numberInputProps={{
                          className: 'text-sm h-9',
                          name: 'branch-phone',
                          autoComplete: 'off',
                          'data-phone-country': branch.phoneCountry || defaultPhoneCountry,
                        }}
                        className="w-full h-9"
                  />
                </div>
                    {errors.phone && <p className="text-[11px] leading-tight text-red-600">{errors.phone}</p>}
                    <CurrencyPhoneMismatchNotice
                      phone={branch.phone}
                      phoneCountry={branch.phoneCountry}
                    />
                  </div>
                  <div id="branch-field-address" className="space-y-1 sm:col-span-2">
                    {fieldLabel('Address', true, Boolean(errors.address))}
                  <Input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      name="branch-address"
                    value={branch.address}
                    onChange={(event) =>
                      setBranch((prev) => ({
                        ...prev,
                        address: clampText(event.target.value, FORM_LIMITS.address.max),
                      }))
                    }
                    placeholder="Street, area, landmark"
                      maxLength={FORM_LIMITS.address.max}
                      aria-invalid={Boolean(errors.address)}
                      className={`${BRANCH_FORM_INPUT} ${errors.address ? ERROR_FIELD_CLASS : ''}`}
                  />
                  {errors.address && <p className="text-[11px] leading-tight text-red-600">{errors.address}</p>}
                </div>
                  <div id="branch-field-email" className="space-y-1 sm:col-span-2">
                    {fieldLabel('Branch contact email', true, Boolean(errors.email))}
                  <Input
                      type="text"
                      inputMode="email"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      name="branch-contact-email"
                    value={branch.email}
                    onChange={(event) =>
                      setBranch((prev) => ({
                        ...prev,
                        email: clampText(event.target.value, FORM_LIMITS.email.max),
                      }))
                    }
                    placeholder="downtown@timelesstrends.com"
                      maxLength={FORM_LIMITS.email.max}
                      aria-invalid={Boolean(errors.email)}
                      className={`${BRANCH_FORM_INPUT} ${errors.email ? ERROR_FIELD_CLASS : ''}`}
                  />
                    {errors.email && <p className="text-[11px] leading-tight text-red-600">{errors.email}</p>}
                </div>
                  <div id="branch-field-about" className="space-y-1 sm:col-span-2">
                    {fieldLabel('About this branch', true, Boolean(errors.about), {
                      length: branch.about.length,
                      max: FORM_LIMITS.branchAbout.max,
                    })}
                  <Textarea
                      autoComplete="off"
                      spellCheck={false}
                      name="branch-about"
                    value={branch.about}
                    onChange={(event) =>
                      setBranch((prev) => ({
                        ...prev,
                        about: clampText(event.target.value, FORM_LIMITS.branchAbout.max),
                      }))
                    }
                    placeholder="Short description for customers"
                    rows={2}
                      maxLength={FORM_LIMITS.branchAbout.max}
                      aria-invalid={Boolean(errors.about)}
                      className={`${BRANCH_FORM_TEXTAREA} ${errors.about ? ERROR_FIELD_CLASS : ''}`}
                  />
                    {errors.about && <p className="text-[11px] leading-tight text-red-600">{errors.about}</p>}
                </div>
              </div>
              </section>
              )}

              {/* ── 2. Operating setup (create only) ── */}
              {!editing && createStep === 2 && (
                <section className="space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 h-5 w-1 rounded-full bg-[var(--admin-blue)]" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Operating setup</h3>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Clone hours and policies, or start blank and configure later in Settings.
                      </p>
                    </div>
                  </div>
                  <div className={`${BRANCH_FORM_CARD} space-y-3`}>
                  <div className="space-y-1">
                      <Label className="text-xs font-medium">Setup source</Label>
                    <Select
                        value={branch.copyFromId || '__fresh__'}
                        onValueChange={(value) =>
                          setBranch((prev) => ({
                            ...prev,
                            copyFromId: value,
                          }))
                        }
                    >
                      <SelectTrigger className={`${BRANCH_FORM_INPUT}`}>
                          <SelectValue placeholder="Choose how to set up this branch" />
                      </SelectTrigger>
                      <SelectContent
                        side="bottom"
                        align="start"
                        sideOffset={4}
                        avoidCollisions={false}
                        position="popper"
                        className="max-h-60 w-[var(--radix-select-trigger-width)] overflow-x-hidden"
                      >
                          <SelectItem value="__fresh__">
                            Start fresh — default hours now, tweak policies later in Settings
                          </SelectItem>
                        {branches.map((row) => (
                          <SelectItem key={row.id} value={row.id}>
                              Clone from {row.name}
                              {row.city ? ` · ${row.city}` : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                    {branch.copyFromId && branch.copyFromId !== '__fresh__' ? (
                      <div className="rounded-lg bg-[var(--admin-blue-soft)] border border-[var(--admin-border)] px-3 py-2.5 space-y-2">
                        <p className="text-[11px] font-medium text-slate-700">
                          Will be copied from{' '}
                          {branches.find((b) => b.id === branch.copyFromId)?.name || 'selected branch'}:
                        </p>
                        {setupPreview?.loading ? (
                          <p className="text-[11px] text-slate-500">Loading policy details…</p>
                        ) : (
                          <ul className="text-[11px] text-slate-600 space-y-1.5">
                            <li>
                              <span className="font-medium text-slate-800">Business hours:</span>{' '}
                              {setupPreview?.hours || 'Not set'}
                            </li>
                            <li>
                              <span className="font-medium text-slate-800">Cancellation:</span>{' '}
                              {setupPreview?.cancellation || 'Not configured'}
                            </li>
                            <li>
                              <span className="font-medium text-slate-800">Reschedule:</span>{' '}
                              {setupPreview?.reschedule || 'Not configured'}
                            </li>
                            <li>
                              <span className="font-medium text-slate-800">Tax:</span>{' '}
                              {setupPreview?.tax || 'Not configured'}
                            </li>
                          </ul>
                        )}
                        <p className="text-[10px] text-slate-400">
                          You can change any of these later for this branch in Settings.
                        </p>
                    </div>
                    ) : (
                      <div className="rounded-lg bg-[var(--admin-blue-soft)]/70 border border-[var(--admin-border)] px-3 py-2.5 text-[11px] text-slate-600 space-y-1.5">
                        <p>
                          This branch will start with{' '}
                          <span className="font-medium text-slate-800">
                            default business hours
                          </span>{' '}
                          (Mon–Fri 9:00 AM–5:00 PM, Sat 10:00 AM–4:00 PM, Sunday closed) so booking
                          works as soon as professionals and services are assigned.
                        </p>
                        <p>
                          Policies are not cloned. Open{' '}
                          <span className="font-medium text-slate-800">Settings</span> while this
                          branch is selected to adjust hours, cancellation, reschedule, and tax.
                        </p>
                      </div>
                    )}
                </div>
                </section>
              )}

              {/* ── Manager section (edit) — inline, no second modal ── */}
              {editing && !isHqBranch && (
                <section className="space-y-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 h-5 w-1 rounded-full bg-[var(--admin-blue)]" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">2. Branch manager</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Dashboard access for this location. Login email is separate from the branch contact email above.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--admin-border)] bg-white overflow-hidden shadow-sm">
                    {managerPanelMode === 'view' && existingManager && (
                      <div className="px-3 py-3 space-y-3 bg-[var(--admin-blue-soft)]/50">
                        <div className="flex items-start gap-3">
                          <div className="h-9 w-9 rounded-full bg-white border border-[var(--admin-border)] flex items-center justify-center shrink-0">
                            <User className="h-4 w-4 text-[var(--admin-blue)]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {existingManager.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              Login: {existingManager.email || 'No login email'}
                            </p>
                            {existingManager.phone ? (
                              <p className="text-xs text-slate-500 mt-0.5">{existingManager.phone}</p>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs h-8"
                            onClick={() => beginInlineManagerMode('edit')}
                          >
                            <Pencil className="h-3.5 w-3.5 mr-1" />
                            Edit access
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs h-8"
                            onClick={() => beginInlineManagerMode('replace')}
                          >
                            <RefreshCw className="h-3.5 w-3.5 mr-1" />
                            Replace manager
                          </Button>
                        </div>
                    </div>
                  )}

                    {managerPanelMode === 'view' && !existingManager && (
                      <div className="px-3 py-4 text-center space-y-2 bg-amber-50/60">
                        <p className="text-xs font-medium text-amber-950">
                          Branch Admin required
                        </p>
                        <p className="text-[11px] text-amber-900/90">
                          This branch cannot be saved without a Branch Admin. Add one now — a branch
                          is never left without manager access.
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          className={`text-xs h-8 ${BRANCH_PRIMARY_BTN}`}
                          onClick={() => beginInlineManagerMode('add')}
                        >
                          <UserPlus className="h-3.5 w-3.5 mr-1" />
                          Add Branch Admin
                        </Button>
                      </div>
                    )}

                    {managerPanelMode !== 'view' && (
                      <div className="p-3 sm:p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-slate-800">
                              {managerPanelMode === 'edit'
                                ? 'Edit manager access'
                                : managerPanelMode === 'replace'
                                  ? 'Replace manager'
                                  : 'Add Branch Admin'}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {managerPanelMode === 'edit'
                                ? 'Update name, login email, password, or phone. Leave password blank to keep the current one.'
                                : managerPanelMode === 'replace'
                                  ? `Create a new login for this branch${existingManager ? ` (replacing ${existingManager.name})` : ''}. The previous login is deactivated so the branch always has exactly one active admin.`
                                  : 'Required — every branch must have a Branch Admin login.'}
                            </p>
                          </div>
                          {!(managerPanelMode === 'add' && !existingManager) ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-xs h-7 shrink-0"
                              onClick={cancelInlineManagerMode}
                              disabled={managerSaving}
                            >
                              Cancel
                            </Button>
                          ) : null}
                        </div>

                        {managerPanelMode === 'replace' && existingManager && (
                          <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                            A new account will be created and the previous login (
                            <span className="font-medium">
                              {existingManager.email || existingManager.name}
                            </span>
                            ) will be deactivated. The branch will never be left without a Branch
                            Admin.
                          </div>
                        )}
                        {managerPanelMode === 'add' && !existingManager ? (
                          <div className="rounded-lg bg-[var(--admin-blue-soft)] border border-[var(--admin-border)] px-3 py-2 text-[11px] text-[var(--admin-blue-strong)]">
                            Add Branch Admin credentials here. You cannot save this branch until a
                            manager is assigned.
                          </div>
                        ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1 sm:col-span-2">
                            {fieldLabel('Manager full name', true)}
                      <Input
                        value={manager.name}
                              onChange={(event) =>
                                setManager((prev) => ({
                                  ...prev,
                                  name: clampText(event.target.value, FORM_LIMITS.name.max),
                                }))
                              }
                        placeholder="Sara Ahmed"
                              maxLength={FORM_LIMITS.name.max}
                              className={`${BRANCH_FORM_INPUT} ${errors.managerName ? ERROR_FIELD_CLASS : ''}`}
                      />
                            {errors.managerName && (
                              <p className="text-[11px] leading-tight text-red-600">{errors.managerName}</p>
                            )}
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                            {fieldLabel('Manager login email', true)}
                      <Input
                              type="text"
                              inputMode="email"
                              autoComplete="email"
                              autoCapitalize="none"
                              spellCheck={false}
                        value={manager.email}
                              onChange={(event) =>
                                setManager((prev) => ({
                                  ...prev,
                                  email: clampText(event.target.value, FORM_LIMITS.email.max),
                                }))
                              }
                              placeholder="manager.downtown@timelesstrends.com"
                              maxLength={FORM_LIMITS.email.max}
                              className={`${BRANCH_FORM_INPUT} ${errors.managerEmail ? ERROR_FIELD_CLASS : ''}`}
                            />
                            <p className="text-[10px] text-slate-400">
                              Dashboard sign-in only — not the branch contact email.
                            </p>
                            {errors.managerEmail && (
                              <p className="text-[11px] leading-tight text-red-600">{errors.managerEmail}</p>
                            )}
                    </div>
                    <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <Label className="text-xs font-medium">
                                {managerPanelMode === 'edit' ? 'New password' : 'Password'}
                              </Label>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {managerPanelMode === 'edit' ? 'Leave blank to keep' : 'Required'}
                              </span>
                            </div>
                            <div className="relative">
                      <Input
                                type={showInlinePassword ? 'text' : 'password'}
                                value={manager.password}
                                onChange={(event) =>
                                  setManager((prev) => ({
                                    ...prev,
                                    password: clampText(event.target.value, FORM_LIMITS.password.max),
                                  }))
                                }
                                placeholder={
                                  managerPanelMode === 'edit'
                                    ? 'Leave blank to keep current'
                                    : `Min. ${FORM_LIMITS.password.min} characters`
                                }
                                maxLength={FORM_LIMITS.password.max}
                                className={`${BRANCH_FORM_INPUT} pr-10 ${
                                  errors.password ? ERROR_FIELD_CLASS : passwordMatchClass
                                }`}
                              />
                              <button
                                type="button"
                                className="absolute right-0 top-0 h-9 px-3 text-slate-500 hover:text-slate-800"
                                onClick={() => setShowInlinePassword((prev) => !prev)}
                                aria-label={showInlinePassword ? 'Hide password' : 'Show password'}
                              >
                                {showInlinePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </div>
                            {errors.password && (
                              <p className="text-[11px] leading-tight text-red-600">{errors.password}</p>
                            )}
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <Label className="text-xs font-medium">Confirm password</Label>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {managerPanelMode === 'edit' ? 'If changing' : 'Required'}
                              </span>
                            </div>
                            <div className="relative">
                              <Input
                                type={showInlineConfirmPassword ? 'text' : 'password'}
                                value={manager.confirmPassword}
                                onChange={(event) =>
                                  setManager((prev) => ({
                                    ...prev,
                                    confirmPassword: clampText(
                                      event.target.value,
                                      FORM_LIMITS.password.max
                                    ),
                                  }))
                                }
                                placeholder="Re-enter password"
                                maxLength={FORM_LIMITS.password.max}
                                className={`${BRANCH_FORM_INPUT} pr-10 ${
                                  passwordMatch === 'mismatch' || errors.confirmPassword
                                    ? ERROR_FIELD_CLASS
                                    : passwordMatchClass
                                }`}
                              />
                              <button
                                type="button"
                                className="absolute right-0 top-0 h-9 px-3 text-slate-500 hover:text-slate-800"
                                onClick={() => setShowInlineConfirmPassword((prev) => !prev)}
                                aria-label={
                                  showInlineConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                                }
                              >
                                {showInlineConfirmPassword ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                            {passwordMatch === 'mismatch' && (
                              <p className="text-[11px] leading-tight text-red-600">Passwords do not match</p>
                            )}
                            {passwordMatch === 'match' && (
                              <p className="text-[11px] leading-tight text-emerald-600 flex items-center gap-1">
                                <Check className="h-3 w-3" />
                                Passwords match
                              </p>
                            )}
                            {passwordMatch === 'idle' && errors.confirmPassword && (
                              <p className="text-[11px] leading-tight text-red-600">
                                {errors.confirmPassword}
                              </p>
                            )}
                          </div>
                          <div id="branch-field-manager-phone" className="space-y-1 sm:col-span-2">
                            {fieldLabel('Manager phone', true, Boolean(errors.managerPhone))}
                            <div
                              className={`${phoneFieldShell} ${
                                errors.managerPhone ? 'border-red-500' : 'border-[var(--admin-border)]'
                              }`}
                            >
                              <PhoneInput
                                international
                                withCountryCallingCode
                                countryCallingCodeEditable={false}
                                limitMaxLength
                                smartCaret
                                country={manager.countryCode || defaultPhoneCountry}
                                defaultCountry={manager.countryCode || defaultPhoneCountry}
                                value={manager.phone || undefined}
                                onCountryChange={(nextCountry) => {
                                  if (!nextCountry) return;
                                  setManager((prev) => ({
                                    ...prev,
                                    countryCode: nextCountry,
                                    phone: rebuildPhoneForCountry(
                                      prev.phone,
                                      nextCountry,
                                      prev.countryCode
                                    ),
                                  }));
                                  setErrors((prev) => {
                                    if (!prev.managerPhone) return prev;
                                    const { managerPhone: _drop, ...rest } = prev;
                                    return rest;
                                  });
                                }}
                                onChange={(value) => {
                                  setManager((prev) => {
                                    const next = applyPhoneFieldChange(
                                      value,
                                      prev.countryCode || defaultPhoneCountry
                                    );
                                    return {
                                      ...prev,
                                      phone: next.phone,
                                      countryCode: next.country,
                                    };
                                  });
                                  setErrors((prev) => {
                                    if (!prev.managerPhone) return prev;
                                    const { managerPhone: _drop, ...rest } = prev;
                                    return rest;
                                  });
                                }}
                                inputComponent={LimitedPhoneInputField}
                                countrySelectProps={{
                                  className: 'text-xs font-medium text-slate-700',
                                }}
                                numberInputProps={{
                                  className: 'text-sm h-9',
                                  name: 'inline-manager-phone',
                                  autoComplete: 'off',
                                  'data-phone-country': manager.countryCode || defaultPhoneCountry,
                                }}
                                className="w-full h-9"
                              />
                            </div>
                            {errors.managerPhone && (
                              <p className="text-[11px] leading-tight text-red-600">
                                {errors.managerPhone}
                              </p>
                            )}
                            <CurrencyPhoneMismatchNotice
                              phone={manager.phone}
                              phoneCountry={manager.countryCode}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                          {!(managerPanelMode === 'add' && !existingManager) ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="text-xs h-8"
                              onClick={cancelInlineManagerMode}
                              disabled={managerSaving}
                            >
                              Cancel
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            className={`text-xs h-8 ${BRANCH_PRIMARY_BTN}`}
                            onClick={() => void saveInlineManager()}
                            disabled={managerSaving}
                          >
                            {managerSaving
                              ? 'Saving…'
                              : managerPanelMode === 'edit'
                                ? 'Save manager'
                                : managerPanelMode === 'replace'
                                  ? 'Create & replace'
                                  : 'Add Branch Admin'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {showManagerLogin && createStep === 3 && (
                <section className="space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 h-5 w-1 rounded-full bg-[var(--admin-blue)]" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Manager access</h3>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Branch Admin is required — the branch is only created after this login is saved successfully. We’ll flag a field if it’s missing or invalid.
                      </p>
                    </div>
                  </div>
                  <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${BRANCH_FORM_CARD}`}>
                    <div id="branch-field-manager-name" className="space-y-1 sm:col-span-2">
                      {fieldLabel('Manager full name', true, Boolean(managerCreateAttempted && errors.managerName))}
                      <Input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        name="manager-full-name"
                        value={manager.name}
                        onChange={(event) =>
                          setManager((prev) => ({
                            ...prev,
                            name: clampText(event.target.value, FORM_LIMITS.name.max),
                          }))
                        }
                        placeholder="Full name"
                        maxLength={FORM_LIMITS.name.max}
                        aria-invalid={Boolean(managerCreateAttempted && errors.managerName)}
                        className={`${BRANCH_FORM_INPUT} ${managerCreateAttempted && errors.managerName ? ERROR_FIELD_CLASS : ''}`}
                      />
                      {managerCreateAttempted && errors.managerName && <p className="text-[11px] leading-tight text-red-600">{errors.managerName}</p>}
                    </div>
                    <div id="branch-field-manager-email" className="space-y-1 sm:col-span-2">
                      {fieldLabel('Manager login email', true, Boolean(managerCreateAttempted && errors.managerEmail))}
                      <Input
                        type="text"
                        inputMode="email"
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        name="manager-login-email"
                        value={manager.email}
                        onChange={(event) =>
                          setManager((prev) => ({
                            ...prev,
                            email: clampText(event.target.value, FORM_LIMITS.email.max),
                          }))
                        }
                        placeholder="manager@yourbranch.com"
                        maxLength={FORM_LIMITS.email.max}
                        aria-invalid={Boolean(managerCreateAttempted && errors.managerEmail)}
                        className={`${BRANCH_FORM_INPUT} ${managerCreateAttempted && errors.managerEmail ? ERROR_FIELD_CLASS : ''}`}
                      />
                      {managerCreateAttempted && errors.managerEmail && <p className="text-[11px] leading-tight text-red-600">{errors.managerEmail}</p>}
                    </div>
                    <div id="branch-field-manager-password" className="space-y-1">
                      {fieldLabel('Password', true, Boolean(managerCreateAttempted && errors.password))}
                      <div className="relative">
                        <Input
                          type={showManagerPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          name="manager-password"
                        value={manager.password}
                        onChange={(event) =>
                          setManager((prev) => ({
                            ...prev,
                            password: clampText(event.target.value, FORM_LIMITS.password.max),
                          }))
                        }
                        placeholder={`Min. ${FORM_LIMITS.password.min} characters`}
                          maxLength={FORM_LIMITS.password.max}
                          aria-invalid={Boolean(managerCreateAttempted && errors.password)}
                          className={`${BRANCH_FORM_INPUT} pr-10 ${
                            managerCreateAttempted && errors.password ? ERROR_FIELD_CLASS : passwordMatchClass
                          }`}
                        />
                        <button
                          type="button"
                          className="absolute right-0 top-0 h-9 px-3 text-slate-500 hover:text-slate-800"
                          onClick={() => setShowManagerPassword((prev) => !prev)}
                          aria-label={showManagerPassword ? 'Hide password' : 'Show password'}
                        >
                          {showManagerPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                      {managerCreateAttempted && errors.password && <p className="text-[11px] leading-tight text-red-600">{errors.password}</p>}
                    </div>
                    <div id="branch-field-manager-confirm" className="space-y-1">
                      {fieldLabel(
                        'Confirm password',
                        true,
                        Boolean(passwordMatch === 'mismatch' || (managerCreateAttempted && errors.confirmPassword))
                      )}
                      <div className="relative">
                      <Input
                          type={showManagerConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          name="manager-confirm-password"
                        value={manager.confirmPassword}
                        onChange={(event) =>
                          setManager((prev) => ({
                            ...prev,
                            confirmPassword: clampText(event.target.value, FORM_LIMITS.password.max),
                          }))
                        }
                        placeholder="Re-enter password"
                          maxLength={FORM_LIMITS.password.max}
                          aria-invalid={Boolean(
                            passwordMatch === 'mismatch' || (managerCreateAttempted && errors.confirmPassword)
                          )}
                          className={`${BRANCH_FORM_INPUT} pr-10 ${
                            passwordMatch === 'mismatch' || (managerCreateAttempted && errors.confirmPassword)
                              ? ERROR_FIELD_CLASS
                              : passwordMatchClass
                          }`}
                        />
                        <button
                          type="button"
                          className="absolute right-0 top-0 h-9 px-3 text-slate-500 hover:text-slate-800"
                          onClick={() => setShowManagerConfirmPassword((prev) => !prev)}
                          aria-label={
                            showManagerConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                        >
                          {showManagerConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {passwordMatch === 'mismatch' && (
                        <p className="text-[11px] leading-tight text-red-600">Passwords do not match</p>
                      )}
                      {passwordMatch === 'match' && (
                        <p className="text-[11px] leading-tight text-emerald-600 flex items-center gap-1">
                          <Check className="h-3 w-3" />
                          Passwords match
                        </p>
                      )}
                      {passwordMatch === 'idle' && managerCreateAttempted && errors.confirmPassword && (
                        <p className="text-[11px] leading-tight text-red-600">{errors.confirmPassword}</p>
                      )}
                    </div>
                    <div id="branch-field-manager-phone" className="space-y-1 sm:col-span-2">
                      {fieldLabel(
                        'Manager phone',
                        true,
                        Boolean(managerCreateAttempted && errors.managerPhone)
                      )}
                      <div
                        className={`${phoneFieldShell} ${
                          managerCreateAttempted && errors.managerPhone
                            ? 'border-red-500'
                            : 'border-[var(--admin-border)]'
                        }`}
                      >
                        <PhoneInput
                          international
                          withCountryCallingCode
                          countryCallingCodeEditable={false}
                          limitMaxLength
                          smartCaret
                          country={manager.countryCode || defaultPhoneCountry}
                          defaultCountry={manager.countryCode || defaultPhoneCountry}
                          value={manager.phone || undefined}
                          onCountryChange={(nextCountry) => {
                            if (!nextCountry) return;
                            setManager((prev) => ({
                              ...prev,
                              countryCode: nextCountry,
                              phone: rebuildPhoneForCountry(
                                prev.phone,
                                nextCountry,
                                prev.countryCode
                              ),
                            }));
                          }}
                          onChange={(value) =>
                            setManager((prev) => {
                              const next = applyPhoneFieldChange(
                                value,
                                prev.countryCode || defaultPhoneCountry
                              );
                              return {
                                ...prev,
                                phone: next.phone,
                                countryCode: next.country,
                              };
                            })
                          }
                          inputComponent={LimitedPhoneInputField}
                          countrySelectProps={{ className: 'text-xs font-medium text-slate-700' }}
                          numberInputProps={{
                            className: 'text-sm h-9',
                            name: 'manager-phone',
                            autoComplete: 'off',
                            'data-phone-country': manager.countryCode || defaultPhoneCountry,
                          }}
                          className="w-full h-9"
                        />
                      </div>
                      {managerCreateAttempted && errors.managerPhone && (
                        <p className="text-[11px] leading-tight text-red-600">{errors.managerPhone}</p>
                      )}
                      <CurrencyPhoneMismatchNotice
                        phone={manager.phone}
                        phoneCountry={manager.countryCode}
                      />
                    </div>
                  </div>
                </section>
              )}
            </div>

            <div className="shrink-0 border-t border-[var(--admin-border)] bg-white px-4 sm:px-5 py-3">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeBranchDialog}
                  disabled={saving || managerSaving}
                  className="w-full sm:w-auto text-xs h-8 border-[var(--admin-border)]"
                >
                  {editing ? 'Cancel' : 'Close'}
                </Button>

                {editing ? (
                  <Button
                    type="submit"
                    disabled={saving || !canSaveEditBranch}
                    title={
                      !editHasRequiredManager
                        ? 'Add a Branch Admin before saving'
                        : canSaveEditBranch
                          ? 'Save this branch'
                          : 'Complete required branch details to save'
                    }
                    className={`w-full sm:w-auto text-xs h-8 ${BRANCH_PRIMARY_BTN}`}
                  >
                    {saving ? 'Saving…' : 'Save branch'}
                  </Button>
                ) : (
                  <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:w-auto">
                    {createStep !== 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full sm:w-auto text-xs h-8 border-[var(--admin-border)]"
                        onClick={goCreateBack}
                        disabled={saving}
                      >
                        Back
                      </Button>
                    )}
                    {createStep !== 3 ? (
                      <Button
                        type="button"
                        className={`w-full sm:w-auto text-xs h-8 ${BRANCH_PRIMARY_BTN}`}
                        onClick={goCreateNext}
                        disabled={saving}
                        title={
                          createStep === 1 && !branchStepComplete
                            ? 'Fill all required Details fields to continue'
                            : 'Continue to the next step'
                        }
                      >
                        Next
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          void handleSave();
                        }}
                        title="Create this branch with Branch Admin"
                        className={`w-full sm:w-auto text-xs h-8 ${BRANCH_PRIMARY_BTN}`}
                      >
                        {saving ? 'Creating…' : 'Create branch'}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <style jsx global>{`
        .PhoneInput {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          width: 100%;
          height: 2.25rem;
        }
        .PhoneInputCountry {
          display: flex;
          align-items: center;
          height: 2.25rem;
        }
        .PhoneInputCountryIcon {
          border-radius: 9999px;
          overflow: hidden;
        }
        .PhoneInputInternationalIconPhone {
          display: none;
        }
        .PhoneInputCountryIcon--international {
          display: none;
        }
        .PhoneInputInput {
          border: none !important;
          outline: none !important;
          box-shadow: none !important;
          height: 2.25rem !important;
          min-height: 2.25rem !important;
        }
      `}</style>
    </DashboardLayout>
  );
}
