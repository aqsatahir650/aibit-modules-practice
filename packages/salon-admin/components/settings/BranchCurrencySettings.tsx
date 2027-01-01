'use client';

import { useState } from 'react';
import { Banknote } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { cn } from '@/lib/utils';

const ALL_CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: 'Rs' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
] as const;

const QUICK_SELECT = ['USD', 'PKR', 'GBP', 'EUR', 'JPY', 'CNY'] as const;

const PREVIEW_LINES = [
  { label: 'Haircut & Styling', amount: 45.5 },
  { label: 'Full Colour Treatment', amount: 120.19 },
] as const;

const PREVIEW_TOTAL = 165.69;

export function BranchCurrencySettings() {
  const {
    selectedCurrency,
    ledgerCurrency,
    setSelectedCurrency,
    setLedgerCurrency,
    convertFromUSD,
    formatCurrency,
    getCurrencySymbol,
    loading,
  } = useCurrency();
  const { selectedSalon, viewingAll } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const branchLabel = viewingAll
    ? 'a selected branch'
    : selectedSalon?.name ?? 'selected branch';

  const branchBadge = viewingAll
    ? 'Select a branch'
    : selectedSalon?.name ?? 'selected branch';

  const selectedMeta =
    ALL_CURRENCIES.find((c) => c.code === selectedCurrency) ?? ALL_CURRENCIES[0];
  const ledgerMeta =
    ALL_CURRENCIES.find((c) => c.code === ledgerCurrency) ?? ALL_CURRENCIES[0];

  const handleCurrencyChange = async (code: string) => {
    if (code === selectedCurrency || saving || loading) return;
    if (!requireBranch('update branch currency')) return;

    setSaving(true);
    try {
      const ok = await setSelectedCurrency(code);
      if (!ok) {
        toast({
          title: 'Error',
          description: 'Unable to update currency. Please try again.',
          variant: 'destructive',
        });
        return;
      }

      const meta = ALL_CURRENCIES.find((c) => c.code === code);
      const symbol = meta?.symbol ?? getCurrencySymbol(code);
      toast({
        title: 'Display currency updated',
        description: `${branchLabel} now shows amounts in ${code} (${symbol}). Stored amounts stay in ${ledgerCurrency}.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLedgerChange = async (code: string) => {
    if (code === ledgerCurrency || saving || loading) return;
    if (!requireBranch('update stored-amount currency')) return;

    setSaving(true);
    try {
      const ok = await setLedgerCurrency(code);
      if (!ok) {
        toast({
          title: 'Error',
          description: 'Unable to update stored-amount currency.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Stored-amount currency set',
        description: `Dashboard will treat existing totals/prices as ${code}, then convert to ${selectedCurrency} for display.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const busy = loading || saving;

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="space-y-1">
        <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
          Branch Currency
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          {viewingAll
            ? 'Choose a branch in the sidebar to update that location’s currency.'
            : `Configure display currency for ${branchLabel}. Totals convert on screen only — payments stay as stored.`}
        </p>
      </div>

      <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                <Banknote className="h-4 w-4" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Currency &amp; Formatting
                </h3>
                <p className="text-xs text-slate-500">
                  Display currency converts Dashboard / Services for UX. Stored booking amounts are
                  never rewritten.
                </p>
              </div>
            </div>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap self-start',
                viewingAll
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  viewingAll ? 'bg-amber-500' : 'bg-[var(--admin-blue)]'
                )}
              />
              Branch: {branchBadge}
            </span>
          </div>
        </div>

        <CardContent className="px-4 sm:px-5 py-4 sm:py-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Display Currency
                </label>
                <Select
                  value={selectedCurrency}
                  onValueChange={(value) => void handleCurrencyChange(value)}
                  disabled={busy}
                >
                  <SelectTrigger className="h-10 w-full rounded-lg bg-white border-[var(--admin-border)] focus:ring-[var(--admin-blue)]/25">
                    <SelectValue>
                      {getCurrencySymbol(selectedCurrency)} {selectedCurrency} — {selectedMeta.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_CURRENCIES.map((currency) => (
                      <SelectItem key={currency.code} value={currency.code}>
                        {currency.symbol} {currency.code} — {currency.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-slate-500 leading-relaxed">
                  UI shows converted revenue and service prices using HQ exchange rates (e.g. $1,000
                  → Rs when rates say so). POS charges still use stored numbers.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Stored Amounts Currency (ledger)
                </label>
                <Select
                  value={ledgerCurrency}
                  onValueChange={(value) => void handleLedgerChange(value)}
                  disabled={busy}
                >
                  <SelectTrigger className="h-10 w-full rounded-lg bg-white border-[var(--admin-border)] focus:ring-[var(--admin-blue)]/25">
                    <SelectValue>
                      {getCurrencySymbol(ledgerCurrency)} {ledgerCurrency} — {ledgerMeta.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_CURRENCIES.map((currency) => (
                      <SelectItem key={currency.code} value={currency.code}>
                        {currency.symbol} {currency.code} — {currency.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-slate-500 leading-relaxed">
                  What existing totals/prices are denominated in. If you already flipped the symbol
                  without conversion, set this back to the original (often USD).
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Quick Select (display)</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_SELECT.map((code) => {
                    const meta = ALL_CURRENCIES.find((c) => c.code === code)!;
                    const active = selectedCurrency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCurrencyChange(code)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
                          active
                            ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white shadow-sm'
                            : 'border-[var(--admin-border)] bg-white text-slate-700 hover:border-[var(--admin-blue)]/35 hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]',
                          busy && 'opacity-50 cursor-not-allowed'
                        )}
                      >
                        <span>{meta.symbol}</span>
                        <span>{code}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-4">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-blue-strong)]">
                  <Banknote className="h-3.5 w-3.5 text-[var(--admin-blue)]" />
                  Live Display Preview
                </div>
                <span className="rounded-md bg-[var(--admin-blue-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--admin-blue-strong)]">
                  {ledgerCurrency} → {selectedCurrency}
                </span>
              </div>

              <div className="space-y-3">
                {PREVIEW_LINES.map((line) => (
                  <div
                    key={line.label}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-slate-600">{line.label}</span>
                    <span className="font-medium tabular-nums text-slate-900">
                      {formatCurrency(convertFromUSD(line.amount))}
                    </span>
                  </div>
                ))}

                <div className="border-t border-[var(--admin-border)] pt-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-900">Receipt Total</span>
                  <span className="text-base font-semibold tabular-nums text-[var(--admin-blue-strong)]">
                    {formatCurrency(convertFromUSD(PREVIEW_TOTAL))}
                  </span>
                </div>
              </div>

              <p className="mt-4 flex items-start gap-2 text-[11px] text-slate-500">
                <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[var(--admin-blue)]" />
                <span>
                  Example: {formatCurrency(1000, ledgerCurrency)} stored →{' '}
                  {formatCurrency(convertFromUSD(1000))} on screen.
                </span>
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
