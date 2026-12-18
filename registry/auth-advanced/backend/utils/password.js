import argon2 from 'argon2';

// Representative screening list of commonly breached/weak passwords (case-insensitive)
const COMMON_PASSWORDS = new Set([
  '123456', '12345678', '123456789', '1234567890', 'password', 'password1',
  'password123', 'qwerty', 'qwerty123', 'abc123', 'letmein', 'welcome',
  'admin', 'admin123', 'iloveyou', 'monkey', 'dragon', 'baseball',
  'football', 'princess', 'sunshine', 'master', 'hello123', 'freedom',
  'whatever', 'trustno1', 'passw0rd', 'superman', 'qwertyuiop', 'zaq12wsx',
]);

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
};

export async function hashPassword(password) {
  return argon2.hash(String(password), ARGON2_OPTIONS);
}

export async function verifyPassword(hash, password) {
  if (!hash || typeof password !== 'string') return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function needsPasswordRehash(hash) {
  if (!hash) return false;
  try {
    return argon2.needsRehash(hash, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

export function validatePasswordPolicy(password, policy = {}, contextTokens = []) {
  const errors = [];
  if (typeof password !== 'string') {
    return { valid: false, errors: ['Password must be a string.'], score: 0 };
  }

  const minLength = policy.minLength ?? 10;
  const maxLength = policy.maxLength ?? 128;

  if (password.length < minLength) {
    errors.push(`Password must be at least ${minLength} characters long.`);
  }
  if (password.length > maxLength) {
    errors.push(`Password must be at most ${maxLength} characters long.`);
  }
  if (policy.requireUppercase && !/[A-Z]/.test(password)) {
    errors.push('Password must include at least one uppercase letter.');
  }
  if (policy.requireLowercase && !/[a-z]/.test(password)) {
    errors.push('Password must include at least one lowercase letter.');
  }
  if (policy.requireNumber && !/[0-9]/.test(password)) {
    errors.push('Password must include at least one numeric digit.');
  }
  if (policy.requireSpecial && !/[^A-Za-z0-9]/.test(password)) {
    errors.push('Password must include at least one special character.');
  }

  const lowered = password.toLowerCase();
  if (policy.screenCommonPasswords !== false && COMMON_PASSWORDS.has(lowered)) {
    errors.push('This password is too common and easily guessed.');
  }

  for (const token of contextTokens) {
    if (token && String(token).length >= 3 && lowered.includes(String(token).toLowerCase())) {
      errors.push('Password must not contain your email or username.');
      break;
    }
  }

  // Compute heuristic strength score 0..4
  let score = 0;
  if (password.length >= minLength) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;
  if (COMMON_PASSWORDS.has(lowered)) score = 0;

  return {
    valid: errors.length === 0,
    errors,
    score,
  };
}
