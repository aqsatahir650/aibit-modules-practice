import { z } from 'zod';
import { resolveFieldConfiguration, FORBIDDEN_PUBLIC_FIELDS } from '../config/fields.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function buildDynamicRegistrationSchema(config, input = {}) {
  // Reject forbidden mass-assignment fields immediately
  for (const key of Object.keys(input || {})) {
    if (FORBIDDEN_PUBLIC_FIELDS.has(key)) {
      throw new AuthError(
        ERROR_CODES.VALIDATION_ERROR,
        `Field "${key}" is not allowed in public registration.`,
        400,
        { field: key },
      );
    }
  }

  const fields = resolveFieldConfiguration(
    config.registration?.fieldOverrides,
    config.registration?.customFields,
    config.features,
  );

  const shape = {};
  for (const field of fields) {
    if (field.hidden || field.readOnly) continue;

    let schema;
    if (field.type === 'checkbox') {
      schema = z.boolean();
      if (field.required) {
        schema = schema.refine((v) => v === true, {
          message: field.customMessage || `${field.defaultLabel} is required.`,
        });
      } else {
        schema = schema.optional();
      }
    } else {
      schema = z.string();
      if (field.required) {
        schema = schema.min(field.minLength || 1, {
          message: field.customMessage || `${field.defaultLabel} is required.`,
        });
      }
      if (field.maxLength) {
        schema = schema.max(field.maxLength, {
          message: `${field.defaultLabel} must be at most ${field.maxLength} characters.`,
        });
      }
      if (field.pattern) {
        const regex = new RegExp(field.pattern);
        schema = schema.refine((v) => !v || regex.test(v), {
          message: field.customMessage || `${field.defaultLabel} format is invalid.`,
        });
      }
      if (Array.isArray(field.allowedValues) && field.allowedValues.length > 0) {
        const allowed = new Set(field.allowedValues.map((o) => (typeof o === 'string' ? o : o.value)));
        schema = schema.refine((v) => !v || allowed.has(v), {
          message: `${field.defaultLabel} contains an invalid selection.`,
        });
      }
      if (field.type === 'date') {
        schema = schema.refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), {
          message: `${field.defaultLabel} must be a valid date (YYYY-MM-DD).`,
        });
      }
      if (!field.required) {
        schema = schema.optional().or(z.literal(''));
      }
    }

    shape[field.name] = schema;
  }

  // Optional invitation token & captcha token allowed when applicable
  shape.invitationToken = z.string().max(256).optional();
  shape.captchaToken = z.string().max(4096).optional();

  const baseSchema = z.object(shape).strict();
  return { baseSchema, fields };
}

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Identifier is required.').max(255),
  identifierType: z.enum(['auto', 'email', 'username', 'phone']).optional().default('auto'),
  password: z.string().min(1, 'Password is required.').max(512),
  rememberMe: z.boolean().optional().default(false),
  captchaToken: z.string().max(4096).optional(),
});

export const otpSendSchema = z.object({
  channel: z.enum(['email']),
  purpose: z.enum([
    'email_verification',
    'passwordless_login',
    'magic_link_login',
    'password_reset',
    'mfa_challenge',
    'change_email',
  ]),
  destination: z.string().trim().min(3).max(255),
  captchaToken: z.string().max(4096).optional(),
});

export const otpVerifySchema = z.object({
  challengeId: z.string().uuid().optional(),
  channel: z.enum(['email']).optional(),
  purpose: z.string().min(1).max(64),
  destination: z.string().trim().max(255).optional(),
  code: z.string().trim().min(4).max(16),
  rememberMe: z.boolean().optional().default(false),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(8).max(512),
  confirmPassword: z.string().min(8).max(512),
}).refine((d) => d.newPassword === d.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
});

export const verifyPasswordResetOtpSchema = z.object({
  challengeId: z.string().uuid().optional(),
  otp: z.string().trim().min(4, 'Verification code is required.').max(16),
  destination: z.string().trim().max(255).optional(),
}).strict().refine((d) => Boolean(d.challengeId || d.destination), {
  message: 'Email address or verification challenge ID is required.',
  path: ['destination'],
});

export const resetPasswordSchema = z.object({
  resetAuthorization: z.string().trim().min(16, 'Password reset authorization is required.').max(512),
  newPassword: z.string().min(8).max(512),
  confirmPassword: z.string().min(8).max(512),
}).strict().refine((d) => d.newPassword === d.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
});
