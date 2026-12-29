'use client';

import React, { useEffect, useState } from 'react';
import { api, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { format, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, startOfToday, subDays } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { applyReportingFx } from '@/lib/fx';
import { historyStartDate, readStoredHistoryMonths } from '@/lib/history-range';
import { Loader2, DollarSign, Calendar } from 'lucide-react';
import { AppointmentDetailsDropdown } from './AppointmentDetailsDropdown';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTxTotalsMap,
  getRevenueAmountForAppointment,
  getRefundAmountForAppointment,
  isRescheduleSource,
} from '@/lib/revenue-metrics';

interface DayBreakdown {
  cardPaid: number;
  cashCollected: number;
  cashPending: number;
  cardRefunded: number;
  cardPartialRefund: number;
  cashCancelled: number;
}

interface RevenueDetail {
  date: string;
  revenue: number;
  loss: number;
  cashLoss: number;
  count: number;
  revenueCount: number;
  lossCount: number;
  breakdown: DayBreakdown;
}

interface RevenueDetailsDropdownProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RevenueDetailsDropdown({
  isOpen,
  onClose,
}: RevenueDetailsDropdownProps) {
  const [revenueDetails, setRevenueDetails] = useState<RevenueDetail[]>([]);
  const [totalRevenue, setTotalRevenue] = useState(0);
  const [totalLoss, setTotalLoss] = useState(0);
  const [totalCashLoss, setTotalCashLoss] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [itemsPerPage, setItemsPerPage] = useState(5); // Default to 5 items per page
  const [filterType, setFilterType] = useState<'all' | 'revenue' | 'loss'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month' | 'year'>('all');
  const { convertFromUSD, formatCurrency, reportingFx } = useCurrency();
  const { salonId, viewingAll } = useSalon();

  // Reset to page 1 when itemsPerPage, filter, or date filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [itemsPerPage, filterType, dateFilter]);

  useEffect(() => {
    if (isOpen) {
      fetchRevenueDetails();
      setCurrentPage(1); // Reset to first page when opening
      setSelectedDate(null); // Reset selected date
    }
  }, [isOpen]);

  // Re-fetch when filter or date filter changes
  useEffect(() => {
    if (isOpen) {
      // Immediately reset counts to prevent showing stale data
      setTotalCount(0);
      setTotalRevenue(0);
      setTotalLoss(0);
      setTotalCashLoss(0);
      fetchRevenueDetails();
    }
  }, [filterType, dateFilter]);

  // Calculate pagination
  const totalPages = Math.ceil(revenueDetails.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedDetails = revenueDetails.slice(startIndex, endIndex);

  function handleDateClick(date: string, event?: React.MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    setSelectedDate(date);
  }

  function handleCloseDateDetails() {
    setSelectedDate(null);
  }

  async function fetchRevenueDetails() {
    setLoading(true);
    try {
      // Calculate date range based on selected filter
      const today = startOfToday();
      let dateRangeFilter: { gte: string; lte: string } = {
        gte: historyStartDate(readStoredHistoryMonths()),
        lte: format(endOfDay(today), 'yyyy-MM-dd'),
      };
      
      switch (dateFilter) {
        case 'today':
          dateRangeFilter = {
            gte: format(startOfDay(today), 'yyyy-MM-dd'),
            lte: format(endOfDay(today), 'yyyy-MM-dd')
          };
          break;
        case 'week':
          dateRangeFilter = {
            gte: format(startOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
            lte: format(endOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd')
          };
          break;
        case 'month':
          dateRangeFilter = {
            gte: format(startOfMonth(today), 'yyyy-MM-dd'),
            lte: format(endOfMonth(today), 'yyyy-MM-dd')
          };
          break;
        case 'year':
          dateRangeFilter = {
            gte: format(startOfYear(today), 'yyyy-MM-dd'),
            lte: format(endOfYear(today), 'yyyy-MM-dd')
          };
          break;
        default:
          // "All time" bounded to selected admin history window (default 1 month)
          dateRangeFilter = {
            gte: historyStartDate(readStoredHistoryMonths()),
            lte: format(endOfDay(today), 'yyyy-MM-dd'),
          };
      }

      const data = (await fetchAllPages<any>(
        (page, pageSize) =>
          api.appointments(
            {
              page,
              pageSize,
              from: dateRangeFilter.gte,
              to: dateRangeFilter.lte,
            },
            viewingAll ? undefined : salonId || undefined,
          ),
        200,
        20,
      ));
      const error = null;
      const payments = await fetchPaymentsForAppointmentIds(
        (data || []).map((a: any) => a.id),
        viewingAll ? undefined : salonId || undefined
      );
      const txData = payments.flatMap((p: any) =>
        p.appointment_id || p.appointmentId
          ? [{
              appointment_id: p.appointment_id || p.appointmentId,
              payment_type: p.payment_type || p.paymentType,
              direction: p.direction,
              amount_usd: p.amount_usd || p.amountUsd,
            }]
          : []
      );

      if (error) throw error;

      const txTotalsMap = buildTxTotalsMap(txData || []);
      const rescheduleMaps = buildRescheduleMaps((data || []) as any[]);
      const sharedPaymentMaps = buildSharedPaymentMaps((data || []) as any[]);

      // Import payment status utilities
      const { derivePaymentState } = await import('@/lib/payment-status');

      type BreakdownCategory = keyof DayBreakdown;

      // Helper: resolve actual revenue/loss amounts per appointment using payment records.
      // lossAmt = card refunds only (real money out)
      // cashLossAmt = cash cancelled/no-show (lost sale / opportunity loss)
      // category = which DayBreakdown bucket this appointment falls into
      const resolveAmounts = (apt: any): {
        revenueAmt: number;
        lossAmt: number;
        cashLossAmt: number;
        isRevenue: boolean;
        isLoss: boolean;
        isCashLoss: boolean;
        category: BreakdownCategory | null;
      } => {
        if (isRescheduleSource(apt.id, rescheduleMaps)) {
          return { revenueAmt: 0, lossAmt: 0, cashLossAmt: 0, isRevenue: false, isLoss: false, isCashLoss: false, category: null };
        }

        const apptStatus = apt.status || null;
        const dbPaymentStatus = apt.payment_status || null;
        const paymentMethod = (apt.payment_method || 'cash').toLowerCase();
        const paymentState = derivePaymentState(apptStatus, dbPaymentStatus, paymentMethod);
        const totalAmount = Number(apt.total_amount || 0);
        const revenueAmt = getRevenueAmountForAppointment(
          apt,
          txTotalsMap,
          rescheduleMaps,
          sharedPaymentMaps,
          reportingFx
        );
        const lossAmt = getRefundAmountForAppointment(
          apt,
          txTotalsMap,
          rescheduleMaps,
          sharedPaymentMaps,
          reportingFx
        );

        if (revenueAmt > 0) {
          // An appointment may BOTH generate retained revenue AND have a real refund payout
          // (e.g. $110 charged, $55 refunded → salon keeps $55 revenue, pays out $55 loss).
          // Pass the actual lossAmt through so the loss panel counts it correctly.
          const hasRefund = lossAmt > 0;

          // Category: prefer cardPartialRefund when there is any refund component, so the
          // "Card Refunded ×N" tag appears in the day breakdown alongside the revenue line.
          const category: BreakdownCategory =
            hasRefund
              ? 'cardPartialRefund'
              : paymentState === 'PARTIALLY_REFUNDED'
              ? 'cardPartialRefund'
              : paymentMethod === 'card'
              ? 'cardPaid'
              : paymentMethod === 'cash' && (apptStatus === 'completed' || dbPaymentStatus === 'paid')
              ? 'cashCollected'
              : 'cashPending';

          return {
            revenueAmt,
            lossAmt,           // real refund payout, not forced to 0
            cashLossAmt: 0,
            isRevenue: true,
            isLoss: hasRefund, // true when salon also paid a refund on this appointment
            isCashLoss: false,
            category,
          };
        }

        // Card refunded/partial refunded appointment — loss = actual refunded amount
        if (paymentMethod === 'card' && lossAmt > 0) {
          return {
            revenueAmt: 0,
            lossAmt,
            cashLossAmt: 0,
            isRevenue: false,
            isLoss: true,
            isCashLoss: false,
            category: paymentState === 'PARTIALLY_REFUNDED' ? 'cardPartialRefund' : 'cardRefunded',
          };
        }

        // Cash cancelled/no-show — no refund happened, but it's a lost sale
        if (paymentState === 'NO_PAYMENT_REQUIRED' || paymentState === 'VOIDED') {
          const cashLossAmt = applyReportingFx(totalAmount, apt.salon_id, reportingFx);
          return {
            revenueAmt: 0,
            lossAmt: 0,
            cashLossAmt,
            isRevenue: false,
            isLoss: false,
            isCashLoss: cashLossAmt > 0,
            category: 'cashCancelled',
          };
        }

        return { revenueAmt: 0, lossAmt: 0, cashLossAmt: 0, isRevenue: false, isLoss: false, isCashLoss: false, category: null };
      };

      const emptyBreakdown = (): DayBreakdown => ({
        cardPaid: 0, cashCollected: 0, cashPending: 0,
        cardRefunded: 0, cardPartialRefund: 0, cashCancelled: 0,
      });

      const revenueByDate: Record<string, {
        revenue: number; loss: number; cashLoss: number;
        count: number; revenueCount: number; lossCount: number;
        breakdown: DayBreakdown;
      }> = {};

      // Always aggregate ALL activity per date (no per-appointment filter here).
      // The filter controls which DATE ROWS are shown, not what's counted inside each date.
      // This ensures every breakdown tag and every amount shows for each date.
      (data || []).forEach((apt: any) => {
        const { revenueAmt, lossAmt, cashLossAmt, isRevenue, isLoss, isCashLoss, category } = resolveAmounts(apt);

        const hasActivity = isRevenue || isLoss || isCashLoss;
        if (!hasActivity) return; // skip truly inactive appointments (e.g. confirmed/unpaid cash)

        const date = apt.appointment_date;
        if (!revenueByDate[date]) {
          revenueByDate[date] = { revenue: 0, loss: 0, cashLoss: 0, count: 0, revenueCount: 0, lossCount: 0, breakdown: emptyBreakdown() };
        }

        if (isRevenue) {
          revenueByDate[date].revenue += revenueAmt;
          revenueByDate[date].revenueCount += 1;
        }
        if (isLoss) {
          revenueByDate[date].loss += lossAmt;
          revenueByDate[date].lossCount += 1;
        }
        if (isCashLoss) {
          revenueByDate[date].cashLoss += cashLossAmt;
          revenueByDate[date].lossCount += 1;
        }
        if (category) {
          revenueByDate[date].breakdown[category] += 1;
        }

        revenueByDate[date].count += 1;
      });

      const details: RevenueDetail[] = Object.entries(revenueByDate)
        .map(([date, d]) => ({
          date,
          revenue: d.revenue,
          loss: d.loss,
          cashLoss: d.cashLoss,
          count: d.count,
          revenueCount: d.revenueCount,
          lossCount: d.lossCount,
          breakdown: d.breakdown,
        }))
        // Filter DATE ROWS based on the active filter type
        .filter((d) => {
          if (filterType === 'revenue') return d.revenue > 0;
          if (filterType === 'loss') return d.loss > 0 || d.cashLoss > 0;
          return true; // 'all': show every date with any activity
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 50);

      let revenueTotal = 0;
      let lossTotal = 0;
      let cashLossTotal = 0;

      (data || []).forEach((apt: any) => {
        const { revenueAmt, lossAmt, cashLossAmt } = resolveAmounts(apt);
        revenueTotal += revenueAmt;
        lossTotal += lossAmt;
        cashLossTotal += cashLossAmt;
      });

      // Count revenue transactions using the same isRevenue flag as the breakdown rows,
      // so the header count always matches what is visible in the breakdown.
      const revenueTransactionCount = (data || []).filter((apt: any) => {
        const { isRevenue } = resolveAmounts(apt);
        return isRevenue;
      }).length;

      const filteredCount = filterType === 'revenue'
        ? revenueTransactionCount
        : (data || []).filter((apt: any) => {
            const { isRevenue, isLoss, isCashLoss } = resolveAmounts(apt);
            if (filterType === 'loss') return isLoss || isCashLoss;
            return isRevenue || isLoss || isCashLoss;
          }).length;

      setRevenueDetails(details);
      setTotalRevenue(filterType === 'loss' ? lossTotal + cashLossTotal : revenueTotal);
      setTotalLoss(lossTotal);
      setTotalCashLoss(cashLossTotal);
      setTotalCount(filteredCount);
    } catch (error) {
      console.error('Error fetching revenue details:', error);
      setRevenueDetails([]);
    } finally {
      setLoading(false);
    }
  }

  if (!isOpen) return null;

  // Get period label for display
  const getPeriodLabel = () => {
    switch (dateFilter) {
      case 'today': return "Today's";
      case 'week': return "This Week's";
      case 'month': return "This Month's";
      case 'year': return "This Year's";
      default: return 'All Time';
    }
  };

  // Get type label for display
  const getTypeLabel = () => {
    if (filterType === 'loss') return 'Loss';
    if (filterType === 'revenue') return 'Revenue';
    return 'Amount';
  };

  const periodLabel = getPeriodLabel();
  const typeLabel = getTypeLabel();

  return (
    <div className="mt-4">
      <Card 
        className="w-full overflow-hidden" 
        data-details-card="revenue"
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
        onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
      >
        <CardHeader className="flex-shrink-0 flex flex-row items-center justify-between pb-3 gap-4">
          <CardTitle className="text-base font-semibold text-slate-900 flex-shrink-0">Revenue Details</CardTitle>
          <button
            type="button"
            onClick={onClose}
            className="text-red-500 hover:text-red-700 transition-colors font-bold text-lg leading-none w-6 h-6 flex items-center justify-center rounded hover:bg-red-50 flex-shrink-0"
            aria-label="Close"
          >
            ×
          </button>
        </CardHeader>
        <CardContent className="pt-0">
          {/* Combined Controls: Left aligned showing count, Right aligned rows + filters */}
          <div className="mb-4 px-2 flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-slate-100 pb-3">
            {/* Left: Showing count - always visible, shows zeros when no data */}
            <div className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">
              {!loading ? (
                revenueDetails.length > 0 ? (
                  <>Showing {startIndex + 1}-{Math.min(endIndex, revenueDetails.length)} of {revenueDetails.length}</>
                ) : (
                  <>Showing 0 of 0</>
                )
              ) : (
                <>Showing 0 of 0</>
              )}
            </div>
            
            {/* Right: Rows selector + Type Filter + Period Filter */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {/* Rows selector - always visible */}
              <div 
                className="flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <span className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">Rows:</span>
                <Select
                  value={itemsPerPage.toString()}
                  onValueChange={(value) => setItemsPerPage(Number(value))}
                  disabled={loading || revenueDetails.length === 0}
                >
                  <SelectTrigger className="w-14 sm:w-16 h-6 sm:h-7 text-[10px] sm:text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5</SelectItem>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="15">15</SelectItem>
                    <SelectItem value="20">20</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Type Filter buttons (All/Revenue/Loss) - always visible */}
              <div className="inline-flex gap-0.5 bg-slate-50 rounded-full p-0.5 border border-slate-200">
                {([
                  { label: 'All', value: 'all' as const },
                  { label: 'Revenue', value: 'revenue' as const },
                  { label: 'Loss', value: 'loss' as const },
                ]).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterType(option.value);
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    className={`px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-xs font-medium rounded-full transition ${
                      filterType === option.value
                        ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {/* Period Filter buttons (All Time/Today/Week/Month/Year) - white theme to match system */}
              <div className="inline-flex gap-0.5 bg-slate-50 rounded-full p-0.5 border border-slate-200">
                {([
                  { label: 'All', value: 'all' as const },
                  { label: 'Today', value: 'today' as const },
                  { label: 'Week', value: 'week' as const },
                  { label: 'Month', value: 'month' as const },
                  { label: 'Year', value: 'year' as const },
                ]).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDateFilter(option.value);
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    className={`px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-xs font-medium rounded-full transition ${
                      dateFilter === option.value
                        ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
            <div className="space-y-6">
            {filterType === 'all' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {/* Revenue */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-emerald-50 to-emerald-100/50 border border-emerald-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-emerald-700">{periodLabel} Revenue</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                      ) : (
                        <p className="text-2xl font-bold text-emerald-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalRevenue))}
                        </p>
                      )}
                      <p className="text-xs text-emerald-500">Net amount kept</p>
                    </div>
                    <div className="rounded-full bg-emerald-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-emerald-700" />
                    </div>
                  </div>
                </div>
                {/* Total Loss */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-red-50 to-red-100/50 border border-red-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-red-700">{periodLabel} Total Loss</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-red-600" />
                      ) : (
                        <p className="text-2xl font-bold text-red-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalLoss + totalCashLoss))}
                        </p>
                      )}
                      <p className="text-xs text-red-400">Refunds + Lost Sales</p>
                    </div>
                    <div className="rounded-full bg-red-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-red-700" />
                    </div>
                  </div>
                </div>
                {/* Card Refund Loss */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-rose-50 to-rose-100/50 border border-rose-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-rose-700">{periodLabel} Refunds (Card)</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-rose-600" />
                      ) : (
                        <p className="text-2xl font-bold text-rose-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalLoss))}
                        </p>
                      )}
                      <p className="text-xs text-rose-400">Money refunded to customers</p>
                    </div>
                    <div className="rounded-full bg-rose-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-rose-700" />
                    </div>
                  </div>
                </div>
                {/* Cash Lost Sales */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-orange-50 to-orange-100/50 border border-orange-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-orange-700">{periodLabel} Lost Sales (Cash)</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
                      ) : (
                        <p className="text-2xl font-bold text-orange-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalCashLoss))}
                        </p>
                      )}
                      <p className="text-xs text-orange-400">Cash cancelled / no-show</p>
                    </div>
                    <div className="rounded-full bg-orange-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-orange-700" />
                    </div>
                  </div>
                </div>
              </div>
            ) : filterType === 'loss' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Total Loss */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-red-50 to-red-100/50 border border-red-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-red-700">{periodLabel} Total Loss</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-red-600" />
                      ) : (
                        <p className="text-2xl font-bold text-red-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalLoss + totalCashLoss))}
                        </p>
                      )}
                      <p className="text-xs text-red-400">Refunds + Lost Sales</p>
                    </div>
                    <div className="rounded-full bg-red-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-red-700" />
                    </div>
                  </div>
                </div>
                {/* Card Refund Loss */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-rose-50 to-rose-100/50 border border-rose-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-rose-700">{periodLabel} Refunds (Card)</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-rose-600" />
                      ) : (
                        <p className="text-2xl font-bold text-rose-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalLoss))}
                        </p>
                      )}
                      <p className="text-xs text-rose-400">Money refunded to customers</p>
                    </div>
                    <div className="rounded-full bg-rose-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-rose-700" />
                    </div>
                  </div>
                </div>
                {/* Cash Lost Sales */}
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-orange-50 to-orange-100/50 border border-orange-200 p-5 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-orange-700">{periodLabel} Lost Sales (Cash)</p>
                      {loading ? (
                        <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
                      ) : (
                        <p className="text-2xl font-bold text-orange-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalCashLoss))}
                        </p>
                      )}
                      <p className="text-xs text-orange-400">Cash cancelled / no-show</p>
                    </div>
                    <div className="rounded-full bg-orange-200/50 p-2">
                      <DollarSign className="h-5 w-5 text-orange-700" />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-emerald-50 to-emerald-100/50 border border-emerald-200 p-6 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-emerald-700">{periodLabel} {typeLabel}</p>
                      {loading ? (
                        <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                      ) : (
                        <p className="text-3xl font-bold text-emerald-900 transition-all duration-300">
                          {formatCurrency(convertFromUSD(totalRevenue))}
                        </p>
                      )}
                    </div>
                    <div className="rounded-full bg-emerald-200/50 p-3">
                      <DollarSign className="h-6 w-6 text-emerald-700" />
                    </div>
                  </div>
                </div>
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[var(--admin-blue-soft)] to-[var(--admin-canvas)] border border-[var(--admin-border)] p-6 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-[var(--admin-blue-strong)]">{periodLabel} Transactions</p>
                      {loading ? (
                        <Loader2 className="h-6 w-6 animate-spin text-[var(--admin-blue)]" />
                      ) : (
                        <p className="text-3xl font-bold text-[var(--admin-navy)] transition-all duration-300">
                          {totalCount.toLocaleString()}
                        </p>
                      )}
                    </div>
                    <div className="rounded-full bg-[var(--admin-blue-soft)] p-3">
                      <Calendar className="h-6 w-6 text-[var(--admin-blue-strong)]" />
                    </div>
                  </div>
                </div>
              </div>
            )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-slate-900">
                    {periodLabel} {filterType === 'all' ? 'Revenue & Loss' : typeLabel} Breakdown
                  </h3>
                </div>
                {loading ? (
                  <div className="flex items-center justify-center py-12 border-2 border-dashed border-slate-200 rounded-lg">
                    <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                  </div>
                ) : revenueDetails.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-lg">
                    <div className="text-slate-400 mb-2">
                      <DollarSign className="h-8 w-8 mx-auto" />
                    </div>
                    <p className="text-slate-500 text-sm font-medium">
                      No {typeLabel.toLowerCase()} data found for {periodLabel.toLowerCase()}
                    </p>
                  </div>
                ) : (
                  <>
                  <div className="space-y-2">
                      {paginatedDetails.map((detail, index) => (
                      <div
                        key={detail.date}
                          onClick={(e) => handleDateClick(detail.date, e)}
                          className={`group flex items-center justify-between p-4 border border-slate-200 rounded-lg transition-all duration-200 cursor-pointer ${
                            filterType === 'loss' 
                              ? 'hover:border-red-300 hover:bg-red-50/30 active:bg-red-50'
                              : filterType === 'revenue'
                              ? 'hover:border-emerald-300 hover:bg-emerald-50/30 active:bg-emerald-50'
                              : 'hover:border-slate-300 hover:bg-slate-50/30 active:bg-slate-50'
                          }`}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleDateClick(detail.date);
                            }
                          }}
                      >
                        <div className="flex items-center gap-4">
                          <div className={`flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center ${
                            filterType === 'loss' ? 'bg-red-100' : filterType === 'revenue' ? 'bg-emerald-100' : 'bg-slate-100'
                          }`}>
                            <span className={`font-semibold text-sm ${
                              filterType === 'loss' ? 'text-red-700' : filterType === 'revenue' ? 'text-emerald-700' : 'text-slate-700'
                            }`}>
                                {startIndex + index + 1}
                            </span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-slate-900">
                              {format(new Date(detail.date), 'EEEE, MMMM dd, yyyy')}
                            </div>
                            {/* Breakdown tags */}
                            <div className="flex flex-wrap gap-1 mt-1">
                              {detail.breakdown.cardPaid > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-green-100 text-green-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Card Paid ×{detail.breakdown.cardPaid}
                                </span>
                              )}
                              {detail.breakdown.cashCollected > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Cash Collected ×{detail.breakdown.cashCollected}
                                </span>
                              )}
                              {detail.breakdown.cashPending > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-yellow-100 text-yellow-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Cash Pending ×{detail.breakdown.cashPending}
                                </span>
                              )}
                              {detail.breakdown.cardPartialRefund > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Partial Refund ×{detail.breakdown.cardPartialRefund}
                                </span>
                              )}
                              {detail.breakdown.cardRefunded > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Card Refunded ×{detail.breakdown.cardRefunded}
                                </span>
                              )}
                              {detail.breakdown.cashCancelled > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 text-orange-700 text-[10px] font-medium px-1.5 py-0.5">
                                  Cash Cancelled ×{detail.breakdown.cashCancelled}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {/* Unified amount breakdown — same layout for all filter types */}
                        <div className="text-right space-y-1 flex-shrink-0">
                          {detail.revenue > 0 && (
                            <div className="flex items-center gap-2 justify-end">
                              <span className="text-xs text-emerald-600">{detail.revenueCount} rev</span>
                              <div className="text-base font-bold text-emerald-700">
                                {formatCurrency(convertFromUSD(detail.revenue))}
                              </div>
                            </div>
                          )}
                          {detail.loss > 0 && (
                            <div className="flex items-center gap-2 justify-end">
                              <span className="text-xs text-rose-500">refund</span>
                              <div className="text-base font-bold text-rose-700">
                                {formatCurrency(convertFromUSD(detail.loss))}
                              </div>
                            </div>
                          )}
                          {detail.cashLoss > 0 && (
                            <div className="flex items-center gap-2 justify-end">
                              <span className="text-xs text-orange-500">cash loss</span>
                              <div className="text-base font-bold text-orange-700">
                                {formatCurrency(convertFromUSD(detail.cashLoss))}
                              </div>
                            </div>
                          )}
                        </div>
                        </div>
                      ))}
                    </div>
                    
                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-3 sm:px-4 py-2 border-t border-slate-100 bg-slate-50/60">
                        <p className="text-[10px] sm:text-[11px] text-slate-500">
                          Page{' '}
                          <span className="font-semibold text-slate-700">
                            {currentPage}
                          </span>{' '}
                          of{' '}
                          <span className="font-semibold text-slate-700">
                            {totalPages}
                          </span>
                        </p>
                        <div className="inline-flex gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            className="h-6 sm:h-7 px-2 text-[10px] sm:text-[11px]"
                          >
                            Prev
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={currentPage === totalPages}
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            className="h-6 sm:h-7 px-2 text-[10px] sm:text-[11px]"
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
        </CardContent>
      </Card>

      {/* Date-specific appointments dropdown - opens in side panel */}
      {selectedDate && (
        <AppointmentDetailsDropdown
          isOpen={true}
          onClose={handleCloseDateDetails}
          period="all"
          specificDate={selectedDate}
          useSheet={true}
          title={`Appointments for ${format(new Date(selectedDate), 'EEEE, MMMM dd, yyyy')}`}
        />
      )}
    </div>
  );
}

