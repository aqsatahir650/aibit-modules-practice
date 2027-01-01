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

interface ProfessionalPerformance {
  professional_id: string;
  professional_name: string;
  professional_role: string;
  professional_image?: string | null;
  completed_appointments: number;
  cancelled_appointments: number;
  total_revenue: number;
  total_loss: number;
}

interface ProfessionalPerformanceTableProps {
  data: ProfessionalPerformance[];
}

type GainLossFilter = 'gain' | 'loss';

export function ProfessionalPerformanceTable({ data }: ProfessionalPerformanceTableProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [filter, setFilter] = useState<GainLossFilter>('gain');
  
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Professional Revenue</CardTitle>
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
  const filteredData = data.filter((professional) => {
    if (filter === 'gain') {
      return Number(professional.total_revenue || 0) > 0;
    } else {
      return Number(professional.total_loss || 0) > 0;
    }
  });

  if (filteredData.length === 0) {
    return (
      <Card>
        <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="text-lg sm:text-xl">Professional Revenue</CardTitle>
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
          <p className="text-center text-slate-500 py-8">No professional {filter === 'gain' ? 'revenue' : 'loss'} recorded for this range.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-lg sm:text-xl">Professional Revenue</CardTitle>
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
          {filteredData.map((professional) => {
            const amount = filter === 'gain' ? Number(professional.total_revenue || 0) : Number(professional.total_loss || 0);
            const appointmentCount = filter === 'gain' ? professional.completed_appointments : professional.cancelled_appointments;
            return (
              <Card key={professional.professional_id} className="border border-slate-200">
                <CardContent className="p-3">
                  <div className="flex items-center gap-2 mb-2">
                    {professional.professional_image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={professional.professional_image}
                        alt={professional.professional_name}
                        className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                      />
                    ) : (
                      <div className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-100 text-slate-600 text-sm font-semibold flex-shrink-0">
                        {professional.professional_name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-slate-900 truncate">{professional.professional_name}</p>
                      <p className="text-[10px] text-slate-500">{professional.professional_role}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`font-semibold text-xs ${filter === 'loss' ? 'text-rose-600' : 'text-slate-900'}`}>
                        {formatCurrency(convertFromUSD(amount))}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{appointmentCount || 0} appointments</p>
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
                <TableHead className="text-xs sm:text-sm">Professional</TableHead>
                <TableHead className="text-xs sm:text-sm">Role</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">{filter === 'gain' ? 'Paid Appointments' : 'Cancelled Appointments'}</TableHead>
                <TableHead className="text-right text-xs sm:text-sm">{filter === 'gain' ? 'Revenue' : 'Loss'}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.map((professional) => {
              const amount = filter === 'gain' ? Number(professional.total_revenue || 0) : Number(professional.total_loss || 0);
              const appointmentCount = filter === 'gain' ? professional.completed_appointments : professional.cancelled_appointments;
              return (
                <TableRow key={professional.professional_id}>
                    <TableCell className="text-xs sm:text-sm">
                      <div className="flex items-center gap-2 sm:gap-3">
                        {professional.professional_image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={professional.professional_image}
                            alt={professional.professional_name}
                            className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover flex-shrink-0"
                          />
                        ) : (
                          <div className="flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-slate-100 text-slate-600 text-xs sm:text-sm font-semibold flex-shrink-0">
                            {professional.professional_name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="font-medium truncate">{professional.professional_name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-slate-600 text-xs sm:text-sm">{professional.professional_role}</TableCell>
                    <TableCell className="text-right text-slate-900 text-xs sm:text-sm">
                    {appointmentCount || 0}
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

