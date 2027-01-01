'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import { api } from '@/lib/api-client';
import { rememberResetEmail, requestPasswordReset, verifyRecoveryOtp } from '@/lib/password-recovery';
import { AuthPageShell } from '@/components/auth/AuthPageShell';

function formatTtl(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.round(seconds / 3600);
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpTtlSeconds, setOtpTtlSeconds] = useState(7200);
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    void api
      .emailPolicy()
      .then((data) => {
        const policy = data as {
          passwordResetOtpTtlSeconds?: number;
          resendCooldownSeconds?: number;
        };
        const ttl = Number(policy?.passwordResetOtpTtlSeconds);
        if (Number.isFinite(ttl) && ttl > 0) setOtpTtlSeconds(ttl);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  async function sendCode(targetEmail: string) {
    const data = await requestPasswordReset(targetEmail);
    rememberResetEmail(targetEmail);
    setEmailSent(true);
    const cool = Number(data?.cooldownSeconds);
    setResendCooldown(Number.isFinite(cool) && cool > 0 ? cool : 60);
    return data;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    try {
      await sendCode(email);
      toast({
        title: 'Code sent',
        description: `If this email has an account, a 6-digit reset code was sent. It expires in ${formatTtl(otpTtlSeconds)}.`,
      });
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to send reset code. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = code.replace(/\s/g, '');
    if (trimmed.length < 6) {
      toast({
        title: 'Enter the code',
        description: 'The reset code should be 6 digits.',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    try {
      const result = await verifyRecoveryOtp(email, trimmed);
      if (!result.success) {
        toast({
          title: 'Could not verify code',
          description: result.error,
          variant: 'destructive',
        });
        return;
      }
      router.push('/reset-password');
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message || 'Could not verify the code. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setResending(true);
    try {
      await sendCode(email);
      setCode('');
      toast({
        title: 'New code sent',
        description: `Check your email for a new 6-digit code. It expires in ${formatTtl(otpTtlSeconds)}.`,
      });
    } catch (error: any) {
      const msg = String(error?.message || '');
      const match = msg.match(/(\d+)\s*second/i);
      if (match) {
        setResendCooldown(Number(match[1]));
      }
      toast({
        title: 'Error',
        description: error.message || 'Failed to resend code.',
        variant: 'destructive',
      });
    } finally {
      setResending(false);
    }
  }

  if (emailSent) {
    return (
      <AuthPageShell
        title="Enter reset code"
        description={`We sent a 6-digit code to ${email}. It expires in ${formatTtl(otpTtlSeconds)}.`}
        iconTone="success"
      >
        <form onSubmit={handleVerify} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="code" className="text-xs font-medium text-slate-700">
              Reset code
            </Label>
            <Input
              id="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              required
              disabled={loading}
              className="h-14 text-center text-2xl tracking-[0.4em] rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40"
            />
            <p className="text-xs text-slate-500 text-center">
              If you don&apos;t see the email, check your spam folder.
            </p>
          </div>
          <Button
            type="submit"
            className="w-full h-10 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white font-medium shadow-sm shadow-[var(--admin-blue)]/25"
            disabled={loading || code.length < 6}
          >
            {loading ? 'Verifying…' : 'Verify code'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full h-10 rounded-lg border-[var(--admin-border)] bg-white text-slate-700 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
            onClick={handleResend}
            disabled={resending || loading || resendCooldown > 0}
          >
            {resending
              ? 'Sending new code…'
              : resendCooldown > 0
                ? `Resend code in ${resendCooldown}s`
                : 'Resend code'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full h-10 rounded-lg text-slate-600 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
            onClick={() => {
              setEmailSent(false);
              setCode('');
              setResendCooldown(0);
            }}
          >
            Try Different Email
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

  return (
    <AuthPageShell
      title="Forgot Password"
      description="Enter your email and we'll send a 6-digit reset code"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email" className="text-xs font-medium text-slate-700">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            placeholder="admin@salon.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={loading}
            className="h-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40"
          />
        </div>
        <Button
          type="submit"
          className="w-full h-10 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white font-medium shadow-sm shadow-[var(--admin-blue)]/25"
          disabled={loading}
        >
          {loading ? 'Sending…' : 'Send reset code'}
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
