const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;
const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export function normalizeEmail(email) {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

export function isValidEmail(email) {
  const norm = normalizeEmail(email);
  return norm.length <= 255 && EMAIL_REGEX.test(norm);
}

export function normalizeUsername(username) {
  if (typeof username !== 'string') return '';
  return username.trim().toLowerCase();
}

export function isValidUsername(username) {
  const trimmed = typeof username === 'string' ? username.trim() : '';
  return USERNAME_REGEX.test(trimmed);
}

/**
 * Normalizes phone number to E.164 format (+[country][number]).
 * Strips spaces, hyphens, parentheses; preserves leading +.
 */
export function normalizePhoneE164(phone, defaultDialCode = '') {
  if (typeof phone !== 'string') return '';
  let cleaned = phone.trim().replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }
  if (!cleaned.startsWith('+') && defaultDialCode) {
    const dial = defaultDialCode.trim().startsWith('+') ? defaultDialCode.trim() : `+${defaultDialCode.trim()}`;
    cleaned = `${dial}${cleaned.replace(/^0+/, '')}`;
  }
  return cleaned;
}

export function isValidPhoneE164(phone) {
  return E164_REGEX.test(String(phone || ''));
}

export function detectIdentifier(rawValue, enabledMethods = { email: true, username: true, phone: true }) {
  const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!raw) return null;

  if (raw.includes('@')) {
    if (!enabledMethods.email) return { type: 'email', enabled: false, normalized: normalizeEmail(raw) };
    if (!isValidEmail(raw)) return null;
    return { type: 'email', enabled: true, normalized: normalizeEmail(raw) };
  }

  const maybePhone = normalizePhoneE164(raw);
  if (maybePhone.startsWith('+') && isValidPhoneE164(maybePhone)) {
    if (!enabledMethods.phone) return { type: 'phone', enabled: false, normalized: maybePhone };
    return { type: 'phone', enabled: true, normalized: maybePhone };
  }

  if (isValidUsername(raw)) {
    if (!enabledMethods.username) return { type: 'username', enabled: false, normalized: normalizeUsername(raw) };
    return { type: 'username', enabled: true, normalized: normalizeUsername(raw) };
  }

  return null;
}
