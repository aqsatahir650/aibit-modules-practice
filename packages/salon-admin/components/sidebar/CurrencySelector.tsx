'use client';

import React from 'react';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const AVAILABLE_CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: 'PKR ' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
];

interface CurrencySelectorProps {
  onClose?: () => void;
}

export function CurrencySelector({ onClose }: CurrencySelectorProps) {
  const { selectedCurrency, setSelectedCurrency, loading } = useCurrency();
  const { viewingAll, salons } = useSalon();
  const branchCount = salons.length;

  const handleCurrencyChange = (currencyCode: string) => {
    setSelectedCurrency(currencyCode);
    if (onClose) {
      onClose();
    }
  };

  return (
    <TooltipProvider>
      <div className="p-1 sm:p-1.5 space-y-0.5">
        {AVAILABLE_CURRENCIES.map((currency) => {
          const isSelected = selectedCurrency === currency.code;
          return (
            <Tooltip key={currency.code}>
              <TooltipTrigger asChild>
                <button
                  onClick={() => handleCurrencyChange(currency.code)}
                  disabled={loading}
                  className={cn(
                    'w-full flex items-center justify-between px-1.5 sm:px-2 py-1 sm:py-1.5 text-xs sm:text-sm text-slate-300 rounded-md transition-all duration-200 ease-in-out',
                    'hover:bg-slate-800 hover:text-white',
                    isSelected && 'bg-slate-800 text-white',
                    loading && 'opacity-50 cursor-not-allowed'
                  )}
                >
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="font-medium min-w-[1.75rem] sm:min-w-[2rem] text-[10px] sm:text-xs">{currency.symbol.trim()}</span>
                    <span className="font-medium text-[10px] sm:text-xs">{currency.code}</span>
                  </div>
                  {isSelected && (
                    <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-slate-300 flex-shrink-0" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent 
                side="right" 
                className="rounded-lg bg-slate-800 text-slate-200 border-slate-700 px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs"
              >
                {currency.name}
              </TooltipContent>
            </Tooltip>
          );
        })}
        <div className="px-1.5 sm:px-2 pt-1 sm:pt-1.5 pb-1 sm:pb-1.5 border-t border-slate-700">
          <p className="text-[9px] sm:text-[10px] text-slate-400 leading-tight">
            Changes the currency sign only. Stored prices stay the same number.
            {viewingAll
              ? ` Applies to all ${branchCount} branch${branchCount === 1 ? '' : 'es'}.`
              : ' Applies to the selected branch.'}
          </p>
        </div>
      </div>
    </TooltipProvider>
  );
}

