/**
 * Shared character / range limits for Admin Dashboard forms.
 * Keep UI maxLength and submit checks aligned with these constants.
 */

export const FORM_LIMITS = {
  // Identity / contact
  name: { min: 2, max: 80 },
  personName: { min: 1, max: 40 },
  professionalName: { min: 2, max: 60 },
  role: { min: 2, max: 40 },
  city: { min: 2, max: 60 },
  address: { min: 5, max: 200 },
  location: { min: 0, max: 200 },
  email: { max: 254 },
  password: { min: 10, max: 16 },

  // Long text
  bio: { min: 20, max: 100 },
  about: { min: 1, max: 1000 },
  footerAbout: { max: 200 },
  branchAbout: { min: 1, max: 1000 },
  /** Service description: up to 3 bullet points, 25 chars each (stored as newline-separated). */
  serviceDescription: { max: 77 },
  serviceDescriptionPoint: { max: 25 },
  serviceDescriptionPoints: { max: 3 },
  categoryDescription: { max: 200 },
  categoryName: { min: 2, max: 50 },
  serviceName: { min: 2, max: 80 },
  appointmentNotes: { max: 500 },
  cancelReason: { max: 500 },
  missedNote: { max: 300 },
  scheduleReason: { max: 500 },
  messageSubject: { min: 5, max: 80 },
  messageBody: { min: 10, max: 600 },
  promotionName: { min: 2, max: 80 },
  themeName: { min: 1, max: 100 },
  caption: { max: 120 },
  promoCode: { min: 3, max: 20 },

  // Offers (homepage layout — keep in sync with offers page)
  campaignTitle: { max: 34 },
  campaignSubtitle: { max: 71 },
  campaignCta: { max: 20 },
  offerTitle: { max: 40 },
  offerSubtitle: { max: 100 },

  // Numbers
  durationMinutes: { min: 30, max: 480 },
  price: { min: 0.01, max: 999_999.99 },
  feePercent: { min: 0, max: 100 },
  cutoffHours: { min: 0, max: 168 },
  maxReschedules: { min: 1, max: 20 },
  packageVisits: { min: 1, max: 50 },
  discountPercent: { min: 0, max: 100 },
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function clampText(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

export function textLengthError(
  value: string,
  opts: { required?: boolean; min?: number; max: number; label: string }
): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return opts.required ? `${opts.label} is required` : undefined;
  }
  if (opts.min != null && trimmed.length < opts.min) {
    return `${opts.label} must be at least ${opts.min} characters`;
  }
  if (trimmed.length > opts.max) {
    return `${opts.label} must be ${opts.max} characters or fewer`;
  }
  return undefined;
}

export function isValidEmailAddress(value: string): boolean {
  const email = value.trim();
  if (!email || email.length > FORM_LIMITS.email.max || email.includes('..')) return false;
  return EMAIL_RE.test(email);
}

export function emailError(
  value: string,
  opts: { required?: boolean; label?: string } = {}
): string | undefined {
  const label = opts.label || 'Email';
  const trimmed = value.trim();
  if (!trimmed) return opts.required ? `${label} is required` : undefined;
  if (!isValidEmailAddress(trimmed)) return `Enter a valid ${label.toLowerCase()}`;
  return undefined;
}

export function passwordError(
  value: string,
  opts: { required?: boolean; label?: string } = {}
): string | undefined {
  const label = opts.label || 'Password';
  if (!value) return opts.required !== false ? `${label} is required` : undefined;
  if (value.length < FORM_LIMITS.password.min) {
    return `Password must be at least ${FORM_LIMITS.password.min} characters`;
  }
  if (value.length > FORM_LIMITS.password.max) {
    return `Password must not exceed ${FORM_LIMITS.password.max} characters`;
  }
  return undefined;
}

/** Letters, spaces, and common name punctuation — no digits. */
export function lettersNameError(
  value: string,
  opts: { required?: boolean; min?: number; max: number; label: string }
): string | undefined {
  const lengthErr = textLengthError(value, opts);
  if (lengthErr) return lengthErr;
  if (/[0-9]/.test(value.trim())) {
    return `${opts.label} cannot contain numbers`;
  }
  return undefined;
}

export function numberRangeError(
  value: number | null | undefined,
  opts: { required?: boolean; min: number; max: number; label: string; integer?: boolean }
): string | undefined {
  if (value == null || Number.isNaN(value)) {
    return opts.required ? `${opts.label} is required` : undefined;
  }
  if (opts.integer && !Number.isInteger(value)) {
    return `${opts.label} must be a whole number`;
  }
  if (value < opts.min || value > opts.max) {
    return `${opts.label} must be between ${opts.min} and ${opts.max}`;
  }
  return undefined;
}

const SERVICE_DESC_POINT_MAX = FORM_LIMITS.serviceDescriptionPoint.max;
const SERVICE_DESC_POINTS_MAX = FORM_LIMITS.serviceDescriptionPoints.max;

/** Split a stored service description into up to 3 bullet strings (padded to length 3). */
export function parseServiceDescriptionPoints(
  raw: string | null | undefined
): [string, string, string] {
  const empty: [string, string, string] = ['', '', ''];
  if (!raw?.trim()) return empty;
  let parts = raw
    .split(/\n+/)
    .flatMap((line) => line.split(/\s*[•·]\s+/))
    .map((line) => line.replace(/^[\s•·\-*]+/, '').trim())
    .filter(Boolean);
  if (parts.length === 1 && parts[0].length > SERVICE_DESC_POINT_MAX) {
    const sentences = parts[0]
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    parts = sentences.length > 1 ? sentences : [parts[0]];
  }
  parts = parts.slice(0, SERVICE_DESC_POINTS_MAX).map((line) => clampText(line, SERVICE_DESC_POINT_MAX));
  return [parts[0] || '', parts[1] || '', parts[2] || ''];
}

/** Join non-empty bullet points for DB storage (newline-separated, max 3 × 25). */
export function serializeServiceDescriptionPoints(
  points: Array<string | null | undefined>
): string | null {
  const cleaned = points
    .map((p) => clampText(String(p || '').trim(), SERVICE_DESC_POINT_MAX))
    .filter(Boolean)
    .slice(0, SERVICE_DESC_POINTS_MAX);
  return cleaned.length ? cleaned.join('\n') : null;
}

export function serviceDescriptionPointsError(
  points: Array<string | null | undefined>
): string | undefined {
  for (let i = 0; i < points.length; i++) {
    const p = String(points[i] || '').trim();
    if (p.length > SERVICE_DESC_POINT_MAX) {
      return `Bullet ${i + 1} must be ${SERVICE_DESC_POINT_MAX} characters or fewer`;
    }
  }
  const filled = points.map((p) => String(p || '').trim()).filter(Boolean);
  if (filled.length > SERVICE_DESC_POINTS_MAX) {
    return `Description allows at most ${SERVICE_DESC_POINTS_MAX} bullet points`;
  }
  return undefined;
}
