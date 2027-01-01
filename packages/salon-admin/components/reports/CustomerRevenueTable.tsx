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
import { format } from 'date-fns';
import { useCurrency } from '@/lib/currency-context';

interface CustomerRevenue {
  customerId: string;
  customerName: string;
  customerImage?: string | null;
  appointments: number;
  cancelledAppointments: number;
  revenue: number;
  loss: number;
  lastVisit: string | null;
}

interface CustomerRevenueTableProps {
  data: CustomerRevenue[];
}

type GainLossFilter = 'gain' | 'loss';

export function CustomerRevenueTable({ data }: CustomerRevenueTableProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [filter, setFilter] = useState<GainLossFilter>('gain');
  
  if (!data || data.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Revenue by Customer</CardTitle>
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
          <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No customer {filter === 'gain' ? 'revenue' : 'loss'} recorded for this range.</p>
        </CardContent>
      </Card>
    );
  }

  // Filter data based on gain/loss
  const filteredData = data.filter((customer) => {
    if (filter === 'gain') {
      return Number(customer.revenue || 0) > 0;
    } else {
      return Number(customer.loss || 0) > 0;
    }
  });

  if (filteredData.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Revenue by Customer</CardTitle>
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
          <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No customer {filter === 'gain' ? 'revenue' : 'loss'} recorded for this range.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg sm:text-xl">Revenue by Customer</CardTitle>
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
          {filteredData.map((customer) => {
            const amount = filter === 'gain' ? Number(customer.revenue || 0) : Number(customer.loss || 0);
            return (
              <Card key={customer.customerId} className="border border-slate-200">
                <CardContent className="p-3">
                  <div className="flex items-center gap-2 mb-2">
                    {customer.customerImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={customer.customerImage}
                        alt={customer.customerName}
                        className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                      />
                    ) : (
                      <div className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-100 text-slate-600 text-sm font-semibold flex-shrink-0">
                        {customer.customerName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-slate-900 truncate">{customer.customerName}</p>
                      <p className="text-[10px] text-slate-500">{customer.appointments} appointments</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`font-semibold text-xs ${filter === 'loss' ? 'text-rose-600' : 'text-slate-900'}`}>
                        {formatCurrency(convertFromUSD(amount))}
                      </p>
                      {customer.lastVisit && (
                        <p className="text-[10px] text-slate-500 mt-0.5">{format(new Date(customer.lastVisit), 'MMM d, yyyy')}</p>
                      )}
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
                <TableHead className="text-xs sm:text-sm">Customer</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">Appointments</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">{filter === 'gain' ? 'Revenue' : 'Loss'}</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">Last Visit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.map((customer) => {
              const amount = filter === 'gain' ? Number(customer.revenue || 0) : Number(customer.loss || 0);
              return (
                <TableRow key={customer.customerId}>
                    <TableCell className="text-xs sm:text-sm">
                      <div className="flex items-center gap-2 sm:gap-3">
                        {customer.customerImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={customer.customerImage}
                            alt={customer.customerName}
                            className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover flex-shrink-0"
                          />
                        ) : (
                          <div className="flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-slate-100 text-slate-600 text-xs sm:text-sm font-semibold flex-shrink-0">
                            {customer.customerName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="font-medium truncate">{customer.customerName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right text-xs sm:text-sm">{customer.appointments}</TableCell>
                    <TableCell className={`text-right font-semibold text-xs sm:text-sm ${filter === 'loss' ? 'text-rose-600' : ''}`}>
                    {formatCurrency(convertFromUSD(amount))}
                  </TableCell>
                    <TableCell className="text-right text-slate-600 text-xs sm:text-sm">
                    {customer.lastVisit ? format(new Date(customer.lastVisit), 'MMM d, yyyy') : '—'}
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



