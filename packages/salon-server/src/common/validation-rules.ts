import { z } from "zod";
import {
  ALLOWED_GENDERS,
  DOB_MIN_AGE_YEARS,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../config/constants.js";
import { errors } from "./errors/app-error.js";

export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
export const PASSWORD_TOO_LONG_MESSAGE = `Password must not exceed ${MAX_PASSWORD_LENGTH} characters`;

/** Zod schema for new passwords (register / reset / change). Do not use for login. */
export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, { message: PASSWORD_TOO_SHORT_MESSAGE })
  .max(MAX_PASSWORD_LENGTH, { message: PASSWORD_TOO_LONG_MESSAGE });

const KNOWN_PHONE_LIMITS: Record<string, { min: number; max: number }> = {
  PK: { min: 10, max: 10 },
  US: { min: 10, max: 10 },
  GB: { min: 10, max: 11 },
  UK: { min: 10, max: 11 },
  IN: { min: 10, max: 10 },
  AU: { min: 9, max: 9 },
  AE: { min: 9, max: 9 },
  SA: { min: 9, max: 9 },
};

/** ISO 3166-1 alpha-2 → calling-code digits (Admin sends "PK", mobile may be "+9233…"). */
const ISO_TO_DIAL: Record<string, string> = {
  PK: "92",
  US: "1",
  CA: "1",
  GB: "44",
  UK: "44",
  IN: "91",
  AU: "61",
  AE: "971",
  SA: "966",
};

const NAME_RE = /^[A-Za-z][A-Za-z\s'-]{0,48}[A-Za-z]?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function assertPassword(password: string): void {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw errors.validation(PASSWORD_TOO_SHORT_MESSAGE);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw errors.validation(PASSWORD_TOO_LONG_MESSAGE);
  }
}

export function assertName(name: string | null | undefined, label = "Name"): void {
  const value = String(name || "").trim();
  if (!value) throw errors.validation(`${label} is required`);
  if (value.length < 2 || value.length > 50) {
    throw errors.validation(`${label} must be 2–50 characters`);
  }
  if (!NAME_RE.test(value) || / {2,}/.test(value)) {
    throw errors.validation(`${label} may only contain letters, spaces, hyphens, and apostrophes`);
  }
}

export function assertEmail(email: string | null | undefined): string {
  const value = String(email || "").trim().toLowerCase();
  if (!value) throw errors.validation("Email is required");
  if (value.length > 100) throw errors.validation("Email must be at most 100 characters");
  if (!EMAIL_RE.test(value)) throw errors.validation("Invalid email format");
  return value;
}

export function assertDob(dateOfBirth: string | null | undefined, required = false): void {
  if (!dateOfBirth) {
    if (required) throw errors.validation("Date of birth is required");
    return;
  }
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) throw errors.validation("Invalid date of birth");
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dobDay = new Date(dob.getFullYear(), dob.getMonth(), dob.getDate());
  if (dobDay.getTime() > today.getTime()) {
    throw errors.validation("Date of birth cannot be in the future");
  }
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1;
  if (DOB_MIN_AGE_YEARS > 0 && age < DOB_MIN_AGE_YEARS) {
    throw errors.validation(`You must be at least ${DOB_MIN_AGE_YEARS} years old`);
  }
  if (age > 150) throw errors.validation("Invalid date of birth");
}

export function assertGender(gender: string | null | undefined, required = false): string | null {
  if (!gender) {
    if (required) throw errors.validation("Gender is required");
    return null;
  }
  const raw = String(gender).trim().toLowerCase().replace(/\s+/g, "_");
  const aliases: Record<string, string> = {
    female: "female",
    male: "male",
    other: "other",
    prefer_not_to_say: "prefer_not_to_say",
    "prefer not to say": "prefer_not_to_say",
  };
  const value = aliases[raw] || aliases[String(gender).trim().toLowerCase()] || raw;
  if (!(ALLOWED_GENDERS as readonly string[]).includes(value)) {
    throw errors.validation("Invalid gender");
  }
  return value;
}

/** Map dial code (+92) or ISO (PK) to known national length limits. */
function phoneLimitsForCountry(countryCode?: string | null): { min: number; max: number } | null {
  const raw = String(countryCode || "").trim().toUpperCase();
  if (!raw) return null;
  if (KNOWN_PHONE_LIMITS[raw]) return KNOWN_PHONE_LIMITS[raw];
  const dial = dialDigitsFromCountryCode(countryCode);
  if (dial === "92") return KNOWN_PHONE_LIMITS.PK;
  if (dial === "1") return KNOWN_PHONE_LIMITS.US;
  if (dial === "44") return KNOWN_PHONE_LIMITS.GB;
  if (dial === "91") return KNOWN_PHONE_LIMITS.IN;
  if (dial === "61") return KNOWN_PHONE_LIMITS.AU;
  if (dial === "971") return KNOWN_PHONE_LIMITS.AE;
  if (dial === "966") return KNOWN_PHONE_LIMITS.SA;
  return null;
}

/** Resolve "PK" / "+92" / "92" → dial digits used to strip E.164 prefixes. */
export function dialDigitsFromCountryCode(countryCode?: string | null): string {
  const raw = String(countryCode || "").trim().toUpperCase();
  if (!raw) return "";
  if (ISO_TO_DIAL[raw]) return ISO_TO_DIAL[raw];
  return raw.replace(/\D/g, "");
}

/**
 * True when two stored phones are the same identity.
 * Compares national digits; when both have a dial code, dial must match too
 * ("+92" / "PK" / "92" normalize to the same dial).
 */
export function isSamePhoneIdentity(
  mobileA: string | null | undefined,
  countryA: string | null | undefined,
  mobileB: string | null | undefined,
  countryB: string | null | undefined,
): boolean {
  const a = String(mobileA || "").replace(/\D/g, "");
  const b = String(mobileB || "").replace(/\D/g, "");
  if (!a || !b || a !== b) return false;
  const dialA = dialDigitsFromCountryCode(countryA);
  const dialB = dialDigitsFromCountryCode(countryB);
  // If either side lacks dial, national match is enough for conflict detection.
  if (!dialA || !dialB) return true;
  return dialA === dialB;
}

/**
 * Stable unique phone identity for DB constraint + lookups.
 * Example: mobile 3361400373 + country +92/PK → "923361400373".
 */
export function phoneUniqueKey(
  mobile: string | null | undefined,
  countryCode?: string | null,
): string | null {
  const digits = String(mobile || "").replace(/\D/g, "");
  if (!digits) return null;
  const dial = dialDigitsFromCountryCode(countryCode);
  return dial ? `${dial}${digits}` : digits;
}

/** Strip dial/trunk prefixes and return national digits; validate against country map. */
export function normalizeAndAssertPhone(
  nationalDigits: string | null | undefined,
  countryCode?: string | null,
  required = false,
): string | null {
  if (!nationalDigits) {
    if (required) throw errors.validation("Mobile number is required");
    return null;
  }
  let digits = String(nationalDigits).replace(/\D/g, "");
  const dial = dialDigitsFromCountryCode(countryCode);
  const mapped = phoneLimitsForCountry(countryCode);

  // Accept full E.164 (e.g. 923320000125) or national (3320000125)
  if (dial) {
    const with00 = `00${dial}`;
    if (digits.startsWith(with00)) {
      digits = digits.slice(with00.length);
    } else if (digits.startsWith(dial) && (!mapped || digits.length > mapped.max)) {
      digits = digits.slice(dial.length);
    }
  }

  // Trunk-0 strip for local numbers starting with 0 (e.g. 0332…)
  if (digits.startsWith("0")) digits = digits.replace(/^0+/, "");

  if (digits.length < 7 || digits.length > 15) {
    throw errors.validation("Invalid phone number length");
  }
  if (mapped && (digits.length < mapped.min || digits.length > mapped.max)) {
    throw errors.validation(
      mapped.min === mapped.max
        ? `Phone number must be ${mapped.min} digits`
        : `Phone number must be ${mapped.min}-${mapped.max} digits`,
    );
  }
  return digits;
}

export function assertPhone(nationalDigits: string | null | undefined, countryCode?: string | null): void {
  normalizeAndAssertPhone(nationalDigits, countryCode, false);
}

export function assertOtpCode(code: string | null | undefined): void {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length < 6) throw errors.validation("Verification code must be at least 6 digits");
}

export function assertCompleteProfile(profile: {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  mobile?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  country_code?: string | null;
}): void {
  assertName(profile.first_name, "First name");
  assertName(profile.last_name || profile.first_name, "Last name");
  assertEmail(profile.email);
  normalizeAndAssertPhone(profile.mobile, profile.country_code, true);
  assertDob(profile.date_of_birth, true);
  assertGender(profile.gender, true);
}

export function clampPolicyNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
