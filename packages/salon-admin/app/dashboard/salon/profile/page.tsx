'use client';

import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { api, asList, fetchAllPages } from '@/lib/api-client';
import { Database } from '@/lib/database.types';
import { useSalon } from '@/lib/salon-context';
import { Building2, Clock3, Info, AlertTriangle, Users, CalendarDays } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import {
  applyPhoneFieldChange,
  rebuildPhoneForCountry,
  resolveCountryCode,
  validateNationalPhoneLength,
} from '@/lib/phone-utils';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { LimitedPhoneInputField } from '@/components/phone/LimitedPhoneInputField';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';
import {
  FORM_LIMITS,
  clampText,
  emailError as emailLimitError,
  isValidEmailAddress,
  textLengthError,
} from '@/lib/form-limits';
import { resolvePublicAssetUrl } from '@/lib/public-asset-url';
import { SalonSocialLinksFields } from '@/components/salon/SalonSocialLinksFields';
import {
  normalizeSocialLinks,
  socialLinksError,
  type SocialLink,
} from '@/lib/social-links';
import 'react-phone-number-input/style.css';
import AdditionalInfoManager from '@/components/salon/AdditionalInfoManager';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import 'react-quill/dist/quill.snow.css';

const MAIN_ABOUT_MAX = FORM_LIMITS.about.max;
const FOOTER_ABOUT_MAX = FORM_LIMITS.footerAbout.max;

const ReactQuill = dynamic(() => import('react-quill'), { ssr: false, loading: () => <div className="h-40 bg-slate-50 animate-pulse rounded-md" /> });

type DayHours = { open: string; close: string; enabled: boolean };
type HoursMap = { [day: number]: DayHours };

type ProScheduleConflict = {
  professionalId: string;
  professionalName: string;
  days: Array<{
    day: number;
    dayLabel: string;
    currentStart: string;
    currentEnd: string;
    nextStart: string | null;
    nextEnd: string | null;
    action: 'clamp' | 'clear';
  }>;
};

type AppointmentConflict = {
  id: string;
  referenceId: string | null;
  date: string;
  start: string;
  end: string;
  status: string;
  customerName: string;
  reason: string;
};

type NewlyOpenedDay = {
  day: number;
  dayLabel: string;
  open: string;
  close: string;
};

type HoursImpactPending = {
  previous: HoursMap;
  proposed: HoursMap;
  proConflicts: ProScheduleConflict[];
  appointmentConflicts: AppointmentConflict[];
  appointmentAction: 'keep' | 'cancel';
  newlyOpenedDays?: NewlyOpenedDay[];
};

const DAY_LABELS: Record<number, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

const DAY_KEY_MAP: Record<number, string[]> = {
  0: ['sun', 'sunday', '0'],
  1: ['mon', 'monday', '1'],
  2: ['tue', 'tuesday', '2'],
  3: ['wed', 'wednesday', '3'],
  4: ['thu', 'thursday', '4'],
  5: ['fri', 'friday', '5'],
  6: ['sat', 'saturday', '6'],
};

function getProSlot(daysObj: Record<string, any>, day: number): { start: string; end: string; matchedKey: string } | null {
  if (!daysObj || typeof daysObj !== 'object') return null;
  const possibleKeys = DAY_KEY_MAP[day] || [String(day)];
  let slot: any = null;
  let matchedKey = String(day);
  for (const k of possibleKeys) {
    if (daysObj[k] !== undefined && daysObj[k] !== null) {
      slot = daysObj[k];
      matchedKey = k;
      break;
    }
  }
  if (!slot || typeof slot !== 'object') return null;
  if (slot.enabled === false || slot.is_off === true || slot.isOff === true) return null;
  const start = String(slot.start_time || slot.start || slot.open || '').slice(0, 5);
  const end = String(slot.end_time || slot.end || slot.close || '').slice(0, 5);
  if (!start || !end) return null;
  return { start, end, matchedKey };
}

function timeToMinutes(time: string): number {
  const [h, m] = (time || '00:00').split(':').map((v) => parseInt(v || '0', 10));
  return h * 60 + (m || 0);
}

function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatTime12(time24: string): string {
  const str = (time24 || '00:00').trim().slice(0, 5);
  const [hStr, mStr] = str.split(':');
  let h = parseInt(hStr || '0', 10);
  const m = mStr || '00';
  const ampm = h >= 12 ? 'PM' : 'AM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m} ${ampm}`;
}

function cloneHoursMap(hours: HoursMap): HoursMap {
  const next: HoursMap = {};
  for (const key of Object.keys(hours)) {
    const day = Number(key);
    next[day] = { ...hours[day] };
  }
  return next;
}

function dayHoursDiffer(a?: DayHours | null, b?: DayHours | null): boolean {
  if (!a && !b) return false;
  if (!a || !b) return true;
  return (
    Boolean(a.enabled) !== Boolean(b.enabled) ||
    String(a.open || '') !== String(b.open || '') ||
    String(a.close || '') !== String(b.close || '')
  );
}

function dayOpenTimeDirty(a?: DayHours | null, b?: DayHours | null): boolean {
  if (!a || !b) return Boolean(a?.open || b?.open);
  return String(a.open || '') !== String(b.open || '');
}

function dayCloseTimeDirty(a?: DayHours | null, b?: DayHours | null): boolean {
  if (!a || !b) return Boolean(a?.close || b?.close);
  return String(a.close || '') !== String(b.close || '');
}

function isValidDayRange(open: string, close: string): boolean {
  const [oh, om] = (open || '00:00').split(':').map((v) => parseInt(v || '0', 10));
  const [ch, cm] = (close || '00:00').split(':').map((v) => parseInt(v || '0', 10));
  return ch * 60 + cm > oh * 60 + om;
}

function isHoursShrink(previous: DayHours, proposed: DayHours): boolean {
  if (previous.enabled && !proposed.enabled) return true;
  if (!previous.enabled || !proposed.enabled) return false;
  return (
    timeToMinutes(proposed.open) > timeToMinutes(previous.open) ||
    timeToMinutes(proposed.close) < timeToMinutes(previous.close)
  );
}

function getNewlyOpenedDays(previous: HoursMap, proposed: HoursMap): NewlyOpenedDay[] {
  const result: NewlyOpenedDay[] = [];
  for (let d = 0; d < 7; d++) {
    const prev = previous[d];
    const next = proposed[d];
    const wasOpen = Boolean(prev && prev.enabled && isValidDayRange(prev.open, prev.close));
    const isOpen = Boolean(next && next.enabled && isValidDayRange(next.open, next.close));
    if (!wasOpen && isOpen) {
      result.push({
        day: d,
        dayLabel: DAY_LABELS[d] || `Day ${d}`,
        open: next.open,
        close: next.close,
      });
    }
  }
  return result;
}

export default function SalonProfilePage() {
  const { toast } = useToast();
  const { salonId: selectedSalonId, salonReady, viewingAll, selectedSalon, reloadSalons, salons } = useSalon();
  const defaultPhoneCountry = useDefaultPhoneCountry();

  /** Sidebar must have a specific branch — "All branches" locks the whole profile page. */
  const canEditProfile = Boolean(selectedSalonId) && !viewingAll;
  
  const hqSalon = salons?.find((s: any) => Boolean(s.is_hq));
  const isCurrentlyHQ = hqSalon && selectedSalonId === hqSalon.id;
  type SalonProfile = Database['public']['Tables']['salons']['Row'];

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>('US');
  /** Sync country for onChange (avoids stale state after flag dropdown). */
  const phoneCountryRef = useRef<CountryCode>('US');
  /** Skip onChange country overwrite right after a flag selection. */
  const ignorePhoneOnChangeCountryRef = useRef(false);

  useEffect(() => {
    if (phone.trim() || phoneCountry === defaultPhoneCountry) return;
    phoneCountryRef.current = defaultPhoneCountry;
    setPhoneCountry(defaultPhoneCountry);
  }, [defaultPhoneCountry, phone, phoneCountry]);
  const [about, setAbout] = useState('');
  const [footerAbout, setFooterAbout] = useState('');
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>(() => normalizeSocialLinks([]));
  const [location, setLocation] = useState('');

  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [salonId, setSalonId] = useState<string | null>(null);
  const [salonReferenceId, setSalonReferenceId] = useState<string | null>(null);
  const [additionalInfo, setAdditionalInfo] = useState<any>(null);
  const [privacyPolicy, setPrivacyPolicy] = useState('');
  const [termsOfService, setTermsOfService] = useState('');
  const [termsOfUse, setTermsOfUse] = useState('');
  const [contactPage, setContactPage] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  /** Local file chosen in Basic Info — uploaded only on Save Information */
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreview, setPendingLogoPreview] = useState<string | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const displayLogoUrl =
    pendingLogoPreview ??
    (logoRemoved ? null : resolvePublicAssetUrl(logoUrl) ?? logoUrl);

  useEffect(() => {
    return () => {
      if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
    };
  }, [pendingLogoPreview]);
  const [isSavingBusinessHours, setIsSavingBusinessHours] = useState(false);
  const [isSavingBasicInfo, setIsSavingBasicInfo] = useState(false);
  const [isSavingPolicies, setIsSavingPolicies] = useState(false);
  const [hoursImpact, setHoursImpact] = useState<HoursImpactPending | null>(null);
  const [applyingHoursImpact, setApplyingHoursImpact] = useState(false);
  const [pageBootstrapping, setPageBootstrapping] = useState(true);
  useSignalPageReady(salonReady && !pageBootstrapping);
  const isInitialLoadRef = useRef(true);
  const persistedHoursRef = useRef<HoursMap | null>(null);
  /** Latest hours map including edits not yet committed to a re-render (for blur validation). */
  const hoursDraftRef = useRef<HoursMap | null>(null);
  const hoursScanGen = useRef(0);
  const prevValuesRef = useRef({
    name: '',
    email: '',
    phone: '',
    phoneCountry: defaultPhoneCountry,
    about: '',
    footerAbout: '',
    socialLinks: '',
    location: '',
    privacyPolicy: '',
    termsOfService: '',
    termsOfUse: '',
    contactPage: '',
  });
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<HTMLInputElement>(null);
  const [businessHours, setBusinessHours] = useState<HoursMap>({
    1: { open: '09:00', close: '17:00', enabled: true },
    2: { open: '09:00', close: '17:00', enabled: true },
    3: { open: '09:00', close: '17:00', enabled: true },
    4: { open: '09:00', close: '17:00', enabled: true },
    5: { open: '09:00', close: '17:00', enabled: true },
    6: { open: '10:00', close: '16:00', enabled: true },
    0: { open: '00:00', close: '00:00', enabled: false },
  });
  /** Top “apply to all” controls — selecting a time copies it onto every day. */
  const [applyAllHours, setApplyAllHours] = useState<{ open: string; close: string }>({
    open: '09:00',
    close: '17:00',
  });
  /** True after admin uses Apply to all until hours are saved / reverted / reloaded. */
  const [applyAllTouched, setApplyAllTouched] = useState(false);
  // Align draft with rendered state after load/save/cancel (onChange also writes this eagerly).
  hoursDraftRef.current = businessHours;

  const hoursDirtyByDay = useMemo(() => {
    const baseline = persistedHoursRef.current;
    const dirty: Record<number, boolean> = {};
    for (const d of [0, 1, 2, 3, 4, 5, 6]) {
      dirty[d] = baseline ? dayHoursDiffer(businessHours[d], baseline[d]) : false;
    }
    return dirty;
  }, [businessHours]);

  const hoursHaveUnsavedChanges = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].some((d) => hoursDirtyByDay[d]),
    [hoursDirtyByDay],
  );

  const applyAllHasUnsavedChanges = applyAllTouched && hoursHaveUnsavedChanges;

  const dayMappings: { key: 'monday'|'tuesday'|'wednesday'|'thursday'|'friday'|'saturday'|'sunday'; d: 0|1|2|3|4|5|6; label: string }[] = [
    { key: 'monday', d: 1, label: 'Monday' },
    { key: 'tuesday', d: 2, label: 'Tuesday' },
    { key: 'wednesday', d: 3, label: 'Wednesday' },
    { key: 'thursday', d: 4, label: 'Thursday' },
    { key: 'friday', d: 5, label: 'Friday' },
    { key: 'saturday', d: 6, label: 'Saturday' },
    { key: 'sunday', d: 0, label: 'Sunday' },
  ];

  function to24h(time12h: string): string {
    // Expects like "9:00 AM" or "08:30 pm" -> returns "09:00" / "20:30"
    const str = (time12h || '').trim().toUpperCase();
    const match = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
    if (!match) return '00:00';
    let hour = parseInt(match[1], 10);
    const minute = match[2];
    const ampm = match[3];
    if (ampm === 'AM') {
      if (hour === 12) hour = 0;
    } else {
      if (hour !== 12) hour += 12;
    }
    const hh = String(hour).padStart(2, '0');
    return `${hh}:${minute}`;
    }

  function to12h(time24h: string): string {
    // Expects like "09:00" -> returns "9:00 AM"
    const str = (time24h || '00:00').trim();
    const [hStr, mStr] = str.split(':');
    let h = parseInt(hStr || '0', 10);
    const m = mStr || '00';
    const ampm = h >= 12 ? 'PM' : 'AM';
    if (h === 0) h = 12;
    else if (h > 12) h = h - 12;
    return `${h}:${m} ${ampm}`;
  }


  function isValidDayRange(open: string, close: string): boolean {
    // Both in "HH:mm"
    const [oh, om] = open.split(':').map((v) => parseInt(v || '0', 10));
    const [ch, cm] = close.split(':').map((v) => parseInt(v || '0', 10));
    const openMinutes = oh * 60 + om;
    const closeMinutes = ch * 60 + cm;
    // Must be strictly increasing to be valid
    return closeMinutes > openMinutes;
  }

  function buildHoursPayload(hours: HoursMap): Record<string, string> {
    const hoursPayload: Record<string, string> = {};
    for (const { key, d } of dayMappings) {
      const dayData = hours[d];
      if (!dayData || !dayData.enabled) {
        hoursPayload[key] = 'OFF';
      } else {
        hoursPayload[key] = `${to12h(dayData.open)} - ${to12h(dayData.close)}`;
      }
    }
    return hoursPayload;
  }

  async function syncNewlyOpenedDaysToProfessionals(
    targetSalonId: string,
    openedDays: NewlyOpenedDay[]
  ): Promise<number> {
    if (!targetSalonId || openedDays.length === 0) return 0;
    try {
      const pros = asList<any>(await api.professionals(targetSalonId, false));
      const proList = (pros || []) as Array<{ id: string; name: string }>;
      if (proList.length === 0) return 0;

      let updatedCount = 0;

      await Promise.all(
        proList.map(async (pro) => {
          try {
            const existingRaw = (await api.schedule(pro.id).catch(() => null)) as any;
            let existingSched = existingRaw?.schedule !== undefined ? existingRaw.schedule : existingRaw;
            if (typeof existingSched === 'string') {
              try {
                existingSched = JSON.parse(existingSched);
              } catch {
                existingSched = {};
              }
            }

            const schedule =
              existingSched && typeof existingSched === 'object'
                ? { ...existingSched, is_active: existingSched.is_active ?? true, days: { ...(existingSched.days || {}) } }
                : { is_active: true, days: {} };

            let changed = false;

            for (const od of openedDays) {
              const possibleKeys = DAY_KEY_MAP[od.day] || [String(od.day)];
              const usedKey = possibleKeys.find((k) => schedule.days[k] !== undefined) || String(od.day);
              const existingSlot = schedule.days[usedKey];

              // Clean up other possible alias keys
              for (const k of possibleKeys) {
                if (k !== usedKey && schedule.days[k] !== undefined) {
                  delete schedule.days[k];
                }
              }

              schedule.days[usedKey] = {
                ...(existingSlot || {}),
                start: od.open,
                end: od.close,
                start_time: od.open,
                end_time: od.close,
                enabled: true,
                is_off: false,
                isOff: false,
              };
              changed = true;
            }

            if (changed) {
              await api.saveSchedule(pro.id, schedule);
              updatedCount++;
            }
          } catch (e) {
            console.error(`Failed to sync schedule for professional ${pro.id}:`, e);
          }
        })
      );

      return updatedCount;
    } catch (err) {
      console.error('Failed to sync professionals with newly opened salon business hours:', err);
      return 0;
    }
  }

  async function persistBusinessHours(hours: HoursMap) {
    const hoursPayload = buildHoursPayload(hours);
    const existingSalonId = selectedSalonId;
    if (existingSalonId) {
      await api.updateSalon(existingSalonId, { business_hours: hoursPayload as any });
    } else {
      await api.createSalon({ name: name || 'Salon', business_hours: hoursPayload as any });
    }
    setApplyAllTouched(false);
    persistedHoursRef.current = cloneHoursMap(hours);
    await reloadSalons();
  }

  function getAppointmentWindow(appt: any): { start: string; end: string } {
    const startRaw = String(appt.start_time || appt.appointment_time || '').slice(0, 5);
    let endRaw = String(appt.end_time || '').slice(0, 5);
    if ((!endRaw || endRaw === startRaw) && startRaw && appt.duration_minutes) {
      endRaw = minutesToTime(timeToMinutes(startRaw) + Number(appt.duration_minutes || 0));
    }
    return { start: startRaw || '00:00', end: endRaw || startRaw || '00:00' };
  }

  function appointmentOutsideHours(appt: any, hours: HoursMap): string | null {
    const dateStr = String(appt.appointment_date || '');
    if (!dateStr) return null;
    const day = new Date(`${dateStr}T12:00:00`).getDay();
    const dayHours = hours[day];
    const dayLabel = DAY_LABELS[day] || 'That day';
    if (!dayHours?.enabled) {
      return `${dayLabel} will be closed`;
    }
    const { start, end } = getAppointmentWindow(appt);
    if (!start) return null;
    if (timeToMinutes(start) < timeToMinutes(dayHours.open)) {
      return `Starts before ${formatTime12(dayHours.open)}`;
    }
    if (end && timeToMinutes(end) > timeToMinutes(dayHours.close)) {
      return `Ends after ${formatTime12(dayHours.close)}`;
    }
    if (timeToMinutes(start) >= timeToMinutes(dayHours.close)) {
      return `Starts after closing (${formatTime12(dayHours.close)})`;
    }
    return null;
  }

  async function scanHoursImpact(
    previous: HoursMap,
    proposed: HoursMap
  ): Promise<Omit<HoursImpactPending, 'appointmentAction'> | null> {
    const shrinkingDays = [0, 1, 2, 3, 4, 5, 6].filter((day) =>
      isHoursShrink(previous[day] || { open: '09:00', close: '17:00', enabled: false }, proposed[day])
    );
    const targetSalonId = selectedSalonId || salonId;
    if (shrinkingDays.length === 0 || !targetSalonId) return null;

    const pros = asList<any>(await api.professionals(targetSalonId, false));
    const proList = (pros || []) as Array<{ id: string; name: string }>;
    const proIds = proList.map((p) => p.id);
    const proConflicts: ProScheduleConflict[] = [];

    if (proIds.length > 0) {
      const scheduleRows = await Promise.all(
        proIds.map(async (id) => {
          try {
            const row = (await api.schedule(id)) as any;
            if (!row) return null;
            let sched = row.schedule !== undefined ? row.schedule : row;
            if (typeof sched === 'string') {
              try {
                sched = JSON.parse(sched);
              } catch {
                sched = {};
              }
            }
            return { professional_id: id, schedule: sched };
          } catch {
            return null;
          }
        })
      );

      const scheduleByPro = new Map<string, any>();
      for (const row of scheduleRows || []) {
        if (row?.professional_id) {
          scheduleByPro.set(row.professional_id, row.schedule);
        }
      }

      for (const pro of proList) {
        const schedule = scheduleByPro.get(pro.id);
        const daysObj = schedule?.days || {};
        const dayConflicts: ProScheduleConflict['days'] = [];

        for (const day of shrinkingDays) {
          const slot = getProSlot(daysObj, day);
          if (!slot) continue;
          const currentStart = slot.start;
          const currentEnd = slot.end;
          const next = proposed[day];

          if (!next?.enabled) {
            dayConflicts.push({
              day,
              dayLabel: DAY_LABELS[day],
              currentStart,
              currentEnd,
              nextStart: null,
              nextEnd: null,
              action: 'clear',
            });
            continue;
          }

          const nextStart =
            timeToMinutes(currentStart) < timeToMinutes(next.open) ? next.open : currentStart;
          const nextEnd =
            timeToMinutes(currentEnd) > timeToMinutes(next.close) ? next.close : currentEnd;

          if (nextStart !== currentStart || nextEnd !== currentEnd) {
            if (timeToMinutes(nextStart) >= timeToMinutes(nextEnd)) {
              dayConflicts.push({
                day,
                dayLabel: DAY_LABELS[day],
                currentStart,
                currentEnd,
                nextStart: null,
                nextEnd: null,
                action: 'clear',
              });
            } else {
              dayConflicts.push({
                day,
                dayLabel: DAY_LABELS[day],
                currentStart,
                currentEnd,
                nextStart,
                nextEnd,
                action: 'clamp',
              });
            }
          }
        }

        if (dayConflicts.length > 0) {
          proConflicts.push({
            professionalId: pro.id,
            professionalName: pro.name || 'Professional',
            days: dayConflicts,
          });
        }
      }
    }

    const today = new Date().toISOString().split('T')[0];
    const appts = await fetchAllPages<any>((page, pageSize) =>
      api.appointments({ page, pageSize, from: today, status: 'confirmed,pending' }, targetSalonId)
    );

    const appointmentConflicts: AppointmentConflict[] = [];
    for (const appt of appts || []) {
      const status = String(appt.status || '').toLowerCase();
      if (['cancelled', 'completed', 'no_show', 'missed'].includes(status)) continue;
      const reason = appointmentOutsideHours(appt, proposed);
      if (!reason) continue;

      const profile = (appt as any).profiles;
      const walkin = (appt as any).walkin_contact;
      let customerName = 'Customer';
      if (profile?.first_name || profile?.last_name) {
        customerName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
      } else if (walkin) {
        const parsed = typeof walkin === 'string' ? (() => { try { return JSON.parse(walkin); } catch { return null; } })() : walkin;
        customerName = parsed?.name || parsed?.full_name || parsed?.first_name || customerName;
      } else if ((appt as any).customer_name) {
        customerName = (appt as any).customer_name;
      }

      const refId = appt.reference_id || appt.referenceId || null;
      const { start, end } = getAppointmentWindow(appt);
      appointmentConflicts.push({
        id: appt.id,
        referenceId: refId,
        date: String(appt.appointment_date || '').slice(0, 10),
        start,
        end,
        status: appt.status,
        customerName,
        reason,
      });
    }

    const newlyOpenedDays = getNewlyOpenedDays(previous, proposed);

    if (proConflicts.length === 0 && appointmentConflicts.length === 0) {
      return null;
    }

    return {
      previous: cloneHoursMap(previous),
      proposed: cloneHoursMap(proposed),
      proConflicts,
      appointmentConflicts,
      newlyOpenedDays,
    };
  }

  async function applyHoursImpact(pending?: HoursImpactPending) {
    const impact = pending || hoursImpact;
    if (!impact) return;
    setApplyingHoursImpact(true);
    try {
      const { proposed, proConflicts, appointmentConflicts, appointmentAction } = impact;

      // Clamp / clear professional schedules first so they match new hours
      for (const pro of proConflicts) {
        const existingRaw = (await api.schedule(pro.professionalId).catch(() => null)) as any;
        let existingSched = existingRaw?.schedule !== undefined ? existingRaw.schedule : existingRaw;
        if (typeof existingSched === 'string') {
          try {
            existingSched = JSON.parse(existingSched);
          } catch {
            existingSched = {};
          }
        }

        const schedule = existingSched && typeof existingSched === 'object'
          ? { ...existingSched, days: { ...(existingSched.days || {}) } }
          : { is_active: true, days: {} };

        for (const dayChange of pro.days) {
          const keysToDelete = DAY_KEY_MAP[dayChange.day] || [String(dayChange.day)];
          if (dayChange.action === 'clear' || !dayChange.nextStart || !dayChange.nextEnd) {
            for (const k of keysToDelete) {
              delete schedule.days[k];
            }
          } else {
            const usedKey = keysToDelete.find((k) => schedule.days[k] !== undefined) || String(dayChange.day);
            const existingSlot = schedule.days[usedKey] || {};
            schedule.days[usedKey] = {
              ...existingSlot,
              start: dayChange.nextStart,
              end: dayChange.nextEnd,
              start_time: dayChange.nextStart,
              end_time: dayChange.nextEnd,
              enabled: true,
            };
          }
        }

        await api.saveSchedule(pro.professionalId, schedule);
      }

      if (appointmentAction === 'cancel' && appointmentConflicts.length > 0) {
        const ids = appointmentConflicts.map((a) => a.id);
        await Promise.all(ids.map((id) => api.cancelAppointment(id, { reason: 'Business hours changed' })));
      }

      const parts: string[] = ['Business hours updated.'];

      if (impact.newlyOpenedDays && impact.newlyOpenedDays.length > 0) {
        const targetSalonId = selectedSalonId || salonId;
        if (targetSalonId) {
          const syncedCount = await syncNewlyOpenedDaysToProfessionals(targetSalonId, impact.newlyOpenedDays);
          if (syncedCount > 0) {
            const dayNames = impact.newlyOpenedDays.map((d) => d.dayLabel).join(', ');
            parts.push(`${dayNames} automatically enabled for ${syncedCount} professional${syncedCount === 1 ? '' : 's'}.`);
          }
        }
      }

      await persistBusinessHours(proposed);
      setBusinessHours(cloneHoursMap(proposed));
      persistedHoursRef.current = cloneHoursMap(proposed);
      setHoursImpact(null);

      if (proConflicts.length > 0) {
        parts.push(
          `${proConflicts.length} professional schedule${proConflicts.length === 1 ? '' : 's'} adjusted to the new hours.`
        );
      }
      if (appointmentConflicts.length > 0) {
        if (appointmentAction === 'cancel') {
          parts.push(
            `${appointmentConflicts.length} upcoming booking${appointmentConflicts.length === 1 ? '' : 's'} cancelled.`
          );
        } else {
          parts.push(
            `${appointmentConflicts.length} upcoming booking${appointmentConflicts.length === 1 ? '' : 's'} kept as scheduled.`
          );
        }
      }
      toast({ title: 'Hours updated', description: parts.join(' ') });
    } catch (err: any) {
      toast({
        title: 'Could not apply hours change',
        description: err.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setApplyingHoursImpact(false);
    }
  }

  function cancelHoursImpact() {
    if (!hoursImpact) return;
    const prev = cloneHoursMap(hoursImpact.previous);
    setBusinessHours(prev);
    persistedHoursRef.current = cloneHoursMap(prev);
    setHoursImpact(null);
    setApplyAllTouched(false);
    toast({ title: 'Change cancelled', description: 'Business hours were left unchanged.' });
  }

  function handleTimeInputChange(day: number, field: 'open' | 'close', value: string) {
    setBusinessHours((prev) => {
      const next = {
        ...prev,
        [day]: { ...prev[day], [field]: value },
      };
      // Keep a live draft so blur validation sees the value just typed
      // (onChange + blur can run before the next render flushes state).
      hoursDraftRef.current = next;
      return next;
    });
  }

  /** Copy one start/end time onto Mon–Sun in a single action (enabled flags unchanged). */
  function handleApplyAllTimeChange(field: 'open' | 'close', value: string) {
    setApplyAllTouched(true);
    setApplyAllHours((prev) => ({ ...prev, [field]: value }));
    setBusinessHours((prev) => {
      const next: HoursMap = { ...prev };
      for (const d of [0, 1, 2, 3, 4, 5, 6]) {
        next[d] = { ...(prev[d] || { open: '09:00', close: '17:00', enabled: false }), [field]: value };
      }
      hoursDraftRef.current = next;
      return next;
    });
  }

  function handleApplyAllTimeBlur() {
    const { open, close } = applyAllHours;
    if (open && close && !isValidDayRange(open, close)) {
      toast({
        title: 'Invalid hours',
        description: 'Closing time must be after opening time when applying to all days.',
        variant: 'destructive',
      });
    }
  }

  /** Local validation only — API save runs from the Business Hours Save button.
   *  Never wipe the whole week on one invalid day; keep edits so the user can fix that day. */
  function handleTimeInputBlur(day: number) {
    const current = (hoursDraftRef.current || businessHours)[day];
    if (current?.enabled && !isValidDayRange(current.open, current.close)) {
      toast({
        title: 'Invalid hours',
        description: `Closing time must be after opening time for ${DAY_LABELS[day] || 'each day'}.`,
        variant: 'destructive',
      });
    }
  }

  function handleDayToggle(day: number, enabled: boolean) {
    setBusinessHours((prev) => ({
      ...prev,
      [day]: { ...prev[day], enabled },
    }));
  }

  async function handleSaveBusinessHours() {
    if (!canEditProfile || !selectedSalonId) {
      toast({
        title: 'Select a branch first',
        description: 'Choose one branch in the sidebar, then save business hours.',
      });
      return;
    }
    for (const d of [0, 1, 2, 3, 4, 5, 6]) {
      const day = businessHours[d];
      if (day?.enabled && !isValidDayRange(day.open, day.close)) {
        toast({
          title: 'Invalid hours',
          description: `Closing time must be after opening time for ${DAY_LABELS[d] || 'each day'}.`,
          variant: 'destructive',
        });
        return;
      }
    }
    await checkAndApplyOrPromptHours(businessHours);
  }

  async function checkAndApplyOrPromptHours(updatedHours: HoursMap) {
    const baseline = hoursImpact?.previous || persistedHoursRef.current || businessHours;

    // Expanding / no reduction vs last saved -> save immediately
    const shrinkDetected = [0, 1, 2, 3, 4, 5, 6].some((d) =>
      isHoursShrink(
        baseline[d] || { open: '09:00', close: '17:00', enabled: false },
        updatedHours[d]
      )
    );

    if (!shrinkDetected) {
      if (isSavingBusinessHours) return;
      setIsSavingBusinessHours(true);
      try {
        const openedDays = getNewlyOpenedDays(baseline, updatedHours);
        await persistBusinessHours(updatedHours);
        setHoursImpact(null);

        let syncedCount = 0;
        if (openedDays.length > 0) {
          const targetSalonId = selectedSalonId || salonId;
          if (targetSalonId) {
            syncedCount = await syncNewlyOpenedDaysToProfessionals(targetSalonId, openedDays);
          }
        }

        if (openedDays.length > 0 && syncedCount > 0) {
          const dayNames = openedDays.map((d) => d.dayLabel).join(', ');
          toast({
            title: 'Business hours saved',
            description: `${dayNames} automatically enabled for all ${syncedCount} professional${syncedCount === 1 ? '' : 's'} (${openedDays.map((d) => `${formatTime12(d.open)}–${formatTime12(d.close)}`).join(', ')}).`,
          });
        } else {
          toast({ title: 'Business hours saved', description: 'Schedule updated successfully.' });
        }
      } catch (err: any) {
        toast({ title: 'Error', description: err.message || 'Failed to save business hours', variant: 'destructive' });
        setBusinessHours(cloneHoursMap(baseline));
      } finally {
        setIsSavingBusinessHours(false);
      }
      return;
    }

    // Shrinking — check impact; never hard-block, prompt on this page
    const gen = ++hoursScanGen.current;
    setIsSavingBusinessHours(true);
    try {
      const impact = await scanHoursImpact(baseline, updatedHours);
      if (gen !== hoursScanGen.current) return;

      if (!impact) {
        const openedDays = getNewlyOpenedDays(baseline, updatedHours);
        await persistBusinessHours(updatedHours);
        setHoursImpact(null);

        let syncedCount = 0;
        if (openedDays.length > 0) {
          const targetSalonId = selectedSalonId || salonId;
          if (targetSalonId) {
            syncedCount = await syncNewlyOpenedDaysToProfessionals(targetSalonId, openedDays);
          }
        }

        if (openedDays.length > 0 && syncedCount > 0) {
          const dayNames = openedDays.map((d) => d.dayLabel).join(', ');
          toast({
            title: 'Business hours saved',
            description: `${dayNames} automatically enabled for all ${syncedCount} professional${syncedCount === 1 ? '' : 's'} (${openedDays.map((d) => `${formatTime12(d.open)}–${formatTime12(d.close)}`).join(', ')}).`,
          });
        } else {
          toast({ title: 'Business hours saved', description: 'Schedule updated successfully.' });
        }
        return;
      }

      // No bookings affected — auto-trim professional schedules; skip confirm banner.
      if (impact.appointmentConflicts.length === 0) {
        await applyHoursImpact({
          ...impact,
          appointmentAction: 'keep',
        });
        return;
      }

      setHoursImpact({
        ...impact,
        appointmentAction: hoursImpact?.appointmentAction || 'keep',
      });
    } catch (err: any) {
      toast({
        title: 'Could not check schedules',
        description: err.message || 'Hours were not saved. Please try again.',
        variant: 'destructive',
      });
      setBusinessHours(cloneHoursMap(baseline));
      setHoursImpact(null);
    } finally {
      if (gen === hoursScanGen.current) setIsSavingBusinessHours(false);
    }
  }

  async function handleSaveAdditionalInfo(data: { amenities: any[] }) {
    if (!canEditProfile) {
      throw new Error('Select a branch first');
    }
    try {
      const existingSalon = selectedSalonId
        ? ((await api.salon(selectedSalonId).catch(() => null)) as any)
        : null;
      
      if (existingSalon?.id) {
        await api.updateSalon(existingSalon.id, { additional_info: data });
        setAdditionalInfo(data);
      } else {
        throw new Error('Please save basic salon information first');
      }
    } catch (err: any) {
      throw new Error(err.message || 'Failed to save additional information');
    }
  }

  const handleSaveBasicInfo = useCallback(async () => {
    if (!canEditProfile || !selectedSalonId) {
      toast({
        title: 'Select a branch first',
        description: 'All branches is selected. Choose one branch in the sidebar, then edit this salon profile.',
      });
      return;
    }
    const nameVal = clampText((nameRef.current?.value ?? '').trim(), FORM_LIMITS.name.max);
    const emailVal = clampText((emailRef.current?.value ?? '').trim(), FORM_LIMITS.email.max);
    const locationVal = clampText((locationRef.current?.value ?? '').trim(), FORM_LIMITS.location.max);
    const aboutVal = about.trim().slice(0, MAIN_ABOUT_MAX);
    const footerAboutVal = footerAbout.trim().slice(0, FOOTER_ABOUT_MAX);
    const socialLinksVal = normalizeSocialLinks(socialLinks);
    const socialErr = socialLinksError(socialLinksVal);
    if (socialErr) {
      toast({ title: 'Invalid social link', description: socialErr, variant: 'destructive' });
      return;
    }
    const socialLinksKey = JSON.stringify(socialLinksVal);
    const nameErr = textLengthError(nameVal, {
      required: true,
      min: FORM_LIMITS.name.min,
      max: FORM_LIMITS.name.max,
      label: 'Salon name',
    });
    if (nameErr) {
      toast({ title: 'Invalid name', description: nameErr, variant: 'destructive' });
      return;
    }
    if (about.trim().length > MAIN_ABOUT_MAX) {
      toast({
        title: 'Main About too long',
        description: `Main About must be at most ${MAIN_ABOUT_MAX} characters.`,
        variant: 'destructive',
      });
      return;
    }
    if (footerAbout.trim().length > FOOTER_ABOUT_MAX) {
      toast({
        title: 'Footer About too long',
        description: `Footer About must be at most ${FOOTER_ABOUT_MAX} characters.`,
        variant: 'destructive',
      });
      return;
    }
    const emailErr = emailLimitError(emailVal, { required: false, label: 'Email' });
    if (emailErr) {
      setEmailError(emailErr);
      toast({ title: 'Invalid email', description: emailErr, variant: 'destructive' });
      return;
    }
    setEmailError(null);
    const trimmedPhone = (phone || '').trim();
    const phoneErr = validateNationalPhoneLength(trimmedPhone, {
      required: false,
      country: phoneCountry || undefined,
    });
    if (phoneErr) {
      setPhoneError(phoneErr);
      toast({ title: 'Invalid phone', description: phoneErr, variant: 'destructive' });
      return;
    }
    setPhoneError(null);

    const logoDirty = Boolean(pendingLogoFile) || (logoRemoved && Boolean(logoUrl));
    if (
      !logoDirty &&
      prevValuesRef.current.name === nameVal &&
      prevValuesRef.current.email === emailVal &&
      prevValuesRef.current.phone === phone &&
      prevValuesRef.current.phoneCountry === phoneCountry &&
      prevValuesRef.current.about === aboutVal &&
      prevValuesRef.current.footerAbout === footerAboutVal &&
      prevValuesRef.current.socialLinks === socialLinksKey &&
      prevValuesRef.current.location === locationVal
    ) {
      toast({ title: 'No changes', description: 'Basic information is already up to date.' });
      return;
    }
    if (isSavingBasicInfo) return;
    setIsSavingBasicInfo(true);
    try {
      let nextLogoUrl: string | null | undefined;
      if (pendingLogoFile) {
        const uploaded = (await api.upload(pendingLogoFile, 'salon-images', selectedSalonId)) as any;
        const url = uploaded.publicUrl || uploaded.public_url || uploaded.url;
        if (!url) throw new Error('No URL returned from logo upload');
        nextLogoUrl = resolvePublicAssetUrl(url) || url;
      } else if (logoRemoved) {
        nextLogoUrl = null;
      }

      const payload = {
        name: nameVal,
        email: emailVal || null,
        phone: trimmedPhone || null,
        country_code: phoneCountry || null,
        description: aboutVal || null,
        footer_description: footerAboutVal || null,
        social_links: socialLinksVal,
        location: locationVal || null,
        latitude: lat ? parseFloat(lat) : null,
        longitude: lng ? parseFloat(lng) : null,
        ...(nextLogoUrl !== undefined ? { logo_url: nextLogoUrl } : {}),
      } as Partial<SalonProfile>;
      await api.updateSalon(selectedSalonId, payload);
      prevValuesRef.current = {
        ...prevValuesRef.current,
        name: nameVal,
        email: emailVal,
        phone,
        phoneCountry,
        about: aboutVal,
        footerAbout: footerAboutVal,
        socialLinks: socialLinksKey,
        location: locationVal,
      } as any;
      setAbout(aboutVal);
      setFooterAbout(footerAboutVal);
      setSocialLinks(socialLinksVal);
      if (nextLogoUrl !== undefined) {
        setLogoUrl(nextLogoUrl);
        setPendingLogoFile(null);
        setPendingLogoPreview((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setLogoRemoved(false);
      }
      await reloadSalons();
      toast({ title: 'Saved', description: 'Basic information updated.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setIsSavingBasicInfo(false);
    }
  }, [
    canEditProfile,
    phone,
    phoneCountry,
    lat,
    lng,
    about,
    footerAbout,
    socialLinks,
    pendingLogoFile,
    logoRemoved,
    logoUrl,
    isSavingBasicInfo,
    toast,
    selectedSalonId,
    reloadSalons,
  ]);

  const handleSavePolicies = useCallback(async () => {
    if (!canEditProfile || !selectedSalonId) {
      toast({ title: 'Select a branch first', description: 'Choose one branch in the sidebar first.' });
      return;
    }
    if (isSavingPolicies) return;
    setIsSavingPolicies(true);
    try {
      await api.updateSalon(selectedSalonId, {
        privacy_policy: privacyPolicy || null,
        terms_of_service: termsOfService || null,
        terms_of_use: termsOfUse || null,
        contact_page: contactPage || null,
      });
      (prevValuesRef.current as any).privacyPolicy = privacyPolicy;
      (prevValuesRef.current as any).termsOfService = termsOfService;
      (prevValuesRef.current as any).termsOfUse = termsOfUse;
      (prevValuesRef.current as any).contactPage = contactPage;
      await reloadSalons();
      toast({ title: 'Policies saved', description: 'Legal policies have been updated.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to save policies.', variant: 'destructive' });
    } finally {
      setIsSavingPolicies(false);
    }
  }, [canEditProfile, selectedSalonId, privacyPolicy, termsOfService, termsOfUse, contactPage, isSavingPolicies, toast, reloadSalons]);

  async function loadInitial(): Promise<void> {
    try {
      const salonRes = selectedSalonId
        ? { data: [((await api.salon(selectedSalonId).catch(() => null)) as any)].filter(Boolean) }
        : { data: [] };

      if (salonRes.data && salonRes.data.length) {
        const s: SalonProfile = salonRes.data[0];
        const loadedName = s.name || '';
        const loadedEmail = (s as any).email || '';
        const loadedPhone = (s as any).phone || '';
        const loadedPhoneCountry = resolveCountryCode(
          (s as any).country_code,
          loadedPhone,
          defaultPhoneCountry
        );
        const loadedAbout = String((s as any).description || '').slice(0, MAIN_ABOUT_MAX);
        const loadedFooterAbout = String((s as any).footer_description || '').slice(0, FOOTER_ABOUT_MAX);
        const loadedSocialLinks = normalizeSocialLinks((s as any).social_links);
        const loadedLocation = (s.location as any) || '';
        
        setSalonId(s.id);
        setSalonReferenceId((s as any).reference_id || null);
        setName(loadedName);
        setEmail(loadedEmail);
        setPhone(loadedPhone);
        phoneCountryRef.current = loadedPhoneCountry;
        setPhoneCountry(loadedPhoneCountry);
        setAbout(loadedAbout);
        setFooterAbout(loadedFooterAbout);
        setSocialLinks(loadedSocialLinks);
        setLocation(loadedLocation);
        
        setPrivacyPolicy((s as any).privacy_policy || '');
        setTermsOfService((s as any).terms_of_service || '');
        setTermsOfUse((s as any).terms_of_use || '');
        setContactPage((s as any).contact_page || '');
        setLogoUrl(resolvePublicAssetUrl((s as any).logo_url) || (s as any).logo_url || null);
        setPendingLogoFile(null);
        setPendingLogoPreview((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setLogoRemoved(false);

        // Initialize previous values ref with loaded data
        prevValuesRef.current = {
          name: loadedName,
          email: loadedEmail,
          phone: loadedPhone,
          phoneCountry: loadedPhoneCountry,
          about: loadedAbout,
          footerAbout: loadedFooterAbout,
          socialLinks: JSON.stringify(loadedSocialLinks),
          location: loadedLocation,
          privacyPolicy: (s as any).privacy_policy || '',
          termsOfService: (s as any).terms_of_service || '',
          termsOfUse: (s as any).terms_of_use || '',
          contactPage: (s as any).contact_page || '',
        } as any;
        
        // Load latitude and longitude
        setLat(s.latitude?.toString() || '');
        setLng(s.longitude?.toString() || '');

        // Load additional info
        if (s.additional_info) {
          const infoStr = typeof s.additional_info === 'string' ? JSON.parse(s.additional_info) : s.additional_info;
          const info = infoStr as { amenities?: unknown };
          setAdditionalInfo({
            amenities: Array.isArray(info?.amenities) ? info.amenities : [],
          });
        }

        const bhMap: any = { ...businessHours };
        if (s.business_hours) {
          const bh = typeof s.business_hours === 'string' ? JSON.parse(s.business_hours) : s.business_hours;
          for (const { key, d } of dayMappings) {
            const raw = (bh[key] ?? '').toString();
            if (!raw || raw.toUpperCase() === 'OFF') {
              bhMap[d] = { open: '09:00', close: '17:00', enabled: false };
            } else {
              const parts = raw.split('-');
              const open12 = (parts[0] || '').trim();
              const close12 = (parts[1] || '').trim();
              bhMap[d] = {
                open: to24h(open12),
                close: to24h(close12),
                enabled: true,
              };
            }
          }
        }
        setBusinessHours(bhMap);
        persistedHoursRef.current = cloneHoursMap(bhMap);
        setHoursImpact(null);
        {
          const seed =
            ([1, 2, 3, 4, 5, 6, 0] as const)
              .map((d) => bhMap[d])
              .find((day) => day?.enabled) || bhMap[1] || { open: '09:00', close: '17:00' };
          setApplyAllHours({ open: seed.open || '09:00', close: seed.close || '17:00' });
          setApplyAllTouched(false);
        }
      }
    } catch (err) {
      console.error('Error loading initial data:', err);
    }
  }

  useEffect(() => {
    if (!salonReady) return;
    isInitialLoadRef.current = true;
    setPageBootstrapping(true);
    loadInitial()
      .catch(() => undefined)
      .finally(() => {
        isInitialLoadRef.current = false;
        setPageBootstrapping(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salonReady, selectedSalonId, viewingAll]);

  if (pageBootstrapping) {
    return (
      <DashboardLayout>
        <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Salon Profile
            </h1>
            <p className="text-sm text-slate-500">Loading branch profile…</p>
          </div>
          <Card className="border-[var(--admin-border)] shadow-sm">
            <CardContent className="flex items-center justify-center gap-3 py-16">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--admin-border)] border-t-[var(--admin-blue)]" />
              <span className="text-sm text-slate-500">Loading salon profile…</span>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Salon Profile
            </h1>
            <p className="text-sm text-slate-500">
              {selectedSalon
                ? `Editing ${selectedSalon.name}`
                : 'Keep your brand information and operating hours consistent across the dashboard.'}
            </p>
            {!canEditProfile && (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                Select a branch in the sidebar to edit that branch&apos;s profile.
              </p>
            )}
          </div>
        </div>

        {/* Basic Information */}
        <Card
          className={`border-[var(--admin-border)] shadow-sm overflow-hidden ${!canEditProfile ? 'opacity-60' : ''}`}
        >
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                <Building2 className="h-4 w-4" />
              </div>
              <div className="space-y-0.5 flex-1 min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Basic Information
                </h2>
                <p className="text-xs text-slate-500">
                  Clear, concise details help customers recognize your brand quickly.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => void handleSaveBasicInfo()}
                disabled={!canEditProfile || isSavingBasicInfo}
                size="sm"
                className="h-9 text-xs shrink-0 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              >
                {isSavingBasicInfo ? 'Saving…' : 'Save Information'}
              </Button>
            </div>
          </div>
          <CardContent
            className="px-4 sm:px-5 pb-4 sm:pb-5 pt-4"
            aria-disabled={!canEditProfile}
          >
            <fieldset disabled={!canEditProfile} className="space-y-3 sm:space-y-4 min-w-0 border-0 p-0 m-0">

              {/* Branch Logo — preview locally; persist only via Save Information */}
              <div className="space-y-2">
                <Label className="text-xs sm:text-sm font-medium text-slate-700">Branch Logo</Label>
                <div className="flex items-center gap-4">
                  <div className="relative h-16 w-36 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] flex items-center justify-center overflow-hidden flex-shrink-0">
                    {isSavingBasicInfo && pendingLogoFile ? (
                      <div className="flex flex-col items-center gap-1">
                        <div className="h-4 w-4 border-2 border-[var(--admin-blue)] border-t-transparent rounded-full animate-spin" />
                        <span className="text-[10px] text-slate-400">Saving…</span>
                      </div>
                    ) : displayLogoUrl ? (
                      <img src={displayLogoUrl} alt="Branch logo" className="h-full w-full object-contain p-1" />
                    ) : (!isCurrentlyHQ && hqSalon?.logo_url) ? (
                      <>
                        <img
                          src={resolvePublicAssetUrl(hqSalon.logo_url) || hqSalon.logo_url}
                          alt="HQ logo"
                          className="h-full w-full object-contain p-1 opacity-50"
                        />
                        <div className="absolute inset-0 bg-white/40 flex items-center justify-center">
                          <span className="text-[10px] font-medium text-slate-700 bg-white/80 px-2 py-0.5 rounded shadow-sm">HQ Default</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-400">
                        <Building2 className="h-6 w-6" />
                        <span className="text-[9px]">No Logo</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file || !canEditProfile) return;
                        setPendingLogoPreview((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return URL.createObjectURL(file);
                        });
                        setPendingLogoFile(file);
                        setLogoRemoved(false);
                        if (logoInputRef.current) logoInputRef.current.value = '';
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
                      disabled={isSavingBasicInfo || !canEditProfile}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      Upload Branch Logo
                    </Button>
                    {displayLogoUrl && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-red-500 hover:text-red-600 hover:bg-red-50"
                        disabled={isSavingBasicInfo || !canEditProfile}
                        onClick={() => {
                          if (!canEditProfile) return;
                          setPendingLogoFile(null);
                          setPendingLogoPreview((prev) => {
                            if (prev) URL.revokeObjectURL(prev);
                            return null;
                          });
                          setLogoRemoved(Boolean(logoUrl));
                        }}
                      >
                        {isCurrentlyHQ ? 'Remove Logo' : (hqSalon?.logo_url ? 'Use HQ Default' : 'Remove Logo')}
                      </Button>
                    )}
                  </div>
                  <p className="text-[10px] sm:text-xs text-slate-400 leading-relaxed">
                    {isCurrentlyHQ
                      ? 'Upload a custom logo for the HQ branch. If left empty, the branch name will be displayed as text.'
                      : 'Upload a custom logo for this branch. If left empty, it will automatically use the HQ logo (if available).'}
                    <br />
                    <span className="font-medium text-slate-500">Recommended size:</span> 700x200px (3.5:1 aspect ratio). PNG with transparent background.
                    <br />
                    <span className="text-slate-500">Logo changes apply when you click Save Information.</span>
                  </p>
                </div>
              </div>
              <div key={salonId ?? 'no-salon'} className="space-y-2.5 sm:space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-4">
                  <div className="space-y-1.5 sm:space-y-2 min-w-0">
                    <Label htmlFor="name" className="text-xs sm:text-sm font-medium text-slate-700">Salon Name</Label>
                    <Input
                      ref={nameRef}
                      id="name"
                      defaultValue={name}
                      placeholder="e.g. Luxe Cuts & Color"
                      className="text-xs sm:text-sm h-9 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                      maxLength={FORM_LIMITS.name.max}
                      disabled={!canEditProfile || isSavingBasicInfo}
                    />
                  </div>
                  <div className="space-y-1.5 sm:space-y-2 min-w-0">
                    <Label htmlFor="email" className="text-xs sm:text-sm font-medium text-slate-700">Email</Label>
                    <Input
                      ref={emailRef}
                      id="email"
                      type="email"
                      defaultValue={email}
                      maxLength={FORM_LIMITS.email.max}
                      onBlur={(e) => {
                        const value = e.target.value.trim();
                        if (value) {
                          if (!isValidEmailAddress(value)) setEmailError('Please enter a valid email address');
                          else setEmailError(null);
                        } else {
                          setEmailError(null);
                        }
                      }}
                      placeholder="salon@example.com"
                      className={`text-xs sm:text-sm h-9 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 ${emailError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                      disabled={!canEditProfile || isSavingBasicInfo}
                    />
                    {emailError && (
                      <p className="text-[10px] sm:text-xs text-red-600">{emailError}</p>
                    )}
                  </div>
                  <div className="space-y-1.5 sm:space-y-2 min-w-0">
                    <Label htmlFor="phone" className="text-xs sm:text-sm font-medium text-slate-700">Number</Label>
                    <div
                      className={`rounded-lg border px-2.5 py-1 shadow-sm focus-within:ring-2 focus-within:ring-[var(--admin-blue)]/25 focus-within:border-[var(--admin-blue)]/40 ${
                        phoneError ? 'border-red-500' : 'border-[var(--admin-border)]'
                      }`}
                    >
                      <PhoneInput
                        international
                        withCountryCallingCode
                        countryCallingCodeEditable={false}
                        limitMaxLength
                        smartCaret
                        country={phoneCountry || defaultPhoneCountry}
                        defaultCountry={phoneCountry || defaultPhoneCountry}
                        value={phone || undefined}
                        onCountryChange={(nextCountry) => {
                          if (!nextCountry) return;
                          // Flag dropdown owns country. Block the follow-up onChange from
                          // re-applying the previous dial code (stale locked country).
                          ignorePhoneOnChangeCountryRef.current = true;
                          const previous = phoneCountryRef.current;
                          phoneCountryRef.current = nextCountry;
                          setPhoneCountry(nextCountry);
                          setPhone((prev) =>
                            rebuildPhoneForCountry(prev, nextCountry, previous)
                          );
                          setPhoneError(null);
                          // Library may emit onChange in a setTimeout after country change.
                          window.setTimeout(() => {
                            ignorePhoneOnChangeCountryRef.current = false;
                          }, 100);
                        }}
                        onChange={(value) => {
                          if (ignorePhoneOnChangeCountryRef.current) return;
                          const next = applyPhoneFieldChange(
                            value,
                            phoneCountryRef.current || defaultPhoneCountry
                          );
                          phoneCountryRef.current = next.country;
                          setPhone(next.phone);
                          setPhoneCountry(next.country);
                          // Live: only surface "too long"; full country check runs on Save.
                          const liveErr = validateNationalPhoneLength(next.phone, {
                            required: false,
                            country: next.country,
                          });
                          setPhoneError(
                            liveErr && /too long/i.test(liveErr) ? liveErr : null
                          );
                        }}
                        inputComponent={LimitedPhoneInputField}
                        countrySelectProps={{
                          className: 'text-xs sm:text-sm font-medium text-slate-700',
                        }}
                        numberInputProps={{
                          name: 'phone',
                          id: 'phone',
                          className: 'text-xs sm:text-sm h-8 sm:h-9',
                          disabled: !canEditProfile || isSavingBasicInfo,
                          'data-phone-country': phoneCountry || defaultPhoneCountry,
                        }}
                        disabled={!canEditProfile || isSavingBasicInfo}
                      />
                    </div>
                    {phoneError && (
                      <p className="text-[10px] sm:text-xs text-red-600">{phoneError}</p>
                    )}
                    <CurrencyPhoneMismatchNotice phone={phone} phoneCountry={phoneCountry} />
                  </div>
                  <div className="space-y-1.5 sm:space-y-2 min-w-0">
                    <Label htmlFor="location" className="text-xs sm:text-sm font-medium text-slate-700">Location</Label>
                    <Input
                      ref={locationRef}
                      id="location"
                      defaultValue={location}
                      placeholder="123 Main St, City"
                      className="text-xs sm:text-sm h-9 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                      maxLength={FORM_LIMITS.location.max}
                      disabled={!canEditProfile || isSavingBasicInfo}
                    />
                  </div>
                </div>
                <div className="space-y-1.5 sm:space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="about" className="text-xs sm:text-sm font-medium text-slate-700">
                      Main About
                    </Label>
                    <span
                      className={`text-[10px] tabular-nums ${
                        about.length >= MAIN_ABOUT_MAX ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    >
                      {about.length}/{MAIN_ABOUT_MAX}
                    </span>
                  </div>
                  <Textarea
                    id="about"
                    value={about}
                    onChange={(e) => setAbout(e.target.value.slice(0, MAIN_ABOUT_MAX))}
                    placeholder="Full brand story for the About page (max 1000 characters)"
                    className="min-h-[100px] sm:min-h-[120px] whitespace-pre-wrap break-words text-xs sm:text-sm w-full rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                    rows={4}
                    maxLength={MAIN_ABOUT_MAX}
                    disabled={!canEditProfile || isSavingBasicInfo}
                  />
                  <p className="text-[10px] text-slate-400">
                    Shown on the website About section.
                  </p>
                </div>
                <div className="space-y-1.5 sm:space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor="footerAbout"
                      className="text-xs sm:text-sm font-medium text-slate-700"
                    >
                      Footer About
                    </Label>
                    <span
                      className={`text-[10px] tabular-nums ${
                        footerAbout.length >= FOOTER_ABOUT_MAX ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    >
                      {footerAbout.length}/{FOOTER_ABOUT_MAX}
                    </span>
                  </div>
                  <Textarea
                    id="footerAbout"
                    value={footerAbout}
                    onChange={(e) => setFooterAbout(e.target.value.slice(0, FOOTER_ABOUT_MAX))}
                    placeholder="Short blurb for the website footer (max 200 characters)"
                    className="min-h-[64px] whitespace-pre-wrap break-words text-xs sm:text-sm w-full rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                    rows={2}
                    maxLength={FOOTER_ABOUT_MAX}
                    disabled={!canEditProfile || isSavingBasicInfo}
                  />
                  <p className="text-[10px] text-slate-400">
                    Shown in the website footer under the branch name.
                  </p>
                </div>
                <SalonSocialLinksFields
                  links={socialLinks}
                  disabled={!canEditProfile || isSavingBasicInfo}
                  onChange={setSocialLinks}
                />
              </div>
            </fieldset>
          </CardContent>
        </Card>

        {/* Legal & Policies */}
        <Card className={`border-[var(--admin-border)] shadow-sm overflow-hidden ${!canEditProfile ? 'opacity-60' : ''}`}>
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                <Info className="h-4 w-4" />
              </div>
              <div className="space-y-0.5 flex-1 min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Legal &amp; Policies
                </h2>
                <p className="text-xs text-slate-500">
                  Define custom legal policies for this branch. Shown on the website footer.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => void handleSavePolicies()}
                disabled={!canEditProfile || isSavingPolicies}
                size="sm"
                className="h-9 text-xs shrink-0 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              >
                {isSavingPolicies ? 'Saving…' : 'Save Policies'}
              </Button>
            </div>
          </div>
          <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 pt-4">
            <fieldset disabled={!canEditProfile} className="space-y-4 sm:space-y-5 min-w-0 border-0 p-0 m-0">
              <div className="grid grid-cols-1 gap-6">
                <div className="space-y-2">
                  <Label className="text-xs sm:text-sm font-medium text-slate-700">Privacy Policy</Label>
                  <ReactQuill
                    theme="snow"
                    value={privacyPolicy}
                    onChange={setPrivacyPolicy}
                    readOnly={!canEditProfile}
                    className="bg-white rounded-lg border border-[var(--admin-border)] overflow-hidden"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs sm:text-sm font-medium text-slate-700">Terms of Service</Label>
                  <ReactQuill
                    theme="snow"
                    value={termsOfService}
                    onChange={setTermsOfService}
                    readOnly={!canEditProfile}
                    className="bg-white rounded-lg border border-[var(--admin-border)] overflow-hidden"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs sm:text-sm font-medium text-slate-700">Terms of Use</Label>
                  <ReactQuill
                    theme="snow"
                    value={termsOfUse}
                    onChange={setTermsOfUse}
                    readOnly={!canEditProfile}
                    className="bg-white rounded-lg border border-[var(--admin-border)] overflow-hidden"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs sm:text-sm font-medium text-slate-700">Contact Page</Label>
                  <ReactQuill
                    theme="snow"
                    value={contactPage}
                    onChange={setContactPage}
                    readOnly={!canEditProfile}
                    className="bg-white rounded-lg border border-[var(--admin-border)] overflow-hidden"
                  />
                </div>
              </div>
            </fieldset>
          </CardContent>
        </Card>

        <style jsx global>{`
          .PhoneInput {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            width: 100%;
            min-width: 0;
          }
          .PhoneInputCountry {
            display: flex;
            align-items: center;
            align-self: stretch;
            position: relative;
            flex-shrink: 0;
          }
          .PhoneInputInput {
            flex: 1;
            min-width: 0;
            width: 100%;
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
          .ql-editor {
            min-height: 200px;
          }
        `}</style>

        {/* Business Hours | Additional Information Section */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* Business Hours section */}
          <Card className={`border-[var(--admin-border)] shadow-sm overflow-hidden ${!canEditProfile ? 'opacity-60' : ''}`}>
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 flex-shrink-0">
                  <Clock3 className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 flex-1 min-w-0">
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    Business Hours
                  </h2>
                  <p className="text-xs text-slate-500">
                    Configure opening hours for each day of the week.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {hoursHaveUnsavedChanges ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] sm:text-[11px] font-medium text-amber-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" aria-hidden />
                      Unsaved changes
                    </span>
                  ) : null}
                  <Button
                    type="button"
                    onClick={() => void handleSaveBusinessHours()}
                    disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                    size="sm"
                    className={`h-9 text-xs shrink-0 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white ${
                      hoursHaveUnsavedChanges ? 'ring-2 ring-amber-300 ring-offset-1' : ''
                    }`}
                  >
                    {isSavingBusinessHours || applyingHoursImpact ? 'Saving…' : 'Save Hours'}
                  </Button>
                </div>
              </div>
            </div>
            <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 pt-4">
              <fieldset disabled={!canEditProfile} className="space-y-3 sm:space-y-4 min-w-0 border-0 p-0 m-0">

                {hoursImpact ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs sm:text-sm font-semibold text-amber-900">
                          {hoursImpact.appointmentConflicts.length > 0
                            ? 'This change affects schedules and bookings'
                            : hoursImpact.proConflicts.length > 0
                              ? 'This change affects professional schedules'
                              : 'This change will update schedules'}
                        </p>
                        <p className="text-[11px] sm:text-xs text-amber-800 leading-relaxed">
                          {hoursImpact.appointmentConflicts.length > 0
                            ? 'You can still apply it. Review the impact below, choose what to do with affected bookings, then confirm — everything stays on this page.'
                            : 'You can still apply it. Review the schedule impact below, then confirm — no appointments are affected.'}
                        </p>
                      </div>
                    </div>

                    {hoursImpact.newlyOpenedDays && hoursImpact.newlyOpenedDays.length > 0 ? (
                      <div className="rounded-md border border-emerald-200/80 bg-emerald-50/80 p-2.5 sm:p-3 space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-900 flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-emerald-700" />
                          AUTOMATIC SCHEDULE SYNC FOR PROFESSIONALS ({hoursImpact.newlyOpenedDays.length})
                        </p>
                        <p className="text-[12px] text-emerald-800 leading-relaxed">
                          {hoursImpact.newlyOpenedDays.map((d) => `${d.dayLabel} (${formatTime12(d.open)}–${formatTime12(d.close)})`).join(', ')} will be automatically enabled for all salon professionals upon confirm.
                        </p>
                      </div>
                    ) : null}

                    {hoursImpact.proConflicts.length > 0 ? (
                      <div className="rounded-md border border-amber-200/80 bg-white/80 p-2.5 sm:p-3 space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-amber-700" />
                          PROFESSIONAL SCHEDULES ({hoursImpact.proConflicts.length})
                        </p>
                        <ul className="space-y-1 max-h-32 overflow-y-auto pr-1">
                          {hoursImpact.proConflicts.map((pro) => (
                            <li key={pro.professionalId} className="text-[12px] text-slate-700 leading-relaxed break-words">
                              <span className="font-semibold text-slate-900">{pro.professionalName}</span>
                              <span className="text-slate-600">
                                {' — '}
                                {pro.days
                                  .map((d) =>
                                    d.action === 'clear'
                                      ? `${d.dayLabel} removed (${formatTime12(d.currentStart)}–${formatTime12(d.currentEnd)})`
                                      : `${d.dayLabel} ${formatTime12(d.currentStart)}–${formatTime12(d.currentEnd)} → ${formatTime12(d.nextStart!)}–${formatTime12(d.nextEnd!)}`
                                  )
                                  .join('; ')}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="text-[11px] text-slate-500 pt-0.5">
                          On confirm, these schedules are trimmed to the new business hours.
                        </p>
                      </div>
                    ) : null}

                    {hoursImpact.appointmentConflicts.length > 0 ? (
                      <div className="rounded-md border border-amber-200/80 bg-white/80 p-2.5 sm:p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5 text-amber-700" />
                          UPCOMING BOOKINGS OUTSIDE NEW HOURS ({hoursImpact.appointmentConflicts.length})
                        </p>
                        <ul className="space-y-2 max-h-44 overflow-y-auto pr-1 divide-y divide-amber-100/70">
                          {hoursImpact.appointmentConflicts.map((appt) => (
                            <li
                              key={appt.id}
                              className="pt-1.5 first:pt-0 text-[12px] text-slate-700 break-words"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-slate-900">
                                    {appt.customerName}
                                  </span>
                                  {appt.referenceId ? (
                                    <span className="font-mono text-[10px] text-amber-800 bg-amber-100/60 border border-amber-200/60 px-1.5 py-0.5 rounded font-medium">
                                      {appt.referenceId}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-[11px] text-slate-500 font-normal">
                                  {appt.date} · {formatTime12(appt.start)}
                                  {appt.end && appt.end !== appt.start
                                    ? `-${formatTime12(appt.end)}`
                                    : ''}
                                </p>
                                <p className="text-[11px] font-medium text-amber-800">{appt.reason}</p>
                              </div>
                            </li>
                          ))}
                        </ul>

                        <div className="space-y-2 pt-1 border-t border-amber-100/80">
                          <p className="text-[11px] font-semibold text-slate-800">What should happen to these bookings?</p>
                          <label
                            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 cursor-pointer transition ${
                              hoursImpact.appointmentAction === 'keep'
                                ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)]/40'
                                : 'border-[var(--admin-border)] bg-white hover:border-[var(--admin-blue)]/30'
                            }`}
                          >
                            <input
                              type="radio"
                              name="bookingImpactAction"
                              className="mt-0.5 accent-[var(--admin-blue)]"
                              checked={hoursImpact.appointmentAction === 'keep'}
                              onChange={() =>
                                setHoursImpact((prev) =>
                                  prev ? { ...prev, appointmentAction: 'keep' } : prev
                                )
                              }
                            />
                            <span className="text-[12px] text-slate-700 leading-snug">
                              <span className="font-semibold text-slate-900 block">Keep them</span>
                              <span className="text-slate-500 block text-[11px] mt-0.5">
                                Bookings stay as scheduled. Follow up manually if needed.
                              </span>
                            </span>
                          </label>
                          <label
                            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 cursor-pointer transition ${
                              hoursImpact.appointmentAction === 'cancel'
                                ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)]/40'
                                : 'border-[var(--admin-border)] bg-white hover:border-[var(--admin-blue)]/30'
                            }`}
                          >
                            <input
                              type="radio"
                              name="bookingImpactAction"
                              className="mt-0.5 accent-[var(--admin-blue)]"
                              checked={hoursImpact.appointmentAction === 'cancel'}
                              onChange={() =>
                                setHoursImpact((prev) =>
                                  prev ? { ...prev, appointmentAction: 'cancel' } : prev
                                )
                              }
                            />
                            <span className="text-[12px] text-slate-700 leading-snug">
                              <span className="font-semibold text-slate-900 block">Cancel them</span>
                              <span className="text-slate-500 block text-[11px] mt-0.5">
                                Marks these upcoming bookings cancelled. Handle refunds separately if required.
                              </span>
                            </span>
                          </label>
                          <div>
                            <Link
                              href="/dashboard/appointments"
                              className="inline-flex text-[11px] font-medium text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] underline-offset-2 hover:underline"
                            >
                              Open Appointments to review →
                            </Link>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs rounded-lg bg-white hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] text-slate-700 border-[var(--admin-border)] w-full sm:w-auto"
                        onClick={cancelHoursImpact}
                        disabled={applyingHoursImpact}
                      >
                        Cancel change
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs bg-[#b45309] hover:bg-[#92400e] text-white font-medium w-full sm:w-auto"
                        onClick={() => void applyHoursImpact()}
                        disabled={applyingHoursImpact}
                      >
                        {applyingHoursImpact ? 'Applying…' : 'Confirm & apply'}
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2">
                  <div
                    className={`rounded-lg border px-3 py-2.5 sm:px-3.5 sm:py-2.5 transition-colors ${
                      applyAllHasUnsavedChanges
                        ? 'border-amber-300 bg-amber-50/70'
                        : 'border-[var(--admin-blue)]/20 bg-[var(--admin-blue-soft)]/50'
                    }`}
                  >
                    <div className="flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs sm:text-sm font-medium text-slate-800">Apply to all days</p>
                          {applyAllHasUnsavedChanges ? (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-white px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium text-amber-800">
                              Unsaved
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[10px] sm:text-[11px] text-slate-500 leading-snug">
                          Set start and end once — every day below uses the same times.
                          {applyAllHasUnsavedChanges ? ' Save Hours to keep these times.' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 w-full min-[420px]:w-auto min-w-0 min-[420px]:justify-end">
                        <div className="relative flex-1 min-[420px]:w-[120px] min-[420px]:flex-none min-w-0">
                          <Input
                            type="time"
                            value={applyAllHours.open}
                            onChange={(e) => handleApplyAllTimeChange('open', e.target.value)}
                            onBlur={handleApplyAllTimeBlur}
                            className={`h-8 w-full px-2 text-[11px] sm:text-xs font-medium text-slate-700 bg-white focus:border-[var(--admin-blue)] ${
                              applyAllHasUnsavedChanges ? 'border-amber-300' : 'border-slate-200'
                            }`}
                            disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                            aria-label="Apply opening time to all days"
                          />
                        </div>
                        <span className="text-[11px] sm:text-xs text-slate-400 font-medium px-0.5 select-none shrink-0">–</span>
                        <div className="relative flex-1 min-[420px]:w-[120px] min-[420px]:flex-none min-w-0">
                          <Input
                            type="time"
                            value={applyAllHours.close}
                            onChange={(e) => handleApplyAllTimeChange('close', e.target.value)}
                            onBlur={handleApplyAllTimeBlur}
                            className={`h-8 w-full px-2 text-[11px] sm:text-xs font-medium text-slate-700 bg-white focus:border-[var(--admin-blue)] ${
                              applyAllHasUnsavedChanges ? 'border-amber-300' : 'border-slate-200'
                            }`}
                            disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                            aria-label="Apply closing time to all days"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  {[
                    { d: 1, name: 'Monday' },
                    { d: 2, name: 'Tuesday' },
                    { d: 3, name: 'Wednesday' },
                    { d: 4, name: 'Thursday' },
                    { d: 5, name: 'Friday' },
                    { d: 6, name: 'Saturday' },
                    { d: 0, name: 'Sunday' },
                  ].map(({ d, name }) => {
                    const dayHours = businessHours[d] ?? { open: '09:00', close: '17:00', enabled: false };
                    const savedDay = persistedHoursRef.current?.[d];
                    const isOpen = dayHours.enabled;
                    const isDayDirty = Boolean(hoursDirtyByDay[d]);
                    const openDirty = dayOpenTimeDirty(dayHours, savedDay);
                    const closeDirty = dayCloseTimeDirty(dayHours, savedDay);
                    return (
                      <div
                        key={d}
                        className={`rounded-lg border px-3 py-2.5 sm:px-3.5 sm:py-2.5 transition-all ${
                          isDayDirty
                            ? 'border-amber-300 bg-amber-50/50 shadow-[0_1px_2px_rgba(245,158,11,0.08)]'
                            : isOpen
                              ? 'border-[var(--admin-border)] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[var(--admin-blue)]/30'
                              : 'border-slate-100 bg-slate-50/70 text-slate-500'
                        }`}
                      >
                        <div className="flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2">
                          {/* Day Label & Status Toggle */}
                          <div className="flex items-center justify-between min-[420px]:justify-start gap-2.5 min-w-0">
                            <label
                              htmlFor={`day-toggle-${d}`}
                              className="flex items-center gap-2 cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                id={`day-toggle-${d}`}
                                className="h-3.5 w-3.5 rounded cursor-pointer accent-[var(--admin-blue)] flex-shrink-0"
                                checked={isOpen}
                                onChange={(e) => handleDayToggle(d, e.target.checked)}
                                disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                              />
                              <span className={`text-xs sm:text-sm font-medium ${isOpen || isDayDirty ? 'text-slate-800' : 'text-slate-500'}`}>
                                {name}
                              </span>
                            </label>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[9px] sm:text-[10px] font-medium ${
                                isOpen
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                  : 'bg-slate-100 text-slate-500 border border-slate-200'
                              }`}
                            >
                              {isOpen ? 'Open' : 'Closed'}
                            </span>
                            {isDayDirty ? (
                              <span className="inline-flex items-center rounded-full border border-amber-200 bg-white px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium text-amber-800">
                                Changed
                              </span>
                            ) : null}
                          </div>

                          {/* Time pickers or Closed indicator */}
                          {isOpen ? (
                            <div className="flex items-center gap-2 w-full min-[420px]:w-auto min-w-0 min-[420px]:justify-end">
                              <div className="relative flex-1 min-[420px]:w-[120px] min-[420px]:flex-none min-w-0">
                                <Input
                                  type="time"
                                  value={dayHours.open}
                                  onChange={(e) => handleTimeInputChange(d, 'open', e.target.value)}
                                  onBlur={() => handleTimeInputBlur(d)}
                                  className={`h-8 w-full px-2 text-[11px] sm:text-xs font-medium text-slate-700 bg-white focus:border-[var(--admin-blue)] ${
                                    openDirty ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'
                                  }`}
                                  disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                                  aria-label={`${name} opening time`}
                                />
                              </div>
                              <span className="text-[11px] sm:text-xs text-slate-400 font-medium px-0.5 select-none shrink-0">–</span>
                              <div className="relative flex-1 min-[420px]:w-[120px] min-[420px]:flex-none min-w-0">
                                <Input
                                  type="time"
                                  value={dayHours.close}
                                  onChange={(e) => handleTimeInputChange(d, 'close', e.target.value)}
                                  onBlur={() => handleTimeInputBlur(d)}
                                  className={`h-8 w-full px-2 text-[11px] sm:text-xs font-medium text-slate-700 bg-white focus:border-[var(--admin-blue)] ${
                                    closeDirty ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'
                                  }`}
                                  disabled={!canEditProfile || isSavingBusinessHours || applyingHoursImpact}
                                  aria-label={`${name} closing time`}
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] sm:text-xs text-slate-400 italic py-0.5 min-[420px]:py-0 min-[420px]:text-right">
                              Closed all day
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            </CardContent>
          </Card>

          {/* Additional Information Section */}
          {salonId ? (
            <div className={!canEditProfile ? 'opacity-60 pointer-events-none' : undefined}>
              <AdditionalInfoManager
                salonId={salonId}
                initialData={additionalInfo}
                onSave={handleSaveAdditionalInfo}
              />
            </div>
          ) : null}
        </div>
      </div>
    </DashboardLayout>
  );
}


