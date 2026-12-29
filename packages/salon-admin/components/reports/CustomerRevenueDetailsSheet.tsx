'use client';

import { useState, useEffect } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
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

interface CustomerRevenueDetailsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  data: CustomerRevenue[];
}

type GainLossFilter = 'gain' | 'loss';

export function CustomerRevenueDetailsSheet({
  isOpen,
  onClose,
  data,
}: CustomerRevenueDetailsSheetProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [filter, setFilter] = useState<GainLossFilter>('gain');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Filter data based on gain/loss
  const filteredData = data.filter((customer) => {
    if (filter === 'gain') {
      return Number(customer.revenue || 0) > 0;
    } else {
      return Number(customer.loss || 0) > 0;
    }
  });

  // Pagination
  const totalPages = Math.ceil(filteredData.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedData = filteredData.slice(startIndex, endIndex);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [filter]);

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Revenue by Customer</SheetTitle>
        </SheetHeader>
        
        <div className="mt-6 space-y-4">
          {/* Filter Tabs */}
          <div className="inline-flex gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setFilter('gain')}
              className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-medium rounded-full transition ${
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
              className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-medium rounded-full transition ${
                filter === 'loss'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Loss
            </button>
          </div>

          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-600">
                  Total {filter === 'gain' ? 'Revenue' : 'Loss'}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-xl font-bold ${filter === 'loss' ? 'text-rose-600' : 'text-slate-900'}`}>
                  {formatCurrency(convertFromUSD(
                    filteredData.reduce((sum, customer) => 
                      sum + Number(filter === 'gain' ? customer.revenue || 0 : customer.loss || 0), 0
                    )
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-600">
                  Total Customers
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-slate-900">
                  {filteredData.length}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Table */}
          {filteredData.length === 0 ? (
            <Card>
              <CardContent className="text-center py-12">
                <p className="text-slate-500">No customer {filter === 'gain' ? 'revenue' : 'loss'} recorded for this range.</p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Customer</TableHead>
                        <TableHead className="text-right">Appointments</TableHead>
                        <TableHead className="text-right">{filter === 'gain' ? 'Revenue' : 'Loss'}</TableHead>
                        <TableHead className="text-right">Last Visit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedData.map((customer) => {
                        const amount = filter === 'gain' ? Number(customer.revenue || 0) : Number(customer.loss || 0);
                        return (
                          <TableRow key={customer.customerId}>
                            <TableCell>
                              <div className="flex items-center gap-3">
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
                                <div>
                                  <p className="font-medium">{customer.customerName}</p>
                                  <p className="text-sm text-slate-500">
                                    {customer.appointments} appointments • {customer.cancelledAppointments} cancelled
                                  </p>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-right">{customer.appointments}</TableCell>
                            <TableCell className={`text-right font-semibold ${filter === 'loss' ? 'text-rose-600' : ''}`}>
                              {formatCurrency(convertFromUSD(amount))}
                            </TableCell>
                            <TableCell className="text-right text-slate-600">
                              {customer.lastVisit ? format(new Date(customer.lastVisit), 'MMM d, yyyy') : '—'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-2 border-t border-slate-100 bg-slate-50/60">
                    <p className="text-xs text-slate-500">
                      Page{' '}
                      <span className="font-semibold text-slate-700">{currentPage}</span>{' '}
                      of{' '}
                      <span className="font-semibold text-slate-700">{totalPages}</span>
                    </p>
                    <div className="inline-flex gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage === 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="h-6 px-2 text-xs"
                      >
                        Prev
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage === totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="h-6 px-2 text-xs"
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
