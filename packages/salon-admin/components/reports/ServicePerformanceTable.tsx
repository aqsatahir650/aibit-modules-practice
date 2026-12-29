'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useCurrency } from '@/lib/currency-context';

interface ServicePerformance {
  service_id: string;
  service_name: string;
  times_booked: number;
  completed_count: number;
  cancelled_count: number;
  attributed_revenue: number;
  attributed_loss: number;
}

interface ServicePerformanceTableProps {
  data: ServicePerformance[];
}

type GainLossFilter = 'gain' | 'loss';

export function ServicePerformanceTable({ data }: ServicePerformanceTableProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [filter, setFilter] = useState<GainLossFilter>('gain');
  
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Service Performance</CardTitle>
            <div className="inline-flex gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setFilter('gain')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                  filter === 'gain'
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Gain
              </button>
              <button
                type="button"
                onClick={() => setFilter('loss')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                  filter === 'loss'
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Loss
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
          <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No data available</p>
        </CardContent>
      </Card>
    );
  }

  // Filter data based on gain/loss
  const filteredData = data.filter((service) => {
    if (filter === 'gain') {
      return Number(service.attributed_revenue || 0) > 0;
    } else {
      return Number(service.attributed_loss || 0) > 0;
    }
  });

  if (filteredData.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Service Performance</CardTitle>
            <div className="inline-flex gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setFilter('gain')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                  filter === 'gain'
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Gain
              </button>
              <button
                type="button"
                onClick={() => setFilter('loss')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                  filter === 'loss'
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Loss
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-center text-slate-500 py-8">No service {filter === 'gain' ? 'revenue' : 'loss'} recorded for this range.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg sm:text-xl">Service Performance</CardTitle>
          <div className="inline-flex gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setFilter('gain')}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                filter === 'gain'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Gain
            </button>
            <button
              type="button"
              onClick={() => setFilter('loss')}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                filter === 'loss'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Loss
            </button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {/* Mobile Card View */}
        <div className="block md:hidden space-y-2 px-3 pb-3 max-h-[600px] overflow-y-auto">
          {filteredData.map((service) => {
            const amount = filter === 'gain' ? Number(service.attributed_revenue || 0) : Number(service.attributed_loss || 0);
            const count = filter === 'gain' ? service.completed_count : service.cancelled_count;
            return (
              <Card key={service.service_id || service.service_name} className="border border-slate-200">
                <CardContent className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-slate-900 truncate">{service.service_name}</p>
                      <p className="text-[10px] text-slate-500">
                        {service.times_booked} booked • {count || 0} {filter === 'gain' ? 'completed' : 'cancelled'}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`font-semibold text-xs ${filter === 'loss' ? 'text-rose-600' : 'text-slate-900'}`}>
                        {formatCurrency(convertFromUSD(amount))}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto max-h-[600px] overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
                <TableHead className="text-xs sm:text-sm">Service</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">Times Booked</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">{filter === 'gain' ? 'Completed' : 'Cancelled'}</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">{filter === 'gain' ? 'Revenue' : 'Loss'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.map((service) => {
              const amount = filter === 'gain' ? Number(service.attributed_revenue || 0) : Number(service.attributed_loss || 0);
              const count = filter === 'gain' ? service.completed_count : service.cancelled_count;
              return (
                <TableRow key={service.service_id || service.service_name}>
                    <TableCell className="font-medium text-xs sm:text-sm">{service.service_name}</TableCell>
                    <TableCell className="text-right text-xs sm:text-sm">{service.times_booked}</TableCell>
                    <TableCell className={`text-right text-xs sm:text-sm ${filter === 'gain' ? 'text-green-600' : 'text-rose-600'}`}>
                    {count || 0}
                  </TableCell>
                    <TableCell className={`text-right font-medium text-xs sm:text-sm ${filter === 'loss' ? 'text-rose-600' : ''}`}>
                    {formatCurrency(convertFromUSD(amount))}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
      </CardContent>
    </Card>
  );
}

