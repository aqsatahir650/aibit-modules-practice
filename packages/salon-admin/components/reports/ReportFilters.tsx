'use client';

import { useState, useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Calendar } from 'lucide-react';

type TimePeriod = 'today' | 'week' | 'month' | 'year' | 'custom' | 'overall';

interface ReportFiltersProps {
  dateRange: TimePeriod;
  loading: boolean;
  onDateRangeChange: (value: TimePeriod) => void;
  customStartDate?: string;
  customEndDate?: string;
  onCustomStartDateChange?: (date: string) => void;
  onCustomEndDateChange?: (date: string) => void;
}

const PERIOD_TABS: Array<{ label: string; value: TimePeriod }> = [
  { label: 'Today', value: 'today' },
  { label: 'Week', value: 'week' },
  { label: 'Month', value: 'month' },
  { label: 'Year', value: 'year' },
  { label: 'Custom', value: 'custom' },
  { label: 'Overall', value: 'overall' },
];

export function ReportFilters({
  dateRange,
  loading,
  onDateRangeChange,
  customStartDate = '',
  customEndDate = '',
  onCustomStartDateChange,
  onCustomEndDateChange,
}: ReportFiltersProps) {
  // Local state to hold date values while user is interacting
  const [localStartDate, setLocalStartDate] = useState<string>(customStartDate);
  const [localEndDate, setLocalEndDate] = useState<string>(customEndDate);

  // Sync local state when props change (but not during user interaction)
  useEffect(() => {
    setLocalStartDate(customStartDate);
    setLocalEndDate(customEndDate);
  }, [customStartDate, customEndDate]);

  // Handle date changes - update local state only
  const handleStartDateChange = (value: string) => {
    setLocalStartDate(value);
  };

  const handleEndDateChange = (value: string) => {
    setLocalEndDate(value);
  };

  // Apply dates when user finishes (on blur or apply button)
  const applyDates = () => {
    if (localStartDate) {
      onCustomStartDateChange?.(localStartDate);
    }
    if (localEndDate) {
      onCustomEndDateChange?.(localEndDate);
    }
  };

  // Handle blur - apply dates when user finishes selecting
  const handleStartDateBlur = () => {
    if (localStartDate && localStartDate !== customStartDate) {
      onCustomStartDateChange?.(localStartDate);
    }
  };

  const handleEndDateBlur = () => {
    if (localEndDate && localEndDate !== customEndDate) {
      onCustomEndDateChange?.(localEndDate);
    }
  };

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg sm:text-xl whitespace-nowrap flex-shrink-0">Report Settings</CardTitle>
          
          {/* Date Range Tabs */}
          <div className="inline-flex flex-wrap gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
            {PERIOD_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => onDateRangeChange(tab.value)}
                disabled={loading}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                  dateRange === tab.value
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
                } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      
      {/* Custom Date Range Picker */}
      {dateRange === 'custom' && (
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6 pt-0 border-t border-slate-200 bg-slate-50">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-4">
            <div className="flex items-center gap-2 text-slate-700">
              <Calendar className="h-4 w-4 text-slate-500" />
              <span className="text-sm font-medium">Custom Date Range</span>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 flex-1">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 flex-1">
                <Label htmlFor="custom-start-date" className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">
                  From:
                </Label>
                <Input
                  id="custom-start-date"
                  type="date"
                  value={localStartDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  onBlur={handleStartDateBlur}
                  disabled={loading}
                  className="w-full sm:w-auto text-sm h-9"
                  max={localEndDate || undefined}
                />
              </div>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 flex-1">
                <Label htmlFor="custom-end-date" className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">
                  To:
                </Label>
                <Input
                  id="custom-end-date"
                  type="date"
                  value={localEndDate}
                  onChange={(e) => handleEndDateChange(e.target.value)}
                  onBlur={handleEndDateBlur}
                  disabled={loading}
                  className="w-full sm:w-auto text-sm h-9"
                  min={localStartDate || undefined}
                />
              </div>
              {/* Optional: Add Apply button for explicit confirmation */}
              {localStartDate && localEndDate && (
                <Button
                  type="button"
                  size="sm"
                  onClick={applyDates}
                  disabled={loading}
                  className="h-9 text-xs px-3"
                >
                  Apply
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
