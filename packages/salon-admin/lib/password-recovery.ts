import { api } from '@/lib/api-client';

export const ADMIN_RESET_EMAIL_KEY = 'admin_password_reset_email';
export const ADMIN_RECOVERY_PENDING_KEY = 'admin_pending_password_recovery';
export const ADMIN_RESET_TOKEN_KEY = 'admin_password_reset_token';

export function rememberResetEmail(email: string): void {
  try {
    sessionStorage.setItem(ADMIN_RESET_EMAIL_KEY, email.trim().toLowerCase());
    sessionStorage.setItem(ADMIN_RECOVERY_PENDING_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

export function rememberResetToken(token: string): void {
  try {
    sessionStorage.setItem(ADMIN_RESET_TOKEN_KEY, token.trim());
    sessionStorage.setItem(ADMIN_RECOVERY_PENDING_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

export function clearResetToken(): void {
  try {
    sessionStorage.removeItem(ADMIN_RESET_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function readResetEmail(): string {
  try {
    return (sessionStorage.getItem(ADMIN_RESET_EMAIL_KEY) || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function readResetToken(): string {
  try {
    return (sessionStorage.getItem(ADMIN_RESET_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function clearPasswordRecovery(): void {
  try {
    sessionStorage.removeItem(ADMIN_RESET_EMAIL_KEY);
    sessionStorage.removeItem(ADMIN_RECOVERY_PENDING_KEY);
    sessionStorage.removeItem(ADMIN_RESET_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function requestPasswordReset(email: string) {
  const normalized = email.trim().toLowerCase();
  const data = (await api.forgotPassword(normalized)) as {
    sent?: boolean;
    resetToken?: string;
    cooldownSeconds?: number;
  };
  rememberResetEmail(normalized);
  // New OTP invalidates any previously verified ticket — user must verify again.
  clearResetToken();
  // Never store a short OTP as the reset token; only a verified long ticket (>= 10 chars).
  if (data?.resetToken && String(data.resetToken).trim().length >= 10) {
    rememberResetToken(String(data.resetToken));
  }
  return data;
}

/**
 * Exchange the emailed 6-digit OTP for a one-time reset ticket, then store that ticket.
 */
export async function verifyRecoveryOtp(email: string, code: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const digits = String(code || '').replace(/\D/g, '');
  if (!normalizedEmail || digits.length !== 6) {
    return { success: false as const, error: 'Email and a 6-digit reset code are required.' };
  }

  try {
    const data = (await api.verifyResetOtp(normalizedEmail, digits)) as {
      verified?: boolean;
      resetToken?: string;
    };
    const ticket = String(data?.resetToken || '').trim();
    if (!ticket || ticket.length < 10) {
      return {
        success: false as const,
        error: 'Could not verify the code. Request a new one and try again.',
      };
    }
    rememberResetEmail(normalizedEmail);
    rememberResetToken(ticket);
    return { success: true as const };
  } catch (error: unknown) {
    const message =
      error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: string }).message || '')
        : '';
    return {
      success: false as const,
      error: message || 'Invalid or expired code. Request a new one.',
    };
  }
}

export async function completePasswordReset(password: string) {
  const token = readResetToken();
  if (!token || token.length < 10) {
    throw new Error('Enter the reset code from your email first, then set a new password.');
  }
  await api.resetPassword(token, password);
  clearPasswordRecovery();
}
