'use client';

import { forwardRef, useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import 'react-phone-number-input/style.css';
import { resolveCountryCode } from '@/lib/phone-utils';
import { useDefaultPhoneCountry } from '@/hooks/useDefaultPhoneCountry';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';
import {
  FORM_LIMITS,
  clampText,
  isValidEmailAddress,
  lettersNameError,
  passwordError,
} from '@/lib/form-limits';
import { cn } from '@/lib/utils';

const PhoneInputField = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex-1 min-w-0 bg-transparent border-0 outline-none shadow-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none text-sm h-9 px-1',
        className
      )}
      {...props}
    />
  )
);
PhoneInputField.displayName = 'PhoneInputField';

export type BranchManagerRecord = {
  adminId: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  countryCode: CountryCode;
};

export type ManagerDialogMode = 'add' | 'edit' | 'replace';

type FormState = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  phone: string;
  countryCode: CountryCode;
};

function emptyManagerForm(countryCode: CountryCode): FormState {
  return {
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
    countryCode,
  };
}

export type BranchManagerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ManagerDialogMode;
  branchName: string;
  existing?: BranchManagerRecord | null;
  saving?: boolean;
  onSubmit: (data: FormState, mode: ManagerDialogMode) => Promise<void>;
};

function fieldLabel(text: string, required?: boolean, hint?: string) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label className="text-xs font-medium">{text}</Label>
      <span className="text-[10px] text-slate-400 shrink-0">
        {hint || (required ? 'Required' : 'Optional')}
      </span>
    </div>
  );
}

export function BranchManagerDialog({
  open,
  onOpenChange,
  mode,
  branchName,
  existing,
  saving = false,
  onSubmit,
}: BranchManagerDialogProps) {
  const defaultPhoneCountry = useDefaultPhoneCountry();
  const [form, setForm] = useState<FormState>(() => emptyManagerForm('US'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const errorClass = 'border-red-500 focus-visible:ring-red-500';

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && existing) {
      setForm({
        name: existing.name || '',
        email: existing.email || '',
        password: '',
        confirmPassword: '',
        phone: existing.phone || '',
        countryCode:
          existing.countryCode ||
          resolveCountryCode(null, existing.phone, defaultPhoneCountry),
      });
    } else {
      setForm(emptyManagerForm(defaultPhoneCountry));
    }
    setErrors({});
  }, [open, mode, existing, defaultPhoneCountry]);

  useEffect(() => {
    if (!open) return;
    setForm((prev) => {
      if (prev.phone.trim() || prev.countryCode === defaultPhoneCountry) return prev;
      return { ...prev, countryCode: defaultPhoneCountry };
    });
  }, [defaultPhoneCountry, open]);

  const title =
    mode === 'edit'
      ? 'Edit manager access'
      : mode === 'replace'
        ? 'Replace branch manager'
        : 'Add branch manager';

  const description =
    mode === 'edit'
      ? `Update login and contact details for the manager of ${branchName}. This is separate from the branch contact email.`
      : mode === 'replace'
        ? `Create a new manager account for ${branchName}. Use this when you need a completely new login.`
        : `Create the dashboard login for the manager of ${branchName}. This email is for signing in — not the branch contact email.`;

  function validate(): boolean {
    const next: Record<string, string> = {};
    const nameErr = lettersNameError(form.name, {
      required: true,
      min: FORM_LIMITS.name.min,
      max: FORM_LIMITS.name.max,
      label: 'Manager name',
    });
    if (nameErr) next.name = nameErr;

    if (!form.email.trim()) next.email = 'Login email is required';
    else if (!isValidEmailAddress(form.email)) {
      next.email = 'Enter a valid email';
    }

    if (mode === 'edit') {
      if (form.password || form.confirmPassword) {
        const pwdErr = passwordError(form.password, { required: true });
        if (pwdErr) next.password = pwdErr;
        if (form.password !== form.confirmPassword) {
          next.confirmPassword = 'Passwords do not match';
        }
      }
    } else {
      const pwdErr = passwordError(form.password, { required: true });
      if (pwdErr) next.password = pwdErr;
      if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!validate()) return;
    await onSubmit(form, mode);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-2 border-b border-slate-100">
          <DialogHeader className="space-y-1">
            <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {description}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
            {mode === 'replace' && existing && (
              <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                Replacing <span className="font-medium">{existing.name}</span>
                {existing.email ? ` (${existing.email})` : ''}. A new login will be created for this
                branch.
              </div>
            )}

            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Account details
              </p>
              <div className="space-y-1">
                {fieldLabel('Full name', true)}
                <Input
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      name: clampText(e.target.value, FORM_LIMITS.name.max),
                    }))
                  }
                  placeholder="Sara Ahmed"
                  maxLength={FORM_LIMITS.name.max}
                  className={`text-sm h-9 ${errors.name ? errorClass : ''}`}
                />
                {errors.name && (
                  <p className="text-[11px] leading-tight text-red-600">{errors.name}</p>
                )}
              </div>

              <div className="space-y-1">
                {fieldLabel('Login email', true)}
                <Input
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={form.email}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      email: clampText(e.target.value, FORM_LIMITS.email.max),
                    }))
                  }
                  placeholder="manager@yourbranch.com"
                  maxLength={FORM_LIMITS.email.max}
                  className={`text-sm h-9 ${errors.email ? errorClass : ''}`}
                />
                <p className="text-[10px] text-slate-400">
                  Used only to sign in to the admin dashboard — not shown as the branch contact email.
                </p>
                {errors.email && (
                  <p className="text-[11px] leading-tight text-red-600">{errors.email}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  {fieldLabel(
                    mode === 'edit' ? 'New password' : 'Password',
                    mode !== 'edit',
                    mode === 'edit' ? 'Leave blank to keep' : 'Required'
                  )}
                  <Input
                    type="password"
                    value={form.password}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        password: clampText(e.target.value, FORM_LIMITS.password.max),
                      }))
                    }
                    placeholder={`Min. ${FORM_LIMITS.password.min} characters`}
                    maxLength={FORM_LIMITS.password.max}
                    className={`text-sm h-9 ${errors.password ? errorClass : ''}`}
                  />
                  {errors.password && (
                    <p className="text-[11px] leading-tight text-red-600">{errors.password}</p>
                  )}
                </div>
                <div className="space-y-1">
                  {fieldLabel(
                    'Confirm password',
                    mode !== 'edit',
                    mode === 'edit' ? 'If changing' : 'Required'
                  )}
                  <Input
                    type="password"
                    value={form.confirmPassword}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        confirmPassword: clampText(e.target.value, FORM_LIMITS.password.max),
                      }))
                    }
                    maxLength={FORM_LIMITS.password.max}
                    placeholder="Re-enter password"
                    className={`text-sm h-9 ${errors.confirmPassword ? errorClass : ''}`}
                  />
                  {errors.confirmPassword && (
                    <p className="text-[11px] leading-tight text-red-600">
                      {errors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1 border-t border-slate-100">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Contact
              </p>
              <div className="space-y-1">
                {fieldLabel('Phone number')}
                <div className="rounded-md border border-input px-2 py-0.5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                  <PhoneInput
                    international
                    withCountryCallingCode
                    country={form.countryCode}
                    defaultCountry={form.countryCode || defaultPhoneCountry}
                    value={form.phone || undefined}
                    onCountryChange={(nextCountry) => {
                      if (nextCountry) setForm((prev) => ({ ...prev, countryCode: nextCountry }));
                    }}
                    onChange={(value) => setForm((prev) => ({ ...prev, phone: value || '' }))}
                    inputComponent={PhoneInputField}
                    countrySelectProps={{ className: 'text-xs font-medium text-slate-700' }}
                    numberInputProps={{ className: 'text-sm', name: 'manager-dialog-phone' }}
                  />
                </div>
                <CurrencyPhoneMismatchNotice
                  phone={form.phone}
                  phoneCountry={form.countryCode}
                />
              </div>
            </div>
          </div>

          <div className="shrink-0 border-t border-slate-200 px-4 sm:px-5 py-3 flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              className="w-full sm:w-auto text-xs h-8"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="w-full sm:w-auto text-xs h-8">
              {saving
                ? 'Saving…'
                : mode === 'edit'
                  ? 'Save manager'
                  : mode === 'replace'
                    ? 'Create & replace'
                    : 'Add manager'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
