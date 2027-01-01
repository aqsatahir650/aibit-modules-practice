'use client';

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

interface DailyRevenue {
  date: string;
  total_bookings: number;
  completed_bookings: number;
  cancelled_bookings: number;
  revenue: number;
  cash_revenue: number;
  card_revenue: number;
}

interface DailyRevenueTableProps {
  data: DailyRevenue[];
}

export function DailyRevenueTable({ data }: DailyRevenueTableProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Daily Revenue</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-center text-slate-500 py-8">No data available</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily Revenue</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Cancelled</TableHead>
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((day) => {
                const methods = [];
                if (Number(day.cash_revenue || 0) > 0) {
                  methods.push({ label: 'Cash', value: Number(day.cash_revenue || 0) });
                }
                if (Number(day.card_revenue || 0) > 0) {
                  methods.push({ label: 'Card', value: Number(day.card_revenue || 0) });
                }

                return (
                  <TableRow key={day.date}>
                    <TableCell className="font-medium">
                      {format(new Date(day.date), 'MMM d, yyyy')}
                    </TableCell>
                    <TableCell className="text-right">{day.total_bookings}</TableCell>
                    <TableCell className="text-right text-green-600">
                      {day.completed_bookings}
                    </TableCell>
                    <TableCell className="text-right text-red-600">
                      {day.cancelled_bookings}
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1 text-sm text-slate-600">
                        {methods.length > 0 ? (
                          methods.map((entry) => <div key={entry.label}>{entry.label}</div>)
                        ) : (
                          <div className="text-slate-400">—</div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="space-y-1 text-sm text-slate-600">
                        {methods.length > 0 ? (
                          methods.map((entry) => (
                            <div key={entry.label}>{formatCurrency(convertFromUSD(entry.value))}</div>
                          ))
                        ) : (
                          <div className="text-slate-400">{formatCurrency(0)}</div>
                        )}
                        <div className="font-semibold text-slate-900">
                          Total: {formatCurrency(convertFromUSD(Number(day.revenue || 0)))}
                        </div>
                      </div>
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

