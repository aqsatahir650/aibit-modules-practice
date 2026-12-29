'use client';

import { useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Eye, EyeOff } from 'lucide-react';
import { AdminBrandMark } from '@/components/AdminBrandMark';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import { DEMO_CAMPAIGN_ENABLED, getDemoLoginCredentials } from '@/lib/demo';
import { PreparingDashboard } from '@/components/auth/PreparingDashboard';
import { markLoginTransition } from '@/lib/login-transition';

/** Login-only palette from the GlamAppoint logo. Dashboard chrome stays unchanged. */
const LOGIN_THEME = {
  '--admin-navy': '#22282E',
  '--admin-navy-soft': '#2C343C',
  '--admin-blue': '#3E9C8C',
  '--admin-blue-strong': '#2F7A6E',
  '--admin-blue-soft': '#E7F4F2',
  '--admin-canvas': '#F4F8F7',
  '--admin-border': '#D5E4E1',
} as CSSProperties;

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  /** In-flight auth request — keep the login form mounted (no full-page swap). */
  const [submitting, setSubmitting] = useState(false);
  /** Only after successful auth — full-screen handoff while dashboard loads. */
  const [transitioning, setTransitioning] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const { signIn, startDemo } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const busy = submitting || transitioning;

  function validateEmail(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) {
      return 'Email is required';
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      return 'Please enter a valid email address';
    }
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const error = validateEmail(email);
    if (error) {
      setEmailError(error);
      return;
    }

    setSubmitting(true);

    try {
      await signIn(email, password);
      // Success only: swap to prep overlay for dashboard navigation (not on failed attempts).
      setTransitioning(true);
      markLoginTransition();
      toast({
        title: 'Success',
        description: 'Logged in successfully',
      });
      router.push('/dashboard');
    } catch (error: any) {
      setSubmitting(false);
      const raw = typeof error?.message === 'string' ? error.message : '';
      const isCredentialError =
        /incorrect password|no account found|invalid email or password|incorrect email or password|invalid credentials|wrong password|email not found/i.test(
          raw
        ) || !raw;
      toast({
        title: 'Error',
        description: isCredentialError ? 'Incorrect email or password' : raw || 'Failed to login',
        variant: 'destructive',
      });
    }
  }

  async function handleTryDemo() {
    const creds = getDemoLoginCredentials();
    if (!creds) {
      toast({
        title: 'Demo not configured',
        description:
          'Add NEXT_PUBLIC_DEMO_ADMIN_EMAIL and NEXT_PUBLIC_DEMO_ADMIN_PASSWORD to .env (a real admin account), then restart the server.',
        variant: 'destructive',
      });
      return;
    }

    // Autofill the form so the user sees the demo login happening
    setEmail(creds.email);
    setPassword(creds.password);
    setEmailError(null);
    setSubmitting(true);

    try {
      await startDemo();
      setTransitioning(true);
      markLoginTransition();
      toast({
        title: 'Demo mode',
        description: 'Signed in for preview — live data is shown; nothing you change is saved.',
      });
      router.push('/dashboard?demo=1');
    } catch (error: any) {
      setSubmitting(false);
      toast({
        title: 'Demo login failed',
        description: error?.message || 'Could not sign in with the demo admin account.',
        variant: 'destructive',
      });
    }
  }

  // Full-screen prep only after a successful sign-in (dashboard handoff).
  if (transitioning) {
    return (
      <div style={LOGIN_THEME}>
        <PreparingDashboard
          title="Admin Intelligence"
          message="Signing you in and loading your dashboard…"
        />
      </div>
    );
  }

  return (
    <div
      className="relative min-h-screen flex items-center justify-center overflow-hidden bg-[var(--admin-canvas)] py-10"
      style={LOGIN_THEME}
    >
      {/* Atmosphere */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: `
            radial-gradient(ellipse 80% 55% at 15% -10%, color-mix(in srgb, var(--admin-blue) 22%, transparent), transparent 55%),
            radial-gradient(ellipse 70% 50% at 95% 10%, color-mix(in srgb, var(--admin-navy) 18%, transparent), transparent 50%),
            radial-gradient(ellipse 60% 40% at 50% 110%, color-mix(in srgb, var(--admin-blue) 12%, transparent), transparent 55%),
            linear-gradient(180deg, #eef6f4 0%, var(--admin-canvas) 45%, #e7f1ef 100%)
          `,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--admin-navy) 8%, transparent) 1px, transparent 0)',
          backgroundSize: '22px 22px',
        }}
      />

      <Card className="relative w-full max-w-md mx-4 border-[var(--admin-border)] bg-white/95 shadow-[0_20px_50px_-24px_rgba(34,40,46,0.35)] overflow-hidden backdrop-blur-sm">
        <div className="px-6 pt-6 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/70 via-white to-white">
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="relative">
              <div className="absolute -inset-1 rounded-full bg-[var(--admin-blue)]/15 blur-sm" aria-hidden />
              <AdminBrandMark
                size={56}
                className="relative h-14 w-14 rounded-full shadow-lg shadow-[var(--admin-navy)]/25 ring-4 ring-[var(--admin-blue-soft)]"
              />
            </div>
            <div className="space-y-1">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-blue)]">
                Salon Control Center
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
                Admin Intelligence
              </h1>
              <p className="text-sm text-slate-500">
                Sign in to access your dashboard
              </p>
            </div>
          </div>
        </div>

        <CardContent className="px-6 py-5">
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
                onChange={(e) => {
                  const value = e.target.value;
                  setEmail(value);
                  if (emailError) {
                    setEmailError(validateEmail(value));
                  }
                }}
                onBlur={() => {
                  setEmailError(validateEmail(email));
                }}
                required
                disabled={busy}
                aria-invalid={!!emailError}
                className={`h-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40 ${
                  emailError ? 'border-red-500 focus-visible:ring-red-500' : ''
                }`}
              />
              {emailError && (
                <p className="text-xs text-red-600">{emailError}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-xs font-medium text-slate-700">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={busy}
                  className="h-10 pr-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25 focus-visible:border-[var(--admin-blue)]/40"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent text-slate-400 hover:text-[var(--admin-blue)]"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={busy}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-10 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white font-medium shadow-sm shadow-[var(--admin-blue)]/25"
              disabled={busy}
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </Button>

            {DEMO_CAMPAIGN_ENABLED && (
              <Button
                type="button"
                variant="outline"
                className="w-full h-10 rounded-lg border-[var(--admin-border)] bg-white text-slate-700 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
                disabled={busy}
                onClick={handleTryDemo}
              >
                {submitting ? 'Signing in…' : 'Try demo'}
              </Button>
            )}

            <div className="text-center">
              <Link
                href="/forgot-password"
                className="text-sm font-medium text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] underline-offset-4 hover:underline"
              >
                Forgot your password?
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
