'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DollarSign, Wallet, CreditCard, Activity, TrendingDown } from 'lucide-react';
import { useCurrency } from '@/lib/currency-context';

interface ReportSummaryCardsProps {
  totalRevenue: number;
  cashRevenue: number;
  cardRevenue: number;
  averageDailyRevenue: number;
  averageTicketValue: number;
  cancellationLoss: number;
}

export function ReportSummaryCards({
  totalRevenue,
  cashRevenue,
  cardRevenue,
  averageDailyRevenue,
  averageTicketValue,
  cancellationLoss,
}: ReportSummaryCardsProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 px-4 sm:px-6 pt-4 sm:pt-6">
          <CardTitle className="text-xs sm:text-sm font-medium text-slate-600">Total Revenue</CardTitle>
          <DollarSign className="h-4 w-4 sm:h-5 sm:w-5 text-slate-400" />
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className="text-xl sm:text-2xl lg:text-3xl font-bold text-slate-900 break-words">
            {formatCurrency(convertFromUSD(totalRevenue))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 px-4 sm:px-6 pt-4 sm:pt-6">
          <CardTitle className="text-xs sm:text-sm font-medium text-slate-600">Cash Revenue</CardTitle>
          <Wallet className="h-4 w-4 sm:h-5 sm:w-5 text-slate-400" />
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className="text-xl sm:text-2xl lg:text-3xl font-bold text-slate-900 break-words">
            {formatCurrency(convertFromUSD(cashRevenue))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 px-4 sm:px-6 pt-4 sm:pt-6">
          <CardTitle className="text-xs sm:text-sm font-medium text-slate-600">Card Revenue</CardTitle>
          <CreditCard className="h-4 w-4 sm:h-5 sm:w-5 text-slate-400" />
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className="text-xl sm:text-2xl lg:text-3xl font-bold text-slate-900 break-words">
            {formatCurrency(convertFromUSD(cardRevenue))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 px-4 sm:px-6 pt-4 sm:pt-6">
          <CardTitle className="text-xs sm:text-sm font-medium text-slate-600">Cancellation Loss</CardTitle>
          <TrendingDown className="h-4 w-4 sm:h-5 sm:w-5 text-rose-400" />
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className="text-xl sm:text-2xl lg:text-3xl font-bold text-rose-600 break-words">
            {formatCurrency(convertFromUSD(cancellationLoss))}
          </div>
          <p className="text-[10px] sm:text-xs text-slate-500 mt-1">Lost due to cancellations</p>
        </CardContent>
      </Card>
    </div>
  );
}

