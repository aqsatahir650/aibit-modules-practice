/**
 * Turn system note tags into admin-readable copy.
 * Raw markers stay in DB; this is display-only.
 */

export type AppointmentNoteDisplayItem = {
  kind: 'system' | 'user';
  title: string;
  detail?: string | null;
};

function shortenPaymentRef(ref: string): string {
  const trimmed = ref.trim();
  if (trimmed.length <= 18) return trimmed;
  return `${trimmed.slice(0, 10)}…${trimmed.slice(-4)}`;
}

function formatTagTimestamp(raw: string | undefined): string | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Accept seconds or milliseconds
  const ms = n < 1e12 ? n * 1000 : n;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export type AppointmentNotesDisplayOptions = {
  /** Sibling / group appointment reference IDs (e.g. APT-…). */
  relatedReferenceIds?: string[] | null;
  /** Current visit reference so we can list the *other* related APT IDs. */
  currentReferenceId?: string | null;
  /**
   * Live Visit N from active/generation siblings (date order).
   * When set, overrides stale [Day N] / [Visit N] tags after reschedule.
   */
  currentVisitNumber?: number | null;
  /** Total visits in the same numbering pool (active or same generation). */
  totalVisits?: number | null;
};

function packageVisitDetail(
  visitNumber: string,
  relatedReferenceIds?: string[] | null,
  currentReferenceId?: string | null
): string {
  const current = String(currentReferenceId || '').trim();
  const refs = Array.from(
    new Set(
      (relatedReferenceIds || [])
        .map((r) => String(r || '').trim())
        .filter(Boolean)
    )
  );
  const others = current ? refs.filter((r) => r !== current) : refs;

  if (others.length > 0) {
    return others.length === 1
      ? `Related appointment: ${others[0]}`
      : `Related appointments: ${others.join(', ')}`;
  }

  // Siblings not resolved yet (or solo tag) — never invent a vague package story.
  if (refs.length > 0) {
    return `Multi-visit booking · this visit ${current || `Visit ${visitNumber}`}`;
  }
  return `Multi-visit booking · Visit ${visitNumber}`;
}

function resolveDisplayVisitNumber(
  taggedNumber: string,
  options?: AppointmentNotesDisplayOptions
): string {
  const live = Number(options?.currentVisitNumber);
  if (Number.isFinite(live) && live >= 1) return String(Math.floor(live));
  return taggedNumber;
}

function multiVisitTitle(
  visitNumber: string,
  options?: AppointmentNotesDisplayOptions
): string {
  const total = Number(options?.totalVisits);
  if (Number.isFinite(total) && total > 1) {
    return `Visit ${visitNumber} of ${Math.floor(total)}`;
  }
  return `Visit ${visitNumber} of multi-visit booking`;
}

function humanizeSystemTag(
  inner: string,
  options?: AppointmentNotesDisplayOptions
): AppointmentNoteDisplayItem | null {
  const trimmed = inner.trim();
  if (!trimmed) return null;

  const dayMatch = trimmed.match(/^Day\s+(\d+)$/i);
  if (dayMatch) {
    const visitNumber = resolveDisplayVisitNumber(dayMatch[1], options);
    return {
      kind: 'system',
      title: multiVisitTitle(visitNumber, options),
      detail: packageVisitDetail(
        visitNumber,
        options?.relatedReferenceIds,
        options?.currentReferenceId
      ),
    };
  }

  const visitMatch = trimmed.match(/^Visit\s+(\d+)$/i);
  if (visitMatch) {
    const visitNumber = resolveDisplayVisitNumber(visitMatch[1], options);
    return {
      kind: 'system',
      title: multiVisitTitle(visitNumber, options),
      detail: packageVisitDetail(
        visitNumber,
        options?.relatedReferenceIds,
        options?.currentReferenceId
      ),
    };
  }

  const colon = trimmed.indexOf(':');
  const key = (colon >= 0 ? trimmed.slice(0, colon) : trimmed).trim().toUpperCase();
  const value = colon >= 0 ? trimmed.slice(colon + 1).trim() : '';

  switch (key) {
    case 'RESCHEDULE_FEE_PAID': {
      const [ts, paymentRef] = value.split(':').map((p) => p.trim());
      const when = formatTagTimestamp(ts);
      const parts: string[] = [];
      if (when) parts.push(when);
      if (paymentRef) parts.push(`Payment ${shortenPaymentRef(paymentRef)}`);
      return {
        kind: 'system',
        title: 'Reschedule fee paid',
        detail: parts.length > 0 ? parts.join(' · ') : 'Customer paid the reschedule fee for this booking',
      };
    }
    case 'RESCHEDULED_FROM':
      return {
        kind: 'system',
        title: 'Rescheduled from a previous appointment',
        detail: 'This is the new booking after the customer rescheduled',
      };
    case 'RESCHEDULED_TO':
      return {
        kind: 'system',
        title: 'Rescheduled to a new appointment',
        detail: 'Customer moved this booking to a different date or time',
      };
    case 'RESCHEDULE_COUNT': {
      const count = Number(value) || 0;
      return {
        kind: 'system',
        title:
          count <= 0
            ? 'Reschedule history'
            : count === 1
              ? 'Rescheduled once'
              : `Rescheduled ${count} times`,
        detail: null,
      };
    }
    case 'RESCHEDULED_BY': {
      const who = value.trim().toLowerCase();
      if (who === 'admin') {
        return {
          kind: 'system',
          title: 'Rescheduled by Admin',
          detail: 'Salon staff moved this booking to a new date or time',
        };
      }
      if (who === 'customer') {
        return {
          kind: 'system',
          title: 'Rescheduled by Customer',
          detail: 'Customer moved this booking to a new date or time',
        };
      }
      return {
        kind: 'system',
        title: 'Rescheduled',
        detail: value || null,
      };
    }
    case 'CLOSED_FOR_RESCHEDULE':
      return {
        kind: 'system',
        title: 'Closed for reschedule',
        detail: 'This visit was replaced by a new appointment',
      };
    default: {
      // Unknown [TAG:value] — still readable, never dump raw UUIDs/payment ids alone
      const niceKey = key
        .toLowerCase()
        .split('_')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      const looksLikeId =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ||
        /^pi_[a-zA-Z0-9]+$/i.test(value) ||
        /^\d{10,}$/.test(value);
      return {
        kind: 'system',
        title: niceKey || 'System note',
        detail: value ? (looksLikeId ? shortenPaymentRef(value) : value) : null,
      };
    }
  }
}

/**
 * Parse appointment.notes into display rows for admins.
 * System tags become readable lines; remaining free text is kept as user notes.
 */
export function formatAppointmentNotesForDisplay(
  notes: string | null | undefined,
  options?: AppointmentNotesDisplayOptions
): AppointmentNoteDisplayItem[] {
  if (!notes || typeof notes !== 'string') return [];
  const raw = notes.replace(/\r\n/g, '\n').trim();
  if (!raw) return [];

  const items: AppointmentNoteDisplayItem[] = [];
  const tagRe = /\[([^\]]+)\]/g;
  let match: RegExpExecArray | null;
  const consumedRanges: Array<{ start: number; end: number }> = [];

  while ((match = tagRe.exec(raw)) !== null) {
    const item = humanizeSystemTag(match[1], options);
    if (item) items.push(item);
    consumedRanges.push({ start: match.index, end: match.index + match[0].length });
  }

  // Rebuild free-text with tags removed
  let freeText = raw;
  for (let i = consumedRanges.length - 1; i >= 0; i -= 1) {
    const { start, end } = consumedRanges[i];
    freeText = freeText.slice(0, start) + freeText.slice(end);
  }
  freeText = freeText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();

  if (freeText) {
    items.push({
      kind: 'user',
      title: freeText,
      detail: null,
    });
  }

  return items;
}

export function appointmentNotesHaveDisplayContent(notes: string | null | undefined): boolean {
  return formatAppointmentNotesForDisplay(notes).length > 0;
}

/** True when Notes are worth showing (user text, or system lines with real detail). */
export function appointmentNotesAreDescriptive(
  items: AppointmentNoteDisplayItem[] | null | undefined
): boolean {
  if (!items?.length) return false;
  return items.some((item) => {
    if (item.kind === 'user') {
      return Boolean(String(item.title || '').trim());
    }
    const title = String(item.title || '').trim();
    const detail = String(item.detail || '').trim();
    // Day/Visit markers alone (no related APT ids yet) are not descriptive enough.
    if (/^Visit \d+ of (?:\d+|multi-visit booking)$/i.test(title)) {
      return /Related appointment/i.test(detail);
    }
    return Boolean(title);
  });
}
