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
import { useCurrency } from '@/lib/currency-context';

interface ServiceRevenue {
  service_id?: string;
  service_name: string;
  completed_count: number;
  cancelled_count: number;
  times_booked: number;
  attributed_revenue: number;
  attributed_loss: number;
}

interface ServiceRevenueDetailsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  data: ServiceRevenue[];
}

export function ServiceRevenueDetailsSheet({
  isOpen,
  onClose,
  data,
}: ServiceRevenueDetailsSheetProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Sort by revenue (highest first)
  const sortedData = [...data].sort((a, b) => Number(b.attributed_revenue || 0) - Number(a.attributed_revenue || 0));

  // Pagination
  const totalPages = Math.ceil(sortedData.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedData = sortedData.slice(startIndex, endIndex);

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Revenue by Services</SheetTitle>
        </SheetHeader>
        
        <div className="mt-6 space-y-4">
          {/* Summary Stats */}
          <div className="grid grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-600">
                  Total Revenue
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-slate-900">
                  {formatCurrency(convertFromUSD(
                    data.reduce((sum, service) => sum + Number(service.attributed_revenue || 0), 0)
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-600">
                  Total Loss
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-rose-600">
                  {formatCurrency(convertFromUSD(
                    data.reduce((sum, service) => sum + Number(service.attributed_loss || 0), 0)
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-slate-600">
                  Total Services
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-slate-900">
                  {data.length}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Table */}
          {data.length === 0 ? (
            <Card>
              <CardContent className="text-center py-12">
                <p className="text-slate-500">No service data available for this range.</p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Service</TableHead>
                        <TableHead className="text-right">Booked</TableHead>
                        <TableHead className="text-right">Completed</TableHead>
                        <TableHead className="text-right">Cancelled</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                        <TableHead className="text-right">Loss</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedData.map((service, index) => (
                        <TableRow key={service.service_id || service.service_name}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 text-slate-600 text-sm font-semibold flex-shrink-0">
                                {index + 1}
                              </div>
                              <div>
                                <p className="font-medium">{service.service_name}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">{service.times_booked}</TableCell>
                          <TableCell className="text-right">{service.completed_count}</TableCell>
                          <TableCell className="text-right">{service.cancelled_count}</TableCell>
                          <TableCell className="text-right font-semibold">
                            {formatCurrency(convertFromUSD(Number(service.attributed_revenue || 0)))}
                          </TableCell>
                          <TableCell className="text-right">
                            {Number(service.attributed_loss || 0) > 0 ? (
                              <span className="text-rose-600 font-semibold">
                                {formatCurrency(convertFromUSD(Number(service.attributed_loss || 0)))}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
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
