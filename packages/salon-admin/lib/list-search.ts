/** Shared client-side search for appointment / payment list tables. */

export function normalizeSearchQuery(term: string): string {
  return term.trim().replace(/\s+/g, ' ').toLowerCase();
}

function compactAlphanumeric(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function parseAppointmentDate(dateValue: string | null | undefined): Date | null {
  if (!dateValue) return null;
  const raw = String(dateValue).trim();
  if (!raw) return null;
  // Prefer date-only to avoid timezone shifting the calendar day
  const isoDay = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    const [y, m, d] = isoDay.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function resolveMonthToken(token: string): number | null {
  const key = token.toLowerCase().replace(/\./g, '');
  if (key in MONTH_NAME_TO_INDEX) return MONTH_NAME_TO_INDEX[key];
  // Prefix match: "sep" → september. Require ≥3 chars so "de" doesn't steal
  // service searches that should match "Deep Conditioning…".
  if (key.length < 3) return null;
  const hit = Object.keys(MONTH_NAME_TO_INDEX).find(
    (name) => name.length >= 3 && (name.startsWith(key) || key.startsWith(name))
  );
  return hit ? MONTH_NAME_TO_INDEX[hit] : null;
}

/**
 * Match appointment_date against flexible date queries:
 * - Month: "Sep", "September"
 * - Day: "10"
 * - Year: "2026" (or "26")
 * - d/m/y: "10/09/2026", "10-09-26", "10.09.2026"
 * - Combos: "Sep 10", "10 Sep 2026", "Sep 2026"
 */
export function matchesAppointmentDate(
  dateValue: string | null | undefined,
  query: string
): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  const date = parseAppointmentDate(dateValue);
  if (!date) return false;

  const year = date.getFullYear();
  const month = date.getMonth(); // 0-11
  const day = date.getDate();
  const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const year2 = String(year).slice(-2);

  // ISO / compact numeric fragments (2026-09-10, 20260910)
  const compactIso = compactAlphanumeric(iso);
  const compactQ = compactAlphanumeric(q);
  if (iso.includes(q.replace(/\//g, '-').replace(/\./g, '-'))) return true;
  if (compactQ.length >= 4 && compactIso.includes(compactQ)) return true;

  // d/m/y or d-m-y or d.m.y
  const slashMatch = q.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    // Prefer d/m/y as requested
    if (day === a && month + 1 === b && year === y) return true;
    // Also accept m/d/y when first part cannot be a day-first month (>12)
    if (a > 12 && day === b && month + 1 === a && year === y) return true;
    return false;
  }

  // Year only
  if (/^\d{4}$/.test(q)) return year === Number(q);

  // Day only (1–31) or 2-digit year
  if (/^\d{1,2}$/.test(q)) {
    const n = Number(q);
    if (n >= 1 && n <= 31 && day === n) return true;
    if (q.length === 2 && year2 === q) return true;
    return false;
  }

  // Month name only
  const monthOnly = resolveMonthToken(q);
  if (monthOnly !== null && !/\d/.test(q)) {
    return month === monthOnly;
  }

  // Token combos: "sep 10", "10 sep", "sep 2026", "sep 10 2026", "10 september 2026"
  const tokens = q.split(/[\s,]+/).filter(Boolean);
  if (tokens.length >= 1) {
    let wantMonth: number | null = null;
    let wantDay: number | null = null;
    let wantYear: number | null = null;
    let matchedAnyDateToken = false;

    for (const token of tokens) {
      const m = resolveMonthToken(token);
      if (m !== null) {
        wantMonth = m;
        matchedAnyDateToken = true;
        continue;
      }
      if (/^\d{4}$/.test(token)) {
        wantYear = Number(token);
        matchedAnyDateToken = true;
        continue;
      }
      if (/^\d{1,2}$/.test(token)) {
        const n = Number(token);
        if (n >= 1 && n <= 31) {
          if (wantDay === null) {
            wantDay = n;
            matchedAnyDateToken = true;
          } else if (token.length === 2 && wantYear === null) {
            wantYear = 2000 + n;
            matchedAnyDateToken = true;
          }
        }
        continue;
      }
      // Unknown token — not a pure date query
      return false;
    }

    if (!matchedAnyDateToken) return false;
    if (wantMonth !== null && month !== wantMonth) return false;
    if (wantDay !== null && day !== wantDay) return false;
    if (wantYear !== null && year !== wantYear) return false;
    return true;
  }

  return false;
}

/**
 * Flexible reference matching for IDs like APT-202611-0018 / PAY-26-09-1877.
 *
 * Digit/serial queries ("0018", "2026110018") match segment boundaries only —
 * never a glue substring across YYYYMM + serial (so "0018" does not hit
 * APT-202610-0182 via "...6100182...").
 *
 * Full / hyphenated forms still match: "apt-202611-0018", "202611-0018", "26090905".
 */
export function matchesReferenceId(
  referenceId: string | null | undefined,
  query: string
): boolean {
  if (!referenceId) return false;
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  const raw = String(referenceId).trim().toLowerCase();
  if (!raw) return false;

  // Hyphenated / spaced form: "202611-0018", "apt-202611-0018"
  if (raw.includes(q)) return true;

  const compactRaw = compactAlphanumeric(raw);
  const compactQ = compactAlphanumeric(q);
  if (!compactQ) return false;
  if (compactRaw === compactQ) return true;

  const segments = raw.split(/[-_/\s.]+/).filter(Boolean);
  const numericSegments = segments.filter((seg) => /^\d+$/.test(seg));
  const lastSerial =
    numericSegments.length > 0
      ? numericSegments[numericSegments.length - 1]
      : segments[segments.length - 1] || '';
  const queryIsDigitsOnly = /^\d+$/.test(compactQ);

  // Digit queries: align to serial / numeric segment boundaries only.
  if (queryIsDigitsOnly) {
    if (
      lastSerial === compactQ ||
      lastSerial.startsWith(compactQ) ||
      lastSerial.endsWith(compactQ)
    ) {
      return true;
    }
    // Exact year/month token (e.g. "202611"), not a cross-segment slice
    if (numericSegments.some((seg) => seg === compactQ)) return true;

    // Trailing block built from whole segments: "0018", "2026110018", "26090905"
    if (compactRaw.endsWith(compactQ) && numericSegments.length > 0) {
      let suffix = '';
      for (let i = numericSegments.length - 1; i >= 0; i -= 1) {
        suffix = numericSegments[i] + suffix;
        if (suffix === compactQ) return true;
        if (suffix.length >= compactQ.length) break;
      }
    }
    return false;
  }

  // Prefixed / mixed queries (apt…, pay…, cust…): keep compact + segment flexibility
  if (compactRaw.includes(compactQ)) return true;
  return segments.some(
    (seg) =>
      seg === compactQ ||
      seg.startsWith(compactQ) ||
      seg.endsWith(compactQ) ||
      (compactQ.length >= 3 && seg.includes(compactQ))
  );
}

export function matchesUuidPrefix(
  id: string | null | undefined,
  query: string
): boolean {
  if (!id) return false;
  const q = compactAlphanumeric(query);
  if (!q) return true;
  return compactAlphanumeric(id).startsWith(q) || compactAlphanumeric(id).includes(q);
}

/**
 * First name, last name, or full name.
 * Multi-word queries require every token to appear somewhere in the name.
 */
export function matchesPersonName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  query: string,
  extraNames: Array<string | null | undefined> = []
): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  const first = (firstName || '').trim().toLowerCase();
  const last = (lastName || '').trim().toLowerCase();
  const extras = extraNames
    .map((n) => (n || '').trim().toLowerCase())
    .filter(Boolean);
  const full = [first, last, ...extras].filter(Boolean).join(' ').replace(/\s+/g, ' ');
  if (!full) return false;

  if (full.includes(q) || first.includes(q) || last.includes(q)) return true;
  if (extras.some((n) => n.includes(q))) return true;

  const tokens = q.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    return tokens.every(
      (token) =>
        full.includes(token) ||
        first.includes(token) ||
        last.includes(token) ||
        extras.some((n) => n.includes(token))
    );
  }

  return false;
}

function readWalkinContact(appointment: any): {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
} | null {
  const contact = appointment?.walkin_contact;
  if (!contact) return null;
  if (typeof contact === 'string') {
    try {
      return JSON.parse(contact);
    } catch {
      return null;
    }
  }
  return contact;
}

function readServicesArray(services: unknown): any[] {
  if (Array.isArray(services)) return services;
  if (typeof services === 'string') {
    try {
      return readServicesArray(JSON.parse(services));
    } catch {
      return [];
    }
  }
  if (services && typeof services === 'object' && Array.isArray((services as any).items)) {
    return (services as any).items;
  }
  return [];
}

function pushHaystack(haystack: string[], value: unknown) {
  if (value == null) return;
  const text = String(value).trim().toLowerCase();
  if (text) haystack.push(text);
}

/** Flatten visible appointment columns into searchable text blobs. */
function collectAppointmentSearchTexts(appointment: AppointmentSearchable): string[] {
  const texts: string[] = [];

  // Services column (+ professional names shown as "Service — Pro")
  const services = readServicesArray(appointment.services);
  for (const service of services) {
    pushHaystack(texts, service?.service_name || service?.name || service?.title);
    pushHaystack(texts, service?.professional_name);
    pushHaystack(texts, service?.selectedProfessional?.name);
    pushHaystack(texts, service?.finalizedProfessional?.name);
    pushHaystack(texts, service?.professional?.name);
    pushHaystack(texts, service?.assigned_professional_name);
    pushHaystack(texts, service?.staff_name);
    pushHaystack(texts, service?.category_name);
    pushHaystack(texts, service?.category);
  }

  // Appointment-level professional / package labels
  pushHaystack(texts, appointment.professional_name);
  const proData =
    typeof appointment.professional_data === 'string'
      ? (() => {
          try {
            return JSON.parse(appointment.professional_data);
          } catch {
            return null;
          }
        })()
      : appointment.professional_data;
  if (proData && typeof proData === 'object') {
    pushHaystack(texts, proData.primary?.name);
    pushHaystack(texts, proData.original?.name);
    if (Array.isArray(proData.professionals)) {
      for (const pro of proData.professionals) {
        pushHaystack(texts, pro?.name);
      }
    }
  }

  const deal = appointment.deal || appointment.offer || null;
  pushHaystack(texts, deal?.title || deal?.name);
  pushHaystack(texts, appointment.offer_title);
  pushHaystack(texts, appointment.package_title);

  // Appointment status column
  const status = String(appointment.status || '').toLowerCase().trim();
  pushHaystack(texts, status);
  if (status === 'no_show') pushHaystack(texts, 'missed');
  if (status === 'missed') pushHaystack(texts, 'no_show');

  // Payment status / method column
  pushHaystack(texts, appointment.payment_status);
  pushHaystack(texts, appointment.payment_method);
  pushHaystack(texts, appointment.paymentMethod);

  // Amount column (raw + digit-only so "24500" matches 24500.00)
  if (appointment.total_amount != null && appointment.total_amount !== '') {
    const amount = String(appointment.total_amount);
    pushHaystack(texts, amount);
    pushHaystack(texts, amount.replace(/,/g, ''));
  }

  // Time portion of Date & Time column
  pushHaystack(texts, appointment.appointment_time);
  pushHaystack(texts, appointment.start_time);
  pushHaystack(texts, appointment.end_time);

  return texts;
}

function haystackIncludesQuery(texts: string[], query: string): boolean {
  if (!query) return true;
  if (texts.some((text) => text.includes(query))) return true;

  const compactQ = compactAlphanumeric(query);
  if (compactQ.length >= 3) {
    if (texts.some((text) => compactAlphanumeric(text).includes(compactQ))) return true;
  }

  const tokens = query.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    return tokens.every((token) =>
      texts.some(
        (text) =>
          text.includes(token) ||
          (compactAlphanumeric(token).length >= 3 &&
            compactAlphanumeric(text).includes(compactAlphanumeric(token)))
      )
    );
  }

  return false;
}

export type AppointmentSearchable = {
  id: string;
  reference_id?: string | null;
  payment_reference_id?: string | null;
  main_reference_id?: string | null;
  main_booking?: { reference_id?: string | null } | null;
  appointment_date?: string | null;
  profiles?: {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
  } | null;
  walkin_contact?: unknown;
  [key: string]: any;
};

export function appointmentMatchesSearch(
  appointment: AppointmentSearchable,
  query: string,
  displayName?: string | null
): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  if (matchesReferenceId(appointment.reference_id, q)) return true;
  if (matchesReferenceId(appointment.payment_reference_id, q)) return true;
  // Parent booking id (SING-… / BUN-…)
  if (matchesReferenceId(appointment.main_reference_id ?? appointment.main_booking?.reference_id, q)) {
    return true;
  }
  if (matchesUuidPrefix(appointment.id, q)) return true;
  if (matchesAppointmentDate(appointment.appointment_date, q)) return true;

  const profile = appointment.profiles;
  const walkin = readWalkinContact(appointment);
  const display = (displayName || '').trim();
  const displayParts = display ? display.split(/\s+/) : [];
  const displayFirst = displayParts[0] || '';
  const displayLast = displayParts.slice(1).join(' ') || '';

  if (
    matchesPersonName(profile?.first_name, profile?.last_name, q, [
      display,
      displayFirst,
      displayLast,
      walkin?.first_name,
      walkin?.last_name,
      `${walkin?.first_name || ''} ${walkin?.last_name || ''}`.trim(),
    ])
  ) {
    return true;
  }

  const email = (profile?.email || walkin?.email || '').toLowerCase();
  if (email && email.includes(q)) return true;

  const phone = String(walkin?.phone || '').toLowerCase();
  if (phone && (phone.includes(q) || compactAlphanumeric(phone).includes(compactAlphanumeric(q)))) {
    return true;
  }

  // Services, professionals, statuses, amount, times, package titles
  if (haystackIncludesQuery(collectAppointmentSearchTexts(appointment), q)) return true;

  return false;
}

/** Phone match: raw substring or digit-only (ignores spaces, +, dashes). */
export function matchesPhone(phone: string | null | undefined, query: string): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;
  if (!phone) return false;

  const raw = String(phone).toLowerCase();
  if (raw.includes(q)) return true;

  const digitsPhone = raw.replace(/\D/g, '');
  const digitsQ = q.replace(/\D/g, '');
  if (digitsQ.length >= 3 && digitsPhone.includes(digitsQ)) return true;

  const compactQ = compactAlphanumeric(q);
  return Boolean(compactQ && compactAlphanumeric(raw).includes(compactQ));
}

export type CustomerSearchable = {
  id: string;
  reference_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  _displayFirstName?: string | null;
  _displayLastName?: string | null;
};

/** Smart customer search: name, CUST id, email, phone. */
export function customerMatchesSearch(
  customer: CustomerSearchable,
  query: string
): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  if (matchesReferenceId(customer.reference_id, q)) return true;
  if (matchesUuidPrefix(customer.id, q)) return true;

  const first = customer.first_name || customer._displayFirstName || '';
  const last = customer.last_name || customer._displayLastName || '';
  if (
    matchesPersonName(first, last, q, [
      customer._displayFirstName,
      customer._displayLastName,
      `${customer._displayFirstName || ''} ${customer._displayLastName || ''}`.trim(),
    ])
  ) {
    return true;
  }

  const email = (customer.email || '').toLowerCase();
  if (email && email.includes(q)) return true;

  if (matchesPhone(customer.mobile, q)) return true;

  return false;
}

/**
 * Detect when the user is clearly searching a payment vs appointment id.
 * - "PAY-…" / "pay202611…" → payment id only
 * - "APT-…" / "apt202611…" → appointment id only
 * - bare serials / names / dates → general payment-row search
 */
export function classifyPaymentIdQuery(query: string): 'pay' | 'apt' | 'any' {
  const raw = String(query || '').trim().toLowerCase();
  if (!raw) return 'any';
  const compact = raw.replace(/[\s_-]+/g, '');
  if (/^pay[-_]?\d/.test(compact) || /^pay[-_]\d/.test(raw)) return 'pay';
  if (/^apt[-_]?\d/.test(compact) || /^apt[-_]\d/.test(raw)) return 'apt';
  return 'any';
}

export function paymentMatchesSearch(
  appointment: AppointmentSearchable,
  query: string,
  displayName?: string | null
): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;

  const kind = classifyPaymentIdQuery(query);
  // Explicit PAY-… → payment reference only (do not confuse with APT serials).
  if (kind === 'pay') {
    return matchesReferenceId(appointment.payment_reference_id, q);
  }
  // Explicit APT-… → appointment reference only.
  if (kind === 'apt') {
    return matchesReferenceId(appointment.reference_id, q);
  }

  // General search: appointment + payment refs, customer, services, etc.
  return appointmentMatchesSearch(appointment, query, displayName);
}
