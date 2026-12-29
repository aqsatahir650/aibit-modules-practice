'use client';

import { useState, useEffect, useMemo, memo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { format, subDays } from 'date-fns';
import { useCurrency } from '@/lib/currency-context';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Calendar, X } from 'lucide-react';

type TimePeriod = 'today' | 'week' | 'month' | 'year' | 'custom';

interface RevenueChartProps {
  data: Array<{
    date: string;
    revenue: number;
  }>;
  loading?: boolean;
  onPeriodChange?: (period: TimePeriod) => void;
  currentPeriod?: TimePeriod;
  customStartDate?: string;
  customEndDate?: string;
  onCustomDateChange?: (start: string, end: string) => void;
}

const chartConfig = {
  revenue: {
    label: 'Revenue',
    color: '#0f766e', // Enterprise teal
  },
};

const PERIOD_TABS: Array<{ label: string; value: TimePeriod }> = [
  { label: 'Today', value: 'today' },
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
  { label: 'Custom', value: 'custom' },
];

const periodLabels: Record<TimePeriod, string> = {
  today: 'Today',
  week: 'Last 7 days',
  month: 'This Month',
  year: 'This Year',
  custom: 'Custom Range',
};

function RevenueChartComponent({ 
  data, 
  loading = false,
  onPeriodChange,
  currentPeriod = 'month',
  customStartDate = '',
  customEndDate = '',
  onCustomDateChange
}: RevenueChartProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<TimePeriod>(currentPeriod);
  const [localStartDate, setLocalStartDate] = useState<string>(customStartDate);
  const [localEndDate, setLocalEndDate] = useState<string>(customEndDate);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const { convertFromUSD, formatCurrency, getCurrencySymbol } = useCurrency();
  
  const convertedData = useMemo(() => data.map(item => ({
    ...item,
    revenue: convertFromUSD(item.revenue)
  })), [data, convertFromUSD]);

  const currencySymbol = getCurrencySymbol();

  useEffect(() => {
    setPeriod(currentPeriod);
  }, [currentPeriod]);

  useEffect(() => {
    setLocalStartDate(customStartDate);
    setLocalEndDate(customEndDate);
  }, [customStartDate, customEndDate]);

  const handlePeriodChange = useCallback((value: TimePeriod) => {
    setPeriod(value);
    onPeriodChange?.(value);
    if (value !== 'custom') {
      setPopoverOpen(false);
    }
  }, [onPeriodChange]);

  const handleCustomDateChange = (start: string, end: string) => {
    setLocalStartDate(start);
    setLocalEndDate(end);
    if (start && end) {
      onCustomDateChange?.(start, end);
      // Close after a small delay to allow the date to be set
      setTimeout(() => {
        setPopoverOpen(false);
      }, 200);
    }
  };

  const getPeriodLabel = () => {
    if (period === 'custom' && localStartDate && localEndDate) {
      return `${format(new Date(localStartDate), 'MMM d')} - ${format(new Date(localEndDate), 'MMM d, yyyy')}`;
    }
    return periodLabels[period];
  };

  const FilterButtons = () => (
    <div
      className="inline-flex flex-wrap gap-1 sm:gap-2 bg-slate-50 rounded-full p-0.5 sm:p-1 border border-slate-200"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {PERIOD_TABS.map((tab) => {
        if (tab.value === 'custom') {
          return (
            <Popover 
              key={tab.value} 
              open={popoverOpen} 
              onOpenChange={setPopoverOpen}
              modal={false}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  onClick={() => {
                    handlePeriodChange('custom');
                    setPopoverOpen(true);
                  }}
                  className={`px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-xs font-medium rounded-full transition ${
                    period === tab.value
                      ? 'bg-[var(--admin-blue)] text-white shadow-sm border border-[var(--admin-blue)]'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              </PopoverTrigger>
              <PopoverContent 
                className="w-auto p-3" 
                align="end"
                onInteractOutside={(e) => {
                  // Prevent closing when clicking on date inputs
                  const target = e.target as HTMLElement;
                  const isDateInput = target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'date';
                  const isDateInputRelated = target.closest('input[type="date"]') !== null;
                  
                  if (isDateInput || isDateInputRelated) {
                    e.preventDefault();
                    return;
                  }
                  
                  // Close only when clicking truly outside (not on date picker calendar)
                  // Check if a date input is focused - if so, don't close
                  const activeElement = document.activeElement;
                  if (activeElement && activeElement.tagName === 'INPUT' && (activeElement as HTMLInputElement).type === 'date') {
                    e.preventDefault();
                    return;
                  }
                  
                  // Allow closing when clicking outside
                }}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <Calendar className="h-3.5 w-3.5" />
                      Custom Date Range
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setPopoverOpen(false)}
                      className="h-6 w-6 p-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="revenue-start-date" className="text-[10px] text-slate-600">
                        From
                      </Label>
                      <Input
                        id="revenue-start-date"
                        type="date"
                        value={localStartDate}
                        onChange={(e) => {
                          setLocalStartDate(e.target.value);
                          if (e.target.value && localEndDate) {
                            onCustomDateChange?.(e.target.value, localEndDate);
                          }
                        }}
                        max={localEndDate || undefined}
                        className="h-8 text-xs w-[140px]"
                        onClick={(e) => e.stopPropagation()}
                        onFocus={(e) => e.stopPropagation()}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="revenue-end-date" className="text-[10px] text-slate-600">
                        To
                      </Label>
                      <Input
                        id="revenue-end-date"
                        type="date"
                        value={localEndDate}
                        onChange={(e) => {
                          setLocalEndDate(e.target.value);
                          if (localStartDate && e.target.value) {
                            onCustomDateChange?.(localStartDate, e.target.value);
                          }
                        }}
                        min={localStartDate || undefined}
                        className="h-8 text-xs w-[140px]"
                        onClick={(e) => e.stopPropagation()}
                        onFocus={(e) => e.stopPropagation()}
                      />
                    </div>
                  </div>
                  {localStartDate && localEndDate && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        onCustomDateChange?.(localStartDate, localEndDate);
                        setTimeout(() => setPopoverOpen(false), 100);
                      }}
                      className="h-7 text-xs w-full"
                    >
                      Apply
                    </Button>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          );
        }
        return (
          <button
            key={tab.value}
            type="button"
            onClick={() => handlePeriodChange(tab.value)}
            className={`px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10px] sm:text-xs font-medium rounded-full transition ${
              period === tab.value
                ? 'bg-[var(--admin-blue)] text-white shadow-sm border border-[var(--admin-blue)]'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  const openInsights = () => {
    router.push('/dashboard/insights/?view=appointments');
  };

  if (loading && data.length === 0) {
    return (
      <Card
        className="h-full min-h-0 flex flex-col cursor-pointer border-[var(--admin-border)] shadow-sm transition hover:border-[var(--admin-blue)]/40 hover:shadow-md"
        onClick={openInsights}
        role="link"
      >
        <CardHeader className="flex-shrink-0 px-3 pt-2.5 pb-1.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <div>
              <CardTitle className="text-sm sm:text-base">Revenue Trend</CardTitle>
              <p className="text-[10px] sm:text-xs text-slate-500">{getPeriodLabel()}</p>
            </div>
            <FilterButtons />
          </div>
        </CardHeader>
        <CardContent className="flex-1 min-h-0 px-3 pb-2.5 flex items-center justify-center">
          <div className="text-xs sm:text-sm text-slate-500">Loading...</div>
        </CardContent>
      </Card>
    );
  }

  if (data.length === 0) {
    return (
      <Card
        className="h-full min-h-0 flex flex-col cursor-pointer border-[var(--admin-border)] shadow-sm transition hover:border-[var(--admin-blue)]/40 hover:shadow-md"
        onClick={openInsights}
        role="link"
      >
        <CardHeader className="flex-shrink-0 px-3 pt-2.5 pb-1.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <div>
              <CardTitle className="text-sm sm:text-base">Revenue Trend</CardTitle>
              <p className="text-[10px] sm:text-xs text-slate-500">{getPeriodLabel()}</p>
            </div>
            <FilterButtons />
          </div>
        </CardHeader>
        <CardContent className="flex-1 min-h-0 px-3 pb-2.5 flex items-center justify-center">
          <div className="text-xs sm:text-sm text-slate-500">No data available</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card
      className="h-full min-h-0 flex flex-col overflow-hidden cursor-pointer border-[var(--admin-border)] shadow-sm transition hover:border-[var(--admin-blue)]/40 hover:shadow-md"
      onClick={openInsights}
      role="link"
    >
      <CardHeader className="flex-shrink-0 px-3 pt-2.5 pb-1.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div>
            <CardTitle className="text-sm sm:text-base">Revenue Trend</CardTitle>
            <p className="text-[10px] sm:text-xs text-slate-500">{getPeriodLabel()}</p>
          </div>
          <FilterButtons />
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-hidden px-2 sm:px-3 pb-2">
        <ChartContainer config={chartConfig} className="!aspect-auto h-full w-full min-h-[100px]">
          <AreaChart data={convertedData} margin={{ top: 6, right: 8, left: -20, bottom: 4 }}>
            <defs>
              <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0f766e" stopOpacity={0.75} />
                <stop offset="95%" stopColor="#0f766e" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-slate-200" />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              fontSize={9}
              tickFormatter={(value) => {
                // Handle both YYYY-MM-DD and YYYY-MM formats
                if (value.includes('-') && value.length === 7) {
                  // YYYY-MM format
                  return format(new Date(value + '-01'), 'MMM yyyy');
                }
                return format(new Date(value), 'MMM d');
              }}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              width={44}
              fontSize={9}
              tickFormatter={(value) => {
                const numValue = Number(value);
                
                // Format large numbers compactly
                if (numValue >= 1000000) {
                  const millions = numValue / 1000000;
                  return `${currencySymbol}${millions >= 10 ? millions.toFixed(0) : millions.toFixed(1)}M`;
                }
                if (numValue >= 1000) {
                  const thousands = numValue / 1000;
                  return `${currencySymbol}${thousands >= 10 ? thousands.toFixed(0) : thousands.toFixed(1)}k`;
                }
                // For smaller values, show abbreviated format
                return `${currencySymbol}${numValue.toFixed(0)}`;
              }}
            />
            <ChartTooltip 
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const value = payload[0].value as number;
                  return (
                    <div className="rounded-lg border bg-background p-1.5 sm:p-2 shadow-sm">
                      <div className="grid gap-1 sm:gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm text-muted-foreground">Revenue</span>
                          <span className="text-xs sm:text-sm font-medium">{formatCurrency(value)}</span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke="#0f766e"
              fill="url(#colorRevenue)"
              strokeWidth={2}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

export const RevenueChart = memo(RevenueChartComponent);

