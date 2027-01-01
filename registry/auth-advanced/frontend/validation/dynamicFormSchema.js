import { z } from 'zod';

export function evaluatePasswordStrength(password = '', policy = {}) {
  const minLength = policy.minLength || 10;
  let score = 0;
  if (password.length >= minLength) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  const labels = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
  return {
    score,
    label: password ? labels[score] : 'Enter a password',
    checks: {
      minLength: password.length >= minLength,
      uppercase: !policy.requireUppercase || /[A-Z]/.test(password),
      lowercase: !policy.requireLowercase || /[a-z]/.test(password),
      number: !policy.requireNumber || /[0-9]/.test(password),
      special: !policy.requireSpecial || /[^A-Za-z0-9]/.test(password),
    },
  };
}

export function buildClientDynamicSchema(fields = [], passwordPolicy = {}) {
  const shape = {};
  for (const field of fields) {
    if (field.hidden || field.readOnly) continue;

    if (field.type === 'checkbox') {
      let s = z.boolean();
      if (field.required) {
        s = s.refine((v) => v === true, {
          message: field.customMessage || `${field.defaultLabel} is required.`,
        });
      } else {
        s = s.optional();
      }
      shape[field.name] = s;
      continue;
    }

    let s = z.string();
    if (field.required) {
      s = s.min(field.minLength || 1, {
        message: field.customMessage || `${field.defaultLabel} is required.`,
      });
    }
    if (field.maxLength) {
      s = s.max(field.maxLength, {
        message: `${field.defaultLabel} must be at most ${field.maxLength} characters.`,
      });
    }
    if (field.type === 'email') {
      s = s.refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()), {
        message: 'Enter a valid email address.',
      });
    }
    if (field.type === 'phone') {
      s = s.refine((v) => !v || /^\+[1-9]\d{6,14}$/.test(v.replace(/[\s\-().]/g, '')), {
        message: 'Enter a valid phone number in E.164 format (e.g. +14155552671).',
      });
    }
    if (field.type === 'date') {
      s = s.refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), {
        message: `${field.defaultLabel} must be a valid date.`,
      });
    }
    if (field.pattern) {
      const rx = new RegExp(field.pattern);
      s = s.refine((v) => !v || rx.test(v), {
        message: field.customMessage || `${field.defaultLabel} format is invalid.`,
      });
    }
    if (field.type === 'password') {
      const minL = passwordPolicy.minLength || 10;
      s = s.min(minL, { message: `Password must be at least ${minL} characters.` });
    }
    if (!field.required) {
      s = s.optional().or(z.literal(''));
    }
    shape[field.name] = s;
  }

  return z.object(shape).superRefine((values, ctx) => {
    if (values.confirmPassword !== undefined && values.password !== values.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });
}
