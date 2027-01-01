'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import { completePasswordReset, readResetToken } from '@/lib/password-recovery';
import { AuthPageShell } from '@/components/auth/AuthPageShell';
import { FORM_LIMITS, clampText, passwordError } from '@/lib/form-limits';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isValidSession, setIsValidSession] = useState(false);
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    const checkSession = async () => {
      for (let i = 0; i < 10; i += 1) {
        if (readResetToken()) {
          setIsValidSession(true);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      toast({
        title: 'Invalid Session',
        description: 'Enter the 6-digit code from your email first, then set a new password.',
        variant: 'destructive',
      });
      router.push('/forgot-password');
    };

    void checkSession();
  }, [router, toast]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (password !== confirmPassword) {
      toast({
        title: 'Error',
        description: 'Passwords do not match',
        variant: 'destructive',
      });
      return;
    }

    // Same rule as manager create / backend (min 10, max 16)
    const lengthError = passwordError(password, { required: true, label: 'Password' });
    if (lengthError) {
      toast({
        title: 'Error',
        description: lengthError,
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);

    try {
      await completePasswordReset(password);

      toast({
        title: 'Success',
        description: 'Password has been reset. Sign in with your new password.',
      });
      router.push('/login');
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to reset password. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }

  if (!isValidSession) {
    return (
      <div className="relative min-h-screen flex items-center justify-center overflow-hidden bg-[var(--admin-canvas)]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: `
              radial-gradient(ellipse 80% 55% at 15% -10%, color-mix(in srgb, var(--admin-blue) 22%, transparent), transparent 55%),
              linear-gradient(180deg, #EEF6F4 0%, var(--admin-canvas) 50%, #E7F1EF 100%)
            `,
          }}
        />
        <div className="relative h-8 w-8 animate-spin rounded-full border-2 border-[var(--admin-blue-soft)] border-t-[var(--admin-blue)]" />
      </div>
    );
  }

  return (
    <AuthPageShell
      title="Reset Password"
      description="Enter your new password below"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password" className="text-xs font-medium text-slate-700">
            New Password
          </Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder={`At least ${FORM_LIMITS.password.min} characters`}
              value={password}
              onChange={(e) => setPassword(clampText(e.target.value, FORM_LIMITS.password.max))}
              maxLength={FORM_LIMITS.password.max}
              minLength={FORM_LIMITS.password.min}
              required
              disabled={loading}
              className="h-10 pr-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-slate-400 hover:text-[var(--admin-blue)]"
              onClick={() => setShowPassword(!showPassword)}
              disabled={loading}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword" className="text-xs font-medium text-slate-700">
            Confirm New Password
          </Label>
          <div className="relative">
            <Input
              id="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) =>
                setConfirmPassword(clampText(e.target.value, FORM_LIMITS.password.max))
              }
              maxLength={FORM_LIMITS.password.max}
              minLength={FORM_LIMITS.password.min}
              required
              disabled={loading}
              className="h-10 pr-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-slate-400 hover:text-[var(--admin-blue)]"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              disabled={loading}
              aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        <Button
          type="submit"
          className="w-full h-10 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white font-medium shadow-sm shadow-[var(--admin-blue)]/25"
          disabled={loading}
        >
          {loading ? 'Resetting…' : 'Reset Password'}
        </Button>
        <Link
          href="/login"
          className="inline-flex w-full items-center justify-center gap-2 text-sm font-medium text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] underline-offset-4 hover:underline pt-1"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Login
        </Link>
      </form>
    </AuthPageShell>
  );
}
