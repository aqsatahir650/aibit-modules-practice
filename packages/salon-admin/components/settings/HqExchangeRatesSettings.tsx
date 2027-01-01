'use client';

import { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import {
  DEFAULT_UNITS_PER_USD,
  convertCurrencyAmount,
  mergeUnitsPerUsd,
} from '@/lib/fx';

const RATE_CURRENCIES = ['PKR', 'GBP', 'EUR', 'JPY', 'CNY', 'INR', 'CAD', 'AUD'] as const;

/**
 * HQ-only: units of each currency per 1 USD.
 * Used solely for All-Branches / brand reporting rollups — never changes POS or payment math.
 */
export function HqExchangeRatesSettings() {
  const { unitsPerUsd, setUnitsPerUsd, selectedCurrency, formatCurrency } = useCurrency();
  const { isHQ, viewingAll, salons } = useSalon();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const canEdit = isHQ || viewingAll;
  const reportingCurrency = selectedCurrency || 'USD';

  const activeCodes = useMemo(() => {
    const set = new Set<string>(RATE_CURRENCIES);
    for (const salon of salons || []) {
      const c = String(salon.currency || '').trim().toUpperCase();
      if (c && c !== 'USD') set.add(c);
    }
    return [...set].sort();
  }, [salons]);

  if (!canEdit) return null;

  const valueFor = (code: string) => {
    if (draft[code] != null) return draft[code];
    const n = Number(unitsPerUsd[code] ?? DEFAULT_UNITS_PER_USD[code] ?? 1);
    return String(n);
  };

  const exampleLocal = 5000;
  const exampleConverted = convertCurrencyAmount(
    exampleLocal,
    'PKR',
    reportingCurrency,
    mergeUnitsPerUsd(unitsPerUsd)
  );

  const handleSave = () => {
    setSaving(true);
    try {
      const next: Record<string, number> = { ...unitsPerUsd, USD: 1 };
      for (const code of activeCodes) {
        const raw = valueFor(code);
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0) {
          toast({
            title: 'Invalid rate',
            description: `${code} must be a positive number (units per 1 USD).`,
            variant: 'destructive',
          });
          return;
        }
        next[code] = n;
      }
      setUnitsPerUsd(next);
      setDraft({});
      toast({
        title: 'Exchange rates saved',
        description: 'All-Branches earnings will use these rates. Branch payments are unchanged.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setUnitsPerUsd({ ...DEFAULT_UNITS_PER_USD });
    setDraft({});
    toast({
      title: 'Rates reset',
      description: 'Restored default units-per-USD rates.',
    });
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="space-y-1">
        <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
          HQ Exchange Rates
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          Enter how many units of each currency equal <strong>1 USD</strong>. Used for All-Branches
          rollups and single-branch UI display when Display currency differs from Stored amounts
          currency. Payment charges are never rewritten.
        </p>
      </div>

      <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white">
          <div className="flex items-start gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue)] text-white flex-shrink-0">
              <ArrowLeftRight className="h-4 w-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-base sm:text-lg font-bold tracking-tight text-[var(--admin-navy)]">
                Reporting conversion
              </h3>
              <p className="text-xs text-slate-500">
                Example: {exampleLocal.toLocaleString()} PKR →{' '}
                {formatCurrency(exampleConverted, reportingCurrency)} (reporting currency{' '}
                {reportingCurrency}).
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeCodes.map((code) => (
              <label key={code} className="space-y-1.5 text-sm">
                <span className="font-medium text-slate-700">
                  1 USD = ? {code}
                </span>
                <Input
                  type="number"
                  min={0.0001}
                  step="any"
                  value={valueFor(code)}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, [code]: e.target.value }))
                  }
                  disabled={saving}
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="bg-[var(--admin-blue)] text-white hover:bg-[var(--admin-blue-strong)]"
            >
              Save rates
            </Button>
            <Button type="button" variant="outline" onClick={handleReset} disabled={saving}>
              Reset defaults
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
