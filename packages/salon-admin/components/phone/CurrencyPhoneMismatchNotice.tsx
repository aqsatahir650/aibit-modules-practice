'use client';

import type { CountryCode } from 'libphonenumber-js';
import { AlertTriangle } from 'lucide-react';
import { useCurrency } from '@/lib/currency-context';
import {
  isPhoneCountryCurrencyMismatch,
  phoneCurrencyMismatchMessage,
} from '@/lib/phone-utils';
import { cn } from '@/lib/utils';

type CurrencyPhoneMismatchNoticeProps = {
  phone?: string | null;
  phoneCountry?: CountryCode | string | null;
  className?: string;
};

/**
 * Warn when a saved/typed phone country does not match Settings currency.
 * Does not change the number — only informs the admin.
 */
export function CurrencyPhoneMismatchNotice({
  phone,
  phoneCountry,
  className,
}: CurrencyPhoneMismatchNoticeProps) {
  const { selectedCurrency } = useCurrency();

  if (!isPhoneCountryCurrencyMismatch(phone, phoneCountry, selectedCurrency)) {
    return null;
  }

  return (
    <div
      role="status"
      className={cn(
        'flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] sm:text-xs text-amber-900',
        className
      )}
    >
      <AlertTriangle className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 mt-0.5 text-amber-600" />
      <p className="leading-snug">
        {phoneCurrencyMismatchMessage(phoneCountry, selectedCurrency)}
      </p>
    </div>
  );
}
