'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrency } from '@/lib/currency-context';

interface PaymentMethodRow {
  method: string;
  revenue: number;
  appointments: number;
}

interface PaymentMethodBreakdownProps {
  data: PaymentMethodRow[];
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  other: 'Other',
  unspecified: 'Other / Unspecified',
};

function formatMethodLabel(value: string) {
  if (!value) return 'Other / Unspecified';
  return METHOD_LABELS[value] || value.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export function PaymentMethodBreakdown({ data }: PaymentMethodBreakdownProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  
  if (!data || data.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <CardTitle className="text-lg sm:text-xl">Revenue by Payment Method</CardTitle>
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No payment data recorded for this range.</p>
        </CardContent>
      </Card>
    );
  }

  const totalRevenue = data.reduce((sum, entry) => sum + Number(entry.revenue || 0), 0);

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <CardTitle className="text-lg sm:text-xl">Revenue by Payment Method</CardTitle>
      </CardHeader>
      <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6 space-y-3 sm:space-y-4">
        {data.map((entry) => {
          const percentage = totalRevenue > 0 ? (Number(entry.revenue || 0) / totalRevenue) * 100 : 0;
          return (
            <div key={entry.method} className="space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{formatMethodLabel(entry.method)}</p>
                  <p className="text-[10px] sm:text-xs text-slate-500">{entry.appointments} payments</p>
                </div>
                <div className="text-right flex-shrink-0 ml-2">
                  <p className="font-semibold text-xs sm:text-sm">{formatCurrency(convertFromUSD(Number(entry.revenue || 0)))}</p>
                  <p className="text-[10px] sm:text-xs text-slate-500">{percentage.toFixed(1)}%</p>
                </div>
              </div>
              <div className="h-1.5 sm:h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-slate-900 rounded-full transition-all"
                  style={{ width: `${percentage}%` }}
                />
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}



