import {
  getCountryCallingCode,
  isValidPhoneNumber,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from 'libphonenumber-js';

/**
 * Fallback when currency is unknown. Matches Settings default currency (USD).
 * Prefer `countryFromCurrency(selectedCurrency)` for new/empty phone fields.
 */
export const DEFAULT_COUNTRY: CountryCode = 'US';

/** Map salon/branch Settings currency → phone ISO country for empty field defaults. */
export const CURRENCY_TO_COUNTRY: Record<string, CountryCode> = {
  USD: 'US',
  PKR: 'PK',
  GBP: 'GB',
  EUR: 'DE',
  JPY: 'JP',
  CNY: 'CN',
  INR: 'IN',
  CAD: 'CA',
  AUD: 'AU',
};

export function countryFromCurrency(currency?: string | null): CountryCode {
  const code = String(currency || '')
    .trim()
    .toUpperCase();
  return (code && CURRENCY_TO_COUNTRY[code]) || DEFAULT_COUNTRY;
}

/** Human labels for Settings currencies (region implied by currency). */
export const CURRENCY_REGION_LABELS: Record<string, string> = {
  USD: 'United States',
  PKR: 'Pakistan',
  GBP: 'United Kingdom',
  EUR: 'Europe',
  JPY: 'Japan',
  CNY: 'China',
  INR: 'India',
  CAD: 'Canada',
  AUD: 'Australia',
};

/** Human labels for phone ISO country codes. */
export const PHONE_COUNTRY_LABELS: Record<string, string> = {
  US: 'United States',
  PK: 'Pakistan',
  GB: 'United Kingdom',
  DE: 'Germany',
  JP: 'Japan',
  CN: 'China',
  IN: 'India',
  CA: 'Canada',
  AU: 'Australia',
};

export function currencyRegionLabel(currency?: string | null): string {
  const code = String(currency || '')
    .trim()
    .toUpperCase();
  return CURRENCY_REGION_LABELS[code] || code || 'the selected currency region';
}

export function phoneCountryLabel(country?: CountryCode | string | null): string {
  const code = String(country || '')
    .trim()
    .toUpperCase();
  return PHONE_COUNTRY_LABELS[code] || code || 'another country';
}

/** True when a saved/typed phone country disagrees with Settings currency. */
export function isPhoneCountryCurrencyMismatch(
  phone: string | null | undefined,
  phoneCountry: CountryCode | string | null | undefined,
  currency: string | null | undefined
): boolean {
  if (!String(phone || '').trim()) return false;
  const expected = countryFromCurrency(currency);
  const actual = String(phoneCountry || '')
    .trim()
    .toUpperCase();
  if (!actual) return false;
  return actual !== expected;
}

export function phoneCurrencyMismatchMessage(
  phoneCountry: CountryCode | string | null | undefined,
  currency: string | null | undefined
): string {
  const currencyCode = String(currency || '')
    .trim()
    .toUpperCase() || 'USD';
  const expected = countryFromCurrency(currencyCode);
  return `Your branch currency is set for ${currencyRegionLabel(currencyCode)} (${currencyCode}), but this phone number is from ${phoneCountryLabel(phoneCountry || '')}. Please change it if needed.`;
}

export const MIN_NATIONAL_PHONE_DIGITS = 8;
export const MAX_NATIONAL_PHONE_DIGITS = 15;

function digitsOnly(value?: string | null): string {
  return String(value || '').replace(/\D/g, '');
}

function dialDigitsFromCountry(countryCode?: string | null): string {
  const trimmed = String(countryCode || '').trim();
  if (!trimmed) return '';
  if (/^[A-Z]{2}$/i.test(trimmed)) {
    try {
      return String(getCountryCallingCode(trimmed.toUpperCase() as CountryCode) || '');
    } catch {
      return '';
    }
  }
  return digitsOnly(trimmed);
}

/** National digits only — strips a duplicated country code from the number field. */
export function nationalNumber(mobile?: string | null, countryCode?: string | null): string {
  let digits = digitsOnly(mobile);
  const dialDigits = dialDigitsFromCountry(countryCode);

  if (digits.startsWith('00')) digits = digits.slice(2);

  if (dialDigits) {
    while (digits.startsWith(dialDigits) && digits.length > dialDigits.length + 5) {
      digits = digits.slice(dialDigits.length);
    }
  }

  return digits;
}

export function getNationalDigitCount(
  value?: string | null,
  country?: CountryCode | null
): number {
  const trimmed = String(value || '').trim();
  if (!trimmed) return 0;

  const parsed = parsePhoneNumberFromString(
    trimmed,
    country || undefined
  );
  if (parsed?.nationalNumber) {
    return String(parsed.nationalNumber).length;
  }

  const allDigits = digitsOnly(trimmed);
  try {
    const callingCode = parsed?.countryCallingCode
      ? String(parsed.countryCallingCode)
      : country
        ? String(getCountryCallingCode(country))
        : '';
    if (callingCode && allDigits.startsWith(callingCode)) {
      return allDigits.slice(callingCode.length).length;
    }
  } catch {
    // ignore invalid country
  }

  return trimmed.startsWith('+') ? Math.max(0, allDigits.length - 1) : allDigits.length;
}

function callingCodeForCountry(country?: CountryCode | null): string {
  if (!country) return '';
  try {
    return String(getCountryCallingCode(country));
  } catch {
    return '';
  }
}

/** Trim national digits until the number is not TOO_LONG for that country. */
function clampNationalToCountryMax(
  nationalDigits: string,
  country?: CountryCode | null
): string {
  let clamped = nationalDigits.slice(0, MAX_NATIONAL_PHONE_DIGITS);
  const callingCode = callingCodeForCountry(country);
  if (!country || !callingCode) return clamped;

  while (clamped.length > 0) {
    const candidate = `+${callingCode}${clamped}`;
    if (validatePhoneNumberLength(candidate, country) !== 'TOO_LONG') break;
    clamped = clamped.slice(0, -1);
  }
  return clamped;
}

export function clampE164ToMaxNationalDigits(
  value?: string | null,
  country?: CountryCode | null
): string {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';

  const parsed = parsePhoneNumberFromString(trimmed, country || undefined);
  let callingCode = parsed?.countryCallingCode ? String(parsed.countryCallingCode) : '';
  if (!callingCode && country) {
    callingCode = callingCodeForCountry(country);
  }

  const national = parsed?.nationalNumber
    ? String(parsed.nationalNumber)
    : callingCode && digitsOnly(trimmed).startsWith(callingCode)
      ? digitsOnly(trimmed).slice(callingCode.length)
      : nationalNumber(trimmed, country || (callingCode ? `+${callingCode}` : null));

  const clamped = clampNationalToCountryMax(national, country);
  if (!callingCode) {
    return trimmed.startsWith('+') ? `+${clamped}` : clamped;
  }
  return `+${callingCode}${clamped}`;
}

/**
 * Normalize a phone-field change for a locked country selector.
 * - National digits stay under the selected country.
 * - Pasting a full +E.164 (e.g. +92…) may switch country once via detection.
 * - Typing/editing never strips or replaces the selected dial code manually.
 */
export function applyPhoneFieldChange(
  value: string | undefined,
  lockedCountry: CountryCode
): { phone: string; country: CountryCode } {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    return { phone: '', country: lockedCountry };
  }

  // Full international paste → allow country detection once
  if (trimmed.startsWith('+')) {
    const international = parsePhoneNumberFromString(trimmed);
    if (international?.country) {
      const country = international.country;
      return {
        phone: clampE164ToMaxNationalDigits(trimmed, country),
        country,
      };
    }
  }

  // Otherwise keep the locked country and rebuild E.164 from national digits
  const phone = clampE164ToMaxNationalDigits(trimmed, lockedCountry);
  return { phone, country: lockedCountry };
}

/** Rebuild E.164 when the user picks a different country in the selector. */
export function rebuildPhoneForCountry(
  value: string | undefined,
  nextCountry: CountryCode,
  previousCountry?: CountryCode | null
): string {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  const national = nationalNumber(trimmed, previousCountry || nextCountry);
  if (!national) return '';
  try {
    return clampE164ToMaxNationalDigits(
      `+${getCountryCallingCode(nextCountry)}${national}`,
      nextCountry
    );
  } catch {
    return clampE164ToMaxNationalDigits(trimmed, nextCountry);
  }
}

/**
 * Length of the locked "+{callingCode}" prefix (plus a trailing space if present)
 * so the dial code cannot be deleted from the number field.
 */
export function getLockedCallingCodePrefixLength(
  displayValue: string,
  country?: CountryCode | null
): number {
  const value = String(displayValue || '');
  if (!value.startsWith('+')) return 0;

  let callingCode = '';
  const parsed = parsePhoneNumberFromString(value, country || undefined);
  if (parsed?.countryCallingCode) {
    callingCode = String(parsed.countryCallingCode);
  } else if (country) {
    try {
      callingCode = String(getCountryCallingCode(country));
    } catch {
      callingCode = '';
    }
  }
  if (!callingCode) {
    const match = value.match(/^\+(\d{1,4})/);
    callingCode = match?.[1] || '';
  }
  if (!callingCode) return 1; // lock "+" at minimum

  const prefix = `+${callingCode}`;
  if (!value.startsWith(prefix)) {
    // Still typing / partial — lock through whatever "+digits" are present
    const partial = value.match(/^\+\d*/)?.[0] || '+';
    return partial.length;
  }
  return value.startsWith(`${prefix} `) ? prefix.length + 1 : prefix.length;
}

export function validateNationalPhoneLength(
  value: string,
  options?: { required?: boolean; country?: CountryCode | null }
): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return options?.required === false ? null : 'Phone number is required';
  }

  const country = options?.country || undefined;
  const candidate =
    trimmed.startsWith('+') || !country
      ? trimmed
      : `+${callingCodeForCountry(country)}${digitsOnly(trimmed)}`;

  const lengthResult = validatePhoneNumberLength(candidate, country);
  if (lengthResult === 'TOO_SHORT') {
    return 'Phone number is too short for the selected country';
  }
  if (lengthResult === 'TOO_LONG') {
    return 'Phone number is too long for the selected country';
  }
  if (lengthResult === 'INVALID_LENGTH') {
    return 'Phone number length is invalid for the selected country';
  }
  if (lengthResult === 'INVALID_COUNTRY') {
    return 'Selected country is not valid';
  }

  if (!isValidPhoneNumber(candidate, country)) {
    return 'Please enter a valid phone number for the selected country';
  }

  // Guard against dial-code-only stubs (+1 / +92 with no subscriber digits)
  const count = getNationalDigitCount(candidate, country);
  if (count < MIN_NATIONAL_PHONE_DIGITS) {
    return 'Please enter a valid phone number for the selected country';
  }

  return null;
}

/**
 * Normalize a stored country value to an ISO 3166-1 alpha-2 code for phone inputs.
 * The database may store dial codes (e.g. "+92") while react-phone-number-input expects "PK".
 */
export function resolveCountryCode(
  storedCode: string | null | undefined,
  phone?: string | null,
  fallbackCountry: CountryCode = DEFAULT_COUNTRY
): CountryCode {
  const trimmed = storedCode?.trim();
  if (trimmed && /^[A-Z]{2}$/i.test(trimmed)) {
    return trimmed.toUpperCase() as CountryCode;
  }

  if (phone) {
    const parsed = parsePhoneNumberFromString(phone);
    if (parsed?.country) {
      return parsed.country;
    }
  }

  if (trimmed?.startsWith('+') || /^\d+$/.test(trimmed || '')) {
    const parsed = parsePhoneNumberFromString(
      trimmed?.startsWith('+') ? trimmed : `+${trimmed}`
    );
    if (parsed?.country) return parsed.country;
  }

  return fallbackCountry;
}

/**
 * Show a real phone number, or empty string if the customer has none.
 * Google signup often stores country_code="+92" with an empty mobile — that
 * must not render as "+92".
 */
export function formatDisplayPhone(
  countryCode?: string | null,
  mobile?: string | null
): string {
  const code = String(countryCode || '').trim();
  const number = String(mobile || '').trim();
  const dialDigits = dialDigitsFromCountry(code);
  const national = nationalNumber(number, code);

  // Country code only (or a stub shorter than a real subscriber number) is not a phone.
  if (national.length < 6 || (dialDigits && national === dialDigits)) {
    return '';
  }

  const isoCountry = /^[A-Z]{2}$/i.test(code) ? (code.toUpperCase() as CountryCode) : undefined;
  const e164 =
    dialDigits && national
      ? `+${dialDigits}${national}`
      : number.startsWith('+')
        ? number.replace(/\s+/g, '')
        : '';

  if (e164) {
    const parsed = parsePhoneNumberFromString(e164, isoCountry);
    if (parsed?.nationalNumber && String(parsed.nationalNumber).length >= 6) {
      return parsed.formatInternational();
    }
  }

  const dial = dialDigits
    ? `+${dialDigits}`
    : /^[A-Z]{2}$/i.test(code)
      ? (() => {
          try {
            return `+${getCountryCallingCode(code.toUpperCase() as CountryCode)}`;
          } catch {
            return '';
          }
        })()
      : '';
  return [dial, national].filter(Boolean).join(' ');
}
