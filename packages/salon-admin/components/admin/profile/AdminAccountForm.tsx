import { useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import PhoneInput from 'react-phone-number-input';
import type { CountryCode } from 'libphonenumber-js';
import 'react-phone-number-input/style.css';
import { FORM_LIMITS, clampText, lettersNameError } from '@/lib/form-limits';
import {
  DEFAULT_COUNTRY,
  applyPhoneFieldChange,
  rebuildPhoneForCountry,
  validateNationalPhoneLength,
} from '@/lib/phone-utils';
import { LimitedPhoneInputField } from '@/components/phone/LimitedPhoneInputField';
import { CurrencyPhoneMismatchNotice } from '@/components/phone/CurrencyPhoneMismatchNotice';

interface AdminAccountFormProps {
  initialFullName: string;
  email: string;
  phone: string;
  defaultCountry: CountryCode;
  saving?: boolean;
  onSubmit: (values: { fullName: string; phone: string; defaultCountry: CountryCode }) => Promise<void>;
}

export function AdminAccountForm({
  initialFullName,
  email,
  phone,
  defaultCountry,
  saving = false,
  onSubmit,
}: AdminAccountFormProps) {
  const [fullName, setFullName] = useState(initialFullName);
  const [phoneValue, setPhoneValue] = useState(phone);
  const [country, setCountry] = useState<CountryCode>(defaultCountry || DEFAULT_COUNTRY);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countryRef = useRef<CountryCode>(defaultCountry || DEFAULT_COUNTRY);
  const ignoreOnChangeCountryRef = useRef(false);

  useEffect(() => {
    setFullName(initialFullName);
  }, [initialFullName]);

  useEffect(() => {
    setPhoneValue(phone);
  }, [phone]);

  useEffect(() => {
    const next = defaultCountry || DEFAULT_COUNTRY;
    countryRef.current = next;
    setCountry(next);
  }, [defaultCountry]);

  const hasChanges =
    fullName !== initialFullName || phoneValue !== phone || country !== defaultCountry;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hasChanges) return;

    const trimmedName = fullName.trim();
    const trimmedPhone = phoneValue?.trim() || '';

    if (!trimmedName) {
      setError('Display Name is required');
      return;
    }

    const nameLimitErr = lettersNameError(trimmedName, {
      required: true,
      ...FORM_LIMITS.name,
      label: 'Display Name',
    });
    if (nameLimitErr) {
      setError(nameLimitErr);
      return;
    }

    const phoneErr = validateNationalPhoneLength(trimmedPhone, {
      required: true,
      country: country || undefined,
    });
    if (phoneErr) {
      setError(phoneErr);
      return;
    }

    setError(null);
    setTouched(false);
    await onSubmit({
      fullName: trimmedName,
      phone: trimmedPhone,
      defaultCountry: country,
    });
  }

  return (
    <Card className="border-[var(--admin-border)] shadow-sm h-full">
      <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 sm:gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Account Identity
            </CardTitle>
            <p className="text-xs text-slate-500 mt-1">
              Update how your admin account appears in the workspace.
            </p>
          </div>
          <Button
            type="submit"
            form="admin-account-form"
            size="sm"
            disabled={saving || !hasChanges}
            className="w-full sm:w-auto h-9 rounded-lg text-xs bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="px-4 sm:px-5 py-4 sm:py-5">
        <form id="admin-account-form" onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="full_name" className="text-xs font-semibold text-slate-600">
              Display Name
            </Label>
            <Input
              id="full_name"
              value={fullName}
              maxLength={FORM_LIMITS.name.max}
              onChange={(e) => {
                const value = clampText(e.target.value, FORM_LIMITS.name.max);
                const hasNumbers = /\d/.test(value);
                if (!hasNumbers) {
                  setTouched(true);
                  setFullName(value);
                  setError(null);
                }
              }}
              placeholder="Enter your full name"
              className="h-10 text-sm border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/30"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-semibold text-slate-600">
              Email
            </Label>
            <Input
              id="email"
              value={email}
              disabled
              className="h-10 bg-[var(--admin-canvas)]/60 text-sm border-[var(--admin-border)]"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone" className="text-xs font-semibold text-slate-600">
              Phone
            </Label>
            <div
              className={`rounded-lg border px-2.5 py-1.5 shadow-sm focus-within:ring-2 focus-within:ring-[var(--admin-blue)]/25 focus-within:border-[var(--admin-blue)]/40 ${
                error ? 'border-red-500' : 'border-[var(--admin-border)]'
              }`}
            >
              <PhoneInput
                international
                withCountryCallingCode
                countryCallingCodeEditable={false}
                limitMaxLength
                smartCaret
                country={country || DEFAULT_COUNTRY}
                defaultCountry={country || DEFAULT_COUNTRY}
                value={phoneValue || undefined}
                onCountryChange={(nextCountry) => {
                  if (!nextCountry) return;
                  setTouched(true);
                  ignoreOnChangeCountryRef.current = true;
                  const previous = countryRef.current;
                  countryRef.current = nextCountry;
                  setCountry(nextCountry);
                  setPhoneValue((prev) => rebuildPhoneForCountry(prev, nextCountry, previous));
                  setError(null);
                  // Library may emit onChange in a setTimeout after country change.
                  window.setTimeout(() => {
                    ignoreOnChangeCountryRef.current = false;
                  }, 100);
                }}
                onChange={(value) => {
                  if (ignoreOnChangeCountryRef.current) return;
                  setTouched(true);
                  const next = applyPhoneFieldChange(value, countryRef.current || DEFAULT_COUNTRY);
                  countryRef.current = next.country;
                  setPhoneValue(next.phone);
                  setCountry(next.country);
                  // Live: only surface "too long"; full country check runs on Save.
                  const liveErr = validateNationalPhoneLength(next.phone, {
                    required: false,
                    country: next.country,
                  });
                  setError(liveErr && /too long/i.test(liveErr) ? liveErr : null);
                }}
                inputComponent={LimitedPhoneInputField}
                countrySelectProps={{
                  className: 'text-xs sm:text-sm font-medium text-slate-700',
                }}
                numberInputProps={{
                  name: 'phone',
                  id: 'phone',
                  className: 'text-sm sm:text-base',
                  required: true,
                  'data-phone-country': country || DEFAULT_COUNTRY,
                }}
              />
            </div>
          </div>
          {error && (
            <p className="text-[10px] sm:text-xs text-red-600 font-medium">{error}</p>
          )}
          <CurrencyPhoneMismatchNotice phone={phoneValue} phoneCountry={country} />
          {touched && !hasChanges && !error && (
            <p className="text-[10px] sm:text-xs text-slate-500">No changes to save.</p>
          )}
        </form>
        <style jsx global>{`
          .PhoneInput {
            display: flex;
            align-items: center;
            gap: 0.5rem;
          }
          .PhoneInputCountryIcon {
            border-radius: 9999px;
            overflow: hidden;
          }
          .PhoneInputInternationalIconPhone {
            display: none;
          }
          .PhoneInputCountryIcon--international {
            display: none;
          }
        `}</style>
      </CardContent>
    </Card>
  );
}
