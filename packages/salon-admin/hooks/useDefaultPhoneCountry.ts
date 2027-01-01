'use client';

import { useMemo } from 'react';
import type { CountryCode } from 'libphonenumber-js';
import { useCurrency } from '@/lib/currency-context';
import { countryFromCurrency } from '@/lib/phone-utils';

/**
 * Phone country default for empty/new phone fields — follows Settings currency
 * (e.g. USD → US / +1). Does not rewrite numbers already entered or saved.
 */
export function useDefaultPhoneCountry(): CountryCode {
  const { selectedCurrency } = useCurrency();
  return useMemo(() => countryFromCurrency(selectedCurrency), [selectedCurrency]);
}
