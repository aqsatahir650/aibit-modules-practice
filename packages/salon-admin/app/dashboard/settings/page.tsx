'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { Eye, EyeOff, KeyRound, Shield, CalendarClock, UserX, Percent } from 'lucide-react';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useSalon } from '@/lib/salon-context';
import { Switch } from '@/components/ui/switch';
import { BranchCurrencySettings } from '@/components/settings/BranchCurrencySettings';
import { HqExchangeRatesSettings } from '@/components/settings/HqExchangeRatesSettings';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import type { Database } from '@/lib/database.types';

import { FORM_LIMITS, clampText, passwordError, numberRangeError } from '@/lib/form-limits';

type CancellationPolicy = Database['public']['Tables']['cancellation_policies']['Row'];
type ReschedulePolicy = Database['public']['Tables']['reschedule_policies']['Row'];
type MissedPolicy = Database['public']['Tables']['missed_policies']['Row'];
type TaxPolicy = Database['public']['Tables']['tax_policies']['Row'];

interface PolicyState<T> {
  data: T | null;
  loading: boolean;
  saving: boolean;
}

export default function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { salonId: selectedSalonId, salonReady, viewingAll, selectedSalon, isHQ } = useSalon();
  const { requireBranch } = useRequireBranchAction();

  // Password state
  const [oldPassword, setOldPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [passwordConfirmOpen, setPasswordConfirmOpen] = useState(false);

  const branchLabel = selectedSalon?.name?.trim() || 'this branch';
  const selectedIsHq = Boolean(selectedSalon?.is_hq);

  // Salon + policy state
  const [salonId, setSalonId] = useState<string | null>(null);
  const [policiesLoading, setPoliciesLoading] = useState(true);
  useSignalPageReady(salonReady && !policiesLoading);

  const [cancellationPolicy, setCancellationPolicy] = useState<PolicyState<CancellationPolicy>>({
    data: null,
    loading: true,
    saving: false,
  });

  const [reschedulePolicy, setReschedulePolicy] = useState<PolicyState<ReschedulePolicy>>({
    data: null,
    loading: true,
    saving: false,
  });

  const [missedPolicy, setMissedPolicy] = useState<PolicyState<MissedPolicy>>({
    data: null,
    loading: true,
    saving: false,
  });

  const [taxPolicy, setTaxPolicy] = useState<PolicyState<TaxPolicy>>({
    data: null,
    loading: true,
    saving: false,
  });

  const policiesLocked = viewingAll || !selectedSalonId;
  const emptyPolicyState = { data: null, loading: false, saving: false };

  // Load salon + policies
  useEffect(() => {
    async function loadPolicies() {
      try {
        setPoliciesLoading(true);

        if (!salonReady) return;
        if (viewingAll || !selectedSalonId) {
          setSalonId(null);
          setCancellationPolicy(emptyPolicyState);
          setReschedulePolicy(emptyPolicyState);
          setMissedPolicy(emptyPolicyState);
          setTaxPolicy(emptyPolicyState);
          setPoliciesLoading(false);
          return;
        }

        setSalonId(selectedSalonId);

        // Load policies in parallel
        const policies = (await api.policies(selectedSalonId)) as {
          cancellation?: CancellationPolicy | null;
          reschedule?: ReschedulePolicy | null;
          missed?: MissedPolicy | null;
          tax?: TaxPolicy | null;
        };
        const cancellationData = policies.cancellation;
        const rescheduleData = policies.reschedule;
        const missedData = policies.missed;
        const taxData = policies.tax;

        setCancellationPolicy({
          data: (cancellationData as CancellationPolicy) || {
            id: '',
            salon_id: selectedSalonId,
            fee_policy_enabled: false,
            fee_window_hours: null,
            fee_percentage: null,
            cutoff_policy_enabled: false,
            cutoff_hours_before: null,
            created_at: null,
            updated_at: null,
          },
          loading: false,
          saving: false,
        });

        setReschedulePolicy({
          data: (rescheduleData as ReschedulePolicy) || {
            id: '',
            salon_id: selectedSalonId,
            fee_policy_enabled: false,
            fee_window_hours: null,
            fee_percentage: null,
            cutoff_policy_enabled: false,
            cutoff_hours_before: null,
            max_reschedules_enabled: false,
            max_reschedules: null,
            created_at: null,
            updated_at: null,
          },
          loading: false,
          saving: false,
        });

        setMissedPolicy({
          data: (missedData as MissedPolicy) || {
            id: '',
            salon_id: selectedSalonId,
            fee_policy_enabled: true,
            fee_percentage: 10,
            created_at: null,
            updated_at: null,
          },
          loading: false,
          saving: false,
        });

        setTaxPolicy({
          data: (taxData as TaxPolicy) || {
            id: '',
            salon_id: selectedSalonId,
            tax_percentage: 0,
            tax_enabled: false,
            created_at: null,
            updated_at: null,
          },
          loading: false,
          saving: false,
        });
      } catch (error: any) {
        console.error('Failed to load policies:', error);
        toast({
          title: 'Error loading policies',
          description: error.message || 'Unable to load policy settings.',
          variant: 'destructive',
        });
      } finally {
        setPoliciesLoading(false);
      }
    }

    loadPolicies();
  }, [toast, salonReady, selectedSalonId, viewingAll]);

  function validatePasswordForm(): boolean {
    if (!requireBranch('update password')) return false;

    if (!oldPassword) {
      toast({
        title: isHQ ? 'Missing HQ admin password' : 'Missing current password',
        description: isHQ
          ? 'Please enter your HQ admin password to authorize this change.'
          : 'Please enter your current password to continue.',
        variant: 'destructive',
      });
      return false;
    }

    if (password !== confirmPassword) {
      toast({
        title: 'Error',
        description: 'Passwords do not match',
        variant: 'destructive',
      });
      return false;
    }

    const newPasswordErr = passwordError(password, { required: true, label: 'Password' });
    if (newPasswordErr) {
      toast({
        title: 'Error',
        description: newPasswordErr,
        variant: 'destructive',
      });
      return false;
    }

    return true;
  }

  function validatePolicyLimits(policy: {
    fee_percentage?: number | null;
    cutoff_hours_before?: number | null;
  }): boolean {
    const feeErr = numberRangeError(policy.fee_percentage, { ...FORM_LIMITS.feePercent, label: 'Cutting %' });
    const cutoffErr = numberRangeError(policy.cutoff_hours_before, {
      ...FORM_LIMITS.cutoffHours,
      label: 'Minimum notice hours',
    });
    const err = feeErr || cutoffErr;
    if (err) {
      toast({ title: 'Invalid value', description: err, variant: 'destructive' });
      return false;
    }
    return true;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validatePasswordForm()) return;
    setPasswordConfirmOpen(true);
  }

  async function confirmPasswordChange() {
    if (!selectedSalonId) {
      toast({
        title: 'Select a branch first',
        description: 'Choose one branch in the sidebar, then update the password.',
        variant: 'destructive',
      });
      setPasswordConfirmOpen(false);
      return;
    }

    setLoading(true);
    try {
      if (!user?.email) {
        throw new Error('Unable to verify your account. Please sign in again and retry.');
      }

      if (isHQ) {
        // HQ: password applies to the selected branch's Branch Admin (or HQ account if HQ salon).
        await api.setSalonAdminPassword(selectedSalonId, oldPassword, password);
      } else {
        // Branch manager: update their own login password.
        await api.changePassword(oldPassword, password);
      }

      toast({
        title: 'Password updated',
        description: isHQ
          ? `Password for ${branchLabel} has been updated.`
          : 'Your password has been updated.',
      });

      setOldPassword('');
      setPassword('');
      setConfirmPassword('');
      setPasswordConfirmOpen(false);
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

  async function handleSaveCancellationPolicy() {
    if (!requireBranch('update cancellation policy')) return;
    if (!salonId || !cancellationPolicy.data) return;

    const payload = cancellationPolicy.data;
    if (!validatePolicyLimits(payload)) return;

    setCancellationPolicy((prev) => ({ ...prev, saving: true }));
    try {
      const saved = (await api.savePolicies(
        {
          cancellation: {
            fee_policy_enabled: Boolean(payload.fee_policy_enabled),
            fee_window_hours: payload.fee_window_hours ?? null,
            fee_percentage: payload.fee_percentage ?? null,
            cutoff_policy_enabled: Boolean(payload.cutoff_policy_enabled),
            cutoff_hours_before: payload.cutoff_hours_before ?? null,
          },
        },
        salonId
      )) as { cancellation?: CancellationPolicy };

      setCancellationPolicy({
        data: (saved.cancellation as CancellationPolicy) || payload,
        loading: false,
        saving: false,
      });

      toast({
        title: 'Cancellation policy saved',
        description: 'Your cancellation rules have been updated.',
      });
    } catch (error: any) {
      console.error('Failed to save cancellation policy:', error);
      setCancellationPolicy((prev) => ({ ...prev, saving: false }));
      toast({
        title: 'Error',
        description: error.message || 'Unable to save cancellation policy.',
        variant: 'destructive',
      });
    }
  }

  async function handleSaveReschedulePolicy() {
    if (!requireBranch('update reschedule policy')) return;
    if (!salonId || !reschedulePolicy.data) return;

    const payload = reschedulePolicy.data;
    if (!validatePolicyLimits(payload)) return;

    setReschedulePolicy((prev) => ({ ...prev, saving: true }));
    try {
      const saved = (await api.savePolicies(
        {
          reschedule: {
            fee_policy_enabled: Boolean(payload.fee_policy_enabled),
            fee_window_hours: payload.fee_window_hours ?? null,
            fee_percentage: payload.fee_percentage ?? null,
            cutoff_policy_enabled: Boolean(payload.cutoff_policy_enabled),
            cutoff_hours_before: payload.cutoff_hours_before ?? null,
            max_reschedules_enabled: Boolean(payload.max_reschedules_enabled),
            max_reschedules: payload.max_reschedules ?? null,
          },
        },
        salonId
      )) as { reschedule?: ReschedulePolicy };

      setReschedulePolicy({
        data: (saved.reschedule as ReschedulePolicy) || payload,
        loading: false,
        saving: false,
      });

      toast({
        title: 'Reschedule policy saved',
        description: 'Your reschedule rules have been updated.',
      });
    } catch (error: any) {
      console.error('Failed to save reschedule policy:', error);
      setReschedulePolicy((prev) => ({ ...prev, saving: false }));
      toast({
        title: 'Error',
        description: error.message || 'Unable to save reschedule policy.',
        variant: 'destructive',
      });
    }
  }

  async function handleSaveMissedPolicy() {
    if (!requireBranch('update missed policy')) return;
    if (!salonId || !missedPolicy.data) return;

    const payload = missedPolicy.data;
    const feeErr = numberRangeError(payload.fee_percentage, {
      ...FORM_LIMITS.feePercent,
      label: 'Missed fee %',
    });
    if (feeErr) {
      toast({ title: 'Invalid value', description: feeErr, variant: 'destructive' });
      return;
    }

    setMissedPolicy((prev) => ({ ...prev, saving: true }));
    try {
      const saved = (await api.savePolicies(
        {
          missed: {
            fee_policy_enabled: Boolean(payload.fee_policy_enabled),
            fee_percentage: payload.fee_percentage ?? 10,
          },
        },
        salonId
      )) as { missed?: MissedPolicy };

      setMissedPolicy({
        data: (saved.missed as MissedPolicy) || payload,
        loading: false,
        saving: false,
      });

      toast({
        title: 'Missed policy saved',
        description: 'Your missed / no-show fee rules have been updated.',
      });
    } catch (error: any) {
      console.error('Failed to save missed policy:', error);
      setMissedPolicy((prev) => ({ ...prev, saving: false }));
      toast({
        title: 'Error',
        description: error.message || 'Unable to save missed policy.',
        variant: 'destructive',
      });
    }
  }

  async function handleSaveTaxPolicy() {
    if (!requireBranch('update tax policy')) return;
    if (!salonId || !taxPolicy.data) return;

    const payload = taxPolicy.data;

    setTaxPolicy((prev) => ({ ...prev, saving: true }));
    try {
      const saved = (await api.savePolicies(
        {
          tax: {
            tax_enabled: Boolean(payload.tax_enabled),
            tax_percentage: Number(payload.tax_percentage ?? 0),
          },
        },
        salonId
      )) as { tax?: TaxPolicy };

      setTaxPolicy({
        data: (saved.tax as TaxPolicy) || payload,
        loading: false,
        saving: false,
      });

      toast({
        title: 'Tax policy saved',
        description: 'Your tax settings have been updated.',
      });
    } catch (error: any) {
      console.error('Failed to save tax policy:', error);
      setTaxPolicy((prev) => ({ ...prev, saving: false }));
      toast({
        title: 'Error',
        description: error.message || 'Unable to save tax policy.',
        variant: 'destructive',
      });
    }
  }

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        {/* Page header */}
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
            Settings
          </h1>
          <p className="text-sm text-slate-500">
            {selectedSalon
              ? `Currency, account password, and cancellation, reschedule, and tax rules for ${selectedSalon.name}.`
              : viewingAll
                ? 'All branches is selected. Choose one branch in the sidebar to update currency, password, or policies.'
                : 'Manage your preferences and account settings'}
          </p>
        </div>

        <BranchCurrencySettings />
        <HqExchangeRatesSettings />

        {/* Password Settings */}
        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                <KeyRound className="h-4 w-4" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  {isHQ ? 'Reset Selected Branch Password' : 'Password'}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedSalon
                    ? isHQ
                      ? selectedIsHq
                        ? `Update the HQ admin login password for ${branchLabel}.`
                        : `Update the login password for ${branchLabel}'s Branch Admin.`
                      : `Manage the login password for ${branchLabel}.`
                    : 'Select a branch in the sidebar to update that branch admin password.'}
                </p>
              </div>
            </div>
          </div>
          <CardContent className="px-4 sm:px-5 py-4 sm:py-5">
            <form onSubmit={handleSubmit} className="space-y-5 sm:space-y-6">
              <div className="grid gap-4">
                <div className="space-y-2">
                  <Label htmlFor="oldPassword">
                    {isHQ ? 'HQ Admin Password' : 'Current Password'}
                  </Label>
                  <div className="relative">
                    <Input
                      id="oldPassword"
                      type={showOldPassword ? 'text' : 'password'}
                      placeholder={isHQ ? 'Enter HQ admin password' : 'Enter current password'}
                      value={oldPassword}
                      onFocus={() => {
                        if (policiesLocked) requireBranch('update password');
                      }}
                      onChange={(e) => {
                        if (policiesLocked) return;
                        setOldPassword(e.target.value);
                      }}
                      required
                      disabled={loading}
                      className="pr-12 h-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                      onClick={() => {
                        if (!requireBranch('update password')) return;
                        setShowOldPassword(!showOldPassword);
                      }}
                      disabled={loading}
                    >
                      {showOldPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="password">New Password</Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Create a new password"
                        value={password}
                        onFocus={() => {
                          if (policiesLocked) requireBranch('update password');
                        }}
                        onChange={(e) => {
                          if (policiesLocked) return;
                          setPassword(clampText(e.target.value, FORM_LIMITS.password.max));
                        }}
                        maxLength={FORM_LIMITS.password.max}
                        required
                        disabled={loading}
                        className="pr-12 h-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                        onClick={() => {
                          if (!requireBranch('update password')) return;
                          setShowPassword(!showPassword);
                        }}
                        disabled={loading}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-slate-500">
                      Use at least {FORM_LIMITS.password.min} characters, mixing letters and numbers.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword">Confirm New Password</Label>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Re-enter new password"
                        value={confirmPassword}
                        onFocus={() => {
                          if (policiesLocked) requireBranch('update password');
                        }}
                        onChange={(e) => {
                          if (policiesLocked) return;
                          setConfirmPassword(clampText(e.target.value, FORM_LIMITS.password.max));
                        }}
                        maxLength={FORM_LIMITS.password.max}
                        required
                        disabled={loading}
                        className="pr-12 h-10 rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                        onClick={() => {
                          if (!requireBranch('update password')) return;
                          setShowConfirmPassword(!showConfirmPassword);
                        }}
                        disabled={loading}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-t border-[var(--admin-border)] pt-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">Need help?</p>
                  <p className="text-xs text-slate-500">
                    {isHQ
                      ? 'Enter your HQ password above to authorize changing the selected branch admin password.'
                      : 'Contact your administrator if you can no longer access this account.'}
                  </p>
                </div>
                <Button
                  type="submit"
                  className="md:w-auto w-full h-9 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                  disabled={loading || policiesLocked}
                >
                  {loading
                    ? 'Updating…'
                    : isHQ
                      ? 'Reset Branch Password'
                      : 'Update Password'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <AlertDialog open={passwordConfirmOpen} onOpenChange={setPasswordConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {isHQ ? `Reset password for ${branchLabel}?` : `Change password for ${branchLabel}?`}
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-2">
                <span className="block">
                  {isHQ
                    ? selectedIsHq
                      ? `This will change the HQ admin login password for ${branchLabel}.`
                      : `This will change the login password for ${branchLabel}'s Branch Admin. They will need the new password to sign in.`
                    : `This will change the login password for ${branchLabel}.`}
                </span>
                <span className="block text-slate-600">
                  Confirm only if you intend to update access for this selected branch.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={loading}
                className="bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                onClick={(e) => {
                  e.preventDefault();
                  void confirmPasswordChange();
                }}
              >
                {loading ? 'Updating…' : 'Yes, change password'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Policies Section */}
        <div className="space-y-3 sm:space-y-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Policies</h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Configure {selectedSalon ? `${selectedSalon.name}'s` : "this branch's"} cancellation,
              reschedule, missed, and tax rules.
            </p>
          </div>

          {/* Cancellation Policy */}
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Shield className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    Cancellation Policy
                  </h3>
                  <p className="text-xs text-slate-500">
                    Configure how late cancellations are charged and when they are allowed.
                  </p>
                </div>
              </div>
            </div>
            <CardContent className="px-4 sm:px-5 py-4 sm:py-5 space-y-4">
              {policiesLocked ? (
                <button
                  type="button"
                  onClick={() => requireBranch('update cancellation policy')}
                  className="w-full text-left rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3 text-xs text-slate-600 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)]/40 transition-colors"
                >
                  Select a branch to view and edit cancellation policy.
                </button>
              ) : policiesLoading || cancellationPolicy.loading || !cancellationPolicy.data ? (
                <p className="text-xs text-slate-500">Loading cancellation policy…</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            Charge for late cancellation
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Apply a percentage cut if the customer cancels close to the appointment.
                          </p>
                        </div>
                        <Switch
                          checked={Boolean(cancellationPolicy.data.fee_policy_enabled)}
                          onCheckedChange={(checked) =>
                            setCancellationPolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? { ...prev.data, fee_policy_enabled: checked }
                                : prev.data,
                            }))
                          }
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 pl-0.5">
                        <div className="space-y-1.5">
                          <Label className="text-[11px] text-slate-600">
                            Fee applies within Hours
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            value={cancellationPolicy.data.fee_window_hours ?? ''}
                            onChange={(e) =>
                              setCancellationPolicy((prev) => ({
                                ...prev,
                                data: prev.data
                                  ? {
                                      ...prev.data,
                                      fee_window_hours:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : prev.data,
                              }))
                            }
                            placeholder="e.g. 24"
                            className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                            disabled={!cancellationPolicy.data.fee_policy_enabled}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] text-slate-600">Cutting %</Label>
                          <Input
                            type="number"
                            min={FORM_LIMITS.feePercent.min}
                            max={FORM_LIMITS.feePercent.max}
                            step={0.1}
                            value={cancellationPolicy.data.fee_percentage ?? ''}
                            onChange={(e) =>
                              setCancellationPolicy((prev) => ({
                                ...prev,
                                data: prev.data
                                  ? {
                                      ...prev.data,
                                      fee_percentage:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : prev.data,
                              }))
                            }
                            placeholder="e.g. 50"
                            className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                            disabled={!cancellationPolicy.data.fee_policy_enabled}
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Example: Within 24 hours before the appointment, 50% of the amount will be
                        deducted on cancellation.
                      </p>
                    </div>

                    <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            Cancellation allowed until
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Block cancellations inside the last hours before appointment.
                          </p>
                        </div>
                        <Switch
                          checked={Boolean(cancellationPolicy.data.cutoff_policy_enabled)}
                          onCheckedChange={(checked) =>
                            setCancellationPolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? { ...prev.data, cutoff_policy_enabled: checked }
                                : prev.data,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5 pl-0.5">
                        <Label className="text-[11px] text-slate-600">
                          Minimum notice required (hours before appointment)
                        </Label>
                        <Input
                          type="number"
                          min={FORM_LIMITS.cutoffHours.min}
                          max={FORM_LIMITS.cutoffHours.max}
                          value={cancellationPolicy.data.cutoff_hours_before ?? ''}
                          onChange={(e) =>
                            setCancellationPolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? {
                                    ...prev.data,
                                    cutoff_hours_before:
                                      e.target.value === '' ? null : Number(e.target.value),
                                  }
                                : prev.data,
                            }))
                          }
                          placeholder="e.g. 1"
                          className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                          disabled={!cancellationPolicy.data.cutoff_policy_enabled}
                        />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Example: Cancellation is only allowed up to 1 hour before the appointment
                        time.
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      className="h-9 text-xs rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                      onClick={handleSaveCancellationPolicy}
                      disabled={cancellationPolicy.saving || policiesLoading || policiesLocked}
                    >
                      {cancellationPolicy.saving ? 'Saving…' : 'Save Cancellation Policy'}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Reschedule Policy */}
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    Reschedule Policy
                  </h3>
                  <p className="text-xs text-slate-500">
                    Control how customers can reschedule appointments.
                  </p>
                </div>
              </div>
            </div>
            <CardContent className="px-4 sm:px-5 py-4 sm:py-5 space-y-4">
              {policiesLocked ? (
                <button
                  type="button"
                  onClick={() => requireBranch('update reschedule policy')}
                  className="w-full text-left rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3 text-xs text-slate-600 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)]/40 transition-colors"
                >
                  Select a branch to view and edit reschedule policy.
                </button>
              ) : policiesLoading || reschedulePolicy.loading || !reschedulePolicy.data ? (
                <p className="text-xs text-slate-500">Loading reschedule policy…</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            Charge for late reschedule
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Apply a percentage cut if rescheduled close to the appointment.
                          </p>
                        </div>
                        <Switch
                          checked={Boolean(reschedulePolicy.data.fee_policy_enabled)}
                          onCheckedChange={(checked) =>
                            setReschedulePolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? { ...prev.data, fee_policy_enabled: checked }
                                : prev.data,
                            }))
                          }
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 pl-0.5">
                        <div className="space-y-1.5">
                          <Label className="text-[11px] text-slate-600">
                            Fee applies within Hours
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            value={reschedulePolicy.data.fee_window_hours ?? ''}
                            onChange={(e) =>
                              setReschedulePolicy((prev) => ({
                                ...prev,
                                data: prev.data
                                  ? {
                                      ...prev.data,
                                      fee_window_hours:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : prev.data,
                              }))
                            }
                            placeholder="e.g. 24"
                            className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                            disabled={!reschedulePolicy.data.fee_policy_enabled}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] text-slate-600">Cutting %</Label>
                          <Input
                            type="number"
                            min={FORM_LIMITS.feePercent.min}
                            max={FORM_LIMITS.feePercent.max}
                            step={0.1}
                            value={reschedulePolicy.data.fee_percentage ?? ''}
                            onChange={(e) =>
                              setReschedulePolicy((prev) => ({
                                ...prev,
                                data: prev.data
                                  ? {
                                      ...prev.data,
                                      fee_percentage:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : prev.data,
                              }))
                            }
                            placeholder="e.g. 30"
                            className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                            disabled={!reschedulePolicy.data.fee_policy_enabled}
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Example: Within 24 hours before the appointment, 30% of the amount will be
                        charged on reschedule.
                      </p>
                    </div>

                    <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            Reschedule allowed until
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Block reschedules inside the last hours before appointment.
                          </p>
                        </div>
                        <Switch
                          checked={Boolean(reschedulePolicy.data.cutoff_policy_enabled)}
                          onCheckedChange={(checked) =>
                            setReschedulePolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? { ...prev.data, cutoff_policy_enabled: checked }
                                : prev.data,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5 pl-0.5">
                        <Label className="text-[11px] text-slate-600">
                          Minimum notice required (hours before appointment)
                        </Label>
                        <Input
                          type="number"
                          min={FORM_LIMITS.cutoffHours.min}
                          max={FORM_LIMITS.cutoffHours.max}
                          value={reschedulePolicy.data.cutoff_hours_before ?? ''}
                          onChange={(e) =>
                            setReschedulePolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? {
                                    ...prev.data,
                                    cutoff_hours_before:
                                      e.target.value === '' ? null : Number(e.target.value),
                                  }
                                : prev.data,
                            }))
                          }
                          placeholder="e.g. 1"
                          className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                          disabled={!reschedulePolicy.data.cutoff_policy_enabled}
                        />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Example: Reschedule is only allowed up to 1 hour before the appointment
                        time.
                      </p>
                    </div>

                    <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">
                            Limit number of reschedules
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Prevent customers from rescheduling the same appointment too many times.
                          </p>
                        </div>
                        <Switch
                          checked={Boolean(reschedulePolicy.data.max_reschedules_enabled)}
                          onCheckedChange={(checked) =>
                            setReschedulePolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? { ...prev.data, max_reschedules_enabled: checked }
                                : prev.data,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5 pl-0.5">
                        <Label className="text-[11px] text-slate-600">
                          Maximum reschedules per appointment
                        </Label>
                        <Input
                          type="number"
                          min={1}
                          value={reschedulePolicy.data.max_reschedules ?? ''}
                          onChange={(e) =>
                            setReschedulePolicy((prev) => ({
                              ...prev,
                              data: prev.data
                                ? {
                                    ...prev.data,
                                    max_reschedules:
                                      e.target.value === '' ? null : Number(e.target.value),
                                  }
                                : prev.data,
                            }))
                          }
                          placeholder="e.g. 1"
                          className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                          disabled={!reschedulePolicy.data.max_reschedules_enabled}
                        />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Example: If set to 1, each appointment can only be rescheduled once.
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      className="h-9 text-xs rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                      onClick={handleSaveReschedulePolicy}
                      disabled={reschedulePolicy.saving || policiesLoading || policiesLocked}
                    >
                      {reschedulePolicy.saving ? 'Saving…' : 'Save Reschedule Policy'}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Missed Policy */}
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <UserX className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    Missed Policy
                  </h3>
                  <p className="text-xs text-slate-500">
                    Fee charged when an appointment is marked as missed / no-show. Default is 10%.
                  </p>
                </div>
              </div>
            </div>
            <CardContent className="px-4 sm:px-5 py-4 sm:py-5 space-y-4">
              {policiesLocked ? (
                <button
                  type="button"
                  onClick={() => requireBranch('update missed policy')}
                  className="w-full text-left rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3 text-xs text-slate-600 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)]/40 transition-colors"
                >
                  Select a branch to view and edit missed policy.
                </button>
              ) : policiesLoading || missedPolicy.loading || !missedPolicy.data ? (
                <p className="text-xs text-slate-500">Loading missed policy…</p>
              ) : (
                <>
                  <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5 max-w-md">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-slate-800">
                          Charge for missed appointments
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Card: keep this % and refund the rest. Cash: create an outstanding due for
                          this %.
                        </p>
                      </div>
                      <Switch
                        checked={Boolean(missedPolicy.data.fee_policy_enabled)}
                        onCheckedChange={(checked) =>
                          setMissedPolicy((prev) => ({
                            ...prev,
                            data: prev.data
                              ? { ...prev.data, fee_policy_enabled: checked }
                              : prev.data,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5 pl-0.5">
                      <Label className="text-[11px] text-slate-600">Missed fee %</Label>
                      <Input
                        type="number"
                        min={FORM_LIMITS.feePercent.min}
                        max={FORM_LIMITS.feePercent.max}
                        step={0.1}
                        value={missedPolicy.data.fee_percentage ?? ''}
                        onChange={(e) =>
                          setMissedPolicy((prev) => ({
                            ...prev,
                            data: prev.data
                              ? {
                                  ...prev.data,
                                  fee_percentage:
                                    e.target.value === '' ? null : Number(e.target.value),
                                }
                              : prev.data,
                          }))
                        }
                        placeholder="e.g. 10"
                        className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                        disabled={!missedPolicy.data.fee_policy_enabled}
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Example: At 10%, a $100 booking keeps $10 as the missed fee and refunds $90 on
                      card (or records $10 outstanding for cash).
                    </p>
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      className="h-9 text-xs rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                      onClick={handleSaveMissedPolicy}
                      disabled={missedPolicy.saving || policiesLoading || policiesLocked}
                    >
                      {missedPolicy.saving ? 'Saving…' : 'Save Missed Policy'}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Tax Policy */}
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                  <Percent className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                    Tax Policy
                  </h3>
                  <p className="text-xs text-slate-500">
                    Configure a tax percentage for this branch’s services and payments.
                  </p>
                </div>
              </div>
            </div>
            <CardContent className="px-4 sm:px-5 py-4 sm:py-5 space-y-4">
              {policiesLocked ? (
                <button
                  type="button"
                  onClick={() => requireBranch('update tax policy')}
                  className="w-full text-left rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3 text-xs text-slate-600 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)]/40 transition-colors"
                >
                  Select a branch to view and edit tax policy.
                </button>
              ) : policiesLoading || taxPolicy.loading || !taxPolicy.data ? (
                <p className="text-xs text-slate-500">Loading tax policy…</p>
              ) : (
                <>
                  <div className="space-y-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-slate-800">Enable tax</p>
                        <p className="text-[10px] text-slate-500">
                          Apply a percentage tax on applicable amounts.
                        </p>
                      </div>
                      <Switch
                        checked={Boolean(taxPolicy.data.tax_enabled)}
                        onCheckedChange={(checked) =>
                          setTaxPolicy((prev) => ({
                            ...prev,
                            data: prev.data ? { ...prev.data, tax_enabled: checked } : prev.data,
                          }))
                        }
                      />
                    </div>

                    <div className="space-y-1.5 pl-0.5">
                      <Label className="text-[11px] text-slate-600">Tax %</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step={0.1}
                        value={taxPolicy.data.tax_percentage ?? ''}
                        onChange={(e) =>
                          setTaxPolicy((prev) => ({
                            ...prev,
                            data: prev.data
                              ? {
                                  ...prev.data,
                                  tax_percentage:
                                    e.target.value === '' ? 0 : Number(e.target.value),
                                }
                              : prev.data,
                          }))
                        }
                        placeholder="e.g. 15"
                        className="h-9 text-xs rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                        disabled={!taxPolicy.data.tax_enabled}
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Example: Set 15 to apply a 15% tax on the configured amounts.
                    </p>
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      className="h-9 text-xs rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                      onClick={handleSaveTaxPolicy}
                      disabled={taxPolicy.saving || policiesLoading || policiesLocked}
                    >
                      {taxPolicy.saving ? 'Saving…' : 'Save Tax Policy'}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
