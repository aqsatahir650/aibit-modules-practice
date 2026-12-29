'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { api, asList, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { Download } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { format, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, subDays } from 'date-fns';
import { ReportFilters } from '@/components/reports/ReportFilters';
import { ReportSummaryCards } from '@/components/reports/ReportSummaryCards';
import { CustomerRevenueTable } from '@/components/reports/CustomerRevenueTable';
import { ProfessionalPerformanceTable } from '@/components/reports/ProfessionalPerformanceTable';
import { ServicePerformanceTable } from '@/components/reports/ServicePerformanceTable';
import { CustomerRevenueDetailsSheet } from '@/components/reports/CustomerRevenueDetailsSheet';
import { ProfessionalRevenueDetailsSheet } from '@/components/reports/ProfessionalRevenueDetailsSheet';
import { ServiceRevenueDetailsSheet } from '@/components/reports/ServiceRevenueDetailsSheet';
import { PaymentMethodBreakdown } from '@/components/reports/PaymentMethodBreakdown';
import { useCurrency } from '@/lib/currency-context';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { CardContent } from '@/components/ui/card';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTxTotalsMap,
  getRevenueAmountForAppointment,
  getRefundAmountForAppointment,
} from '@/lib/revenue-metrics';

type CustomerRevenueRow = {
  customerId: string;
  customerName: string;
  customerImage: string | null;
  appointments: number;
  cancelledAppointments: number;
  revenue: number;
  loss: number;
  lastVisit: string | null;
};

type PaymentMethodRow = {
  method: string;
  revenue: number;
  appointments: number;
};

interface ReportData {
  totalRevenue: number;
  cashRevenue: number;
  cardRevenue: number;
  averageDailyRevenue: number;
  averageTicketValue: number;
  cancellationLoss: number;
  professionalPerformance: any[];
  servicePerformance: any[];
  customerRevenue: CustomerRevenueRow[];
  paymentMethodBreakdown: PaymentMethodRow[];
}

function safeJsonParse<T = any>(value: T): any {
  if (!value) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value as unknown as string);
  } catch {
    return null;
  }
}

type RevenueView = 'overall' | 'customers' | 'professionals' | 'services' | 'payments';
type TimePeriod = 'today' | 'week' | 'month' | 'year' | 'custom' | 'overall';

export default function ReportsPage() {
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<TimePeriod>('week');
  const [customStartDate, setCustomStartDate] = useState<string>(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [customEndDate, setCustomEndDate] = useState<string>(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
  const [revenueView, setRevenueView] = useState<RevenueView>('overall');
  const [customerDetailsOpen, setCustomerDetailsOpen] = useState(false);
  const [professionalDetailsOpen, setProfessionalDetailsOpen] = useState(false);
  const [serviceDetailsOpen, setServiceDetailsOpen] = useState(false);
  const { toast } = useToast();
  const { selectedCurrency, convertFromUSD, formatCurrency, reportingFx } = useCurrency();
  const { salonId, salonReady, viewingAll } = useSalon();
  const scopedSalonId = useScopedSalonId();
  useSignalPageReady(salonReady && !loading && reportData !== null);

  useEffect(() => {
    if (!salonReady) return;
    generateReport();
    // reportingFx: All-Branches totals must recompute when HQ rates / currency change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRange, customStartDate, customEndDate, salonReady, salonId, viewingAll, reportingFx]);

  function getDateRange() {
    const now = new Date();
    switch (dateRange) {
      case 'today':
        return { start: startOfDay(now), end: endOfDay(now) };
      case 'week':
        return { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) };
      case 'month':
        return { start: startOfMonth(now), end: endOfMonth(now) };
      case 'year':
        return { start: startOfYear(now), end: endOfYear(now) };
      case 'custom':
        return { 
          start: startOfDay(new Date(customStartDate)), 
          end: endOfDay(new Date(customEndDate)) 
        };
        case 'overall':
          return null; // 👈 IMPORTANT
      default:
        return { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) };
    }
  }

  async function generateReport() {
    setLoading(true);
    try {
      const range = getDateRange(); // can be null for 'overall'
  
      const from = range ? format(range.start, 'yyyy-MM-dd') : format(subDays(startOfDay(new Date()), 730), 'yyyy-MM-dd');
      const to = range ? format(range.end, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd');
      const detail = (await api.reportsDetail(from, to, scopedSalonId)) as ReportData;
      setReportData({
        totalRevenue: Number(detail.totalRevenue || 0),
        cashRevenue: Number(detail.cashRevenue || 0),
        cardRevenue: Number(detail.cardRevenue || 0),
        averageDailyRevenue: Number(detail.averageDailyRevenue || 0),
        averageTicketValue: Number(detail.averageTicketValue || 0),
        cancellationLoss: Number(detail.cancellationLoss || 0),
        professionalPerformance: detail.professionalPerformance || [],
        servicePerformance: detail.servicePerformance || [],
        customerRevenue: detail.customerRevenue || [],
        paymentMethodBreakdown: detail.paymentMethodBreakdown || [],
      });
      return;
    } catch (error: any) {
      console.error('Error generating report:', error);
      toast({ title: 'Error', description: error.message || 'Failed to generate report', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }
  
  // ---------------- EXPORT TO CSV ----------------
  const fmtMoney = (amountUsd: number) => {
    const converted = convertFromUSD(Number(amountUsd || 0));
    const currencySymbols: Record<string, string> = {
      'USD': '$',
      'PKR': 'PKR ',
      'GBP': '£',
      'EUR': '€',
      'JPY': '¥',
      'CNY': '¥',
      'INR': 'Rs ',
      'CAD': 'C$',
      'AUD': 'A$',
    };
    const symbol = currencySymbols[selectedCurrency] || selectedCurrency + ' ';
    return `${symbol}${converted.toFixed(2)}`;
  };

  const csvEscape = (value: unknown) => {
    if (value === null || value === undefined) return '';
    let str = String(value);
    str = str.replace(/—/g, '-').replace(/–/g, '-');
    str = str.replace(/[\u200B-\u200D\uFEFF]/g, '');
    const mustQuote = /[",\r\n]/.test(str);
    const escaped = str.replace(/"/g, '""');
    return mustQuote ? `"${escaped}"` : escaped;
  };

  const toCsv = (rows: Array<Array<unknown>>) =>
    rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');

  const downloadCsv = (csvRows: Array<Array<unknown>>, filename: string) => {
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + toCsv(csvRows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  function getReportPeriodLabel() {
    const range = getDateRange();
    const periodStart = range ? format(range.start, 'yyyy-MM-dd') : 'Overall';
    const periodEnd = range ? format(range.end, 'yyyy-MM-dd') : '';
    return { range, periodStart, periodEnd };
  }

  function exportCardToCSV(card: 'customers' | 'professionals' | 'services') {
    if (!reportData) return;

    const { range, periodStart, periodEnd } = getReportPeriodLabel();
    const periodLabel = range
      ? `${format(range.start, 'MMM d, yyyy')} - ${format(range.end, 'MMM d, yyyy')}`
      : 'Overall';

    let title = '';
    let headers: string[] = [];
    let body: Array<Array<unknown>> = [];
    let filename = '';

    if (card === 'customers') {
      title = 'REVENUE BY CUSTOMER';
      headers = ['Customer Name', 'Total Appointments', 'Cancelled Appointments', 'Revenue', 'Loss', 'Last Visit'];
      body = reportData.customerRevenue.map((c: any) => [
        c.customerName || 'Customer',
        Number(c.appointments || 0),
        Number(c.cancelledAppointments || 0),
        Number(c.revenue || 0) > 0 ? fmtMoney(c.revenue) : '-',
        Number(c.loss || 0) > 0 ? fmtMoney(c.loss) : '-',
        c.lastVisit ? format(new Date(c.lastVisit), 'MMM d, yyyy') : '-',
      ]);
      filename = `Revenue_by_Customer_${periodStart}${periodEnd ? `_${periodEnd}` : ''}.csv`;
    } else if (card === 'professionals') {
      title = 'REVENUE BY PROFESSIONALS';
      headers = ['Professional Name', 'Role', 'Completed Appointments', 'Cancelled Appointments', 'Revenue', 'Loss'];
      body = reportData.professionalPerformance.map((p: any) => [
        p.professional_name || 'N/A',
        p.professional_role || 'N/A',
        Number(p.completed_appointments || 0),
        Number(p.cancelled_appointments || 0),
        Number(p.total_revenue || 0) > 0 ? fmtMoney(p.total_revenue) : '-',
        Number(p.total_loss || 0) > 0 ? fmtMoney(p.total_loss) : '-',
      ]);
      filename = `Revenue_by_Professionals_${periodStart}${periodEnd ? `_${periodEnd}` : ''}.csv`;
    } else {
      title = 'REVENUE BY SERVICES';
      headers = ['Service Name', 'Times Booked', 'Completed', 'Cancelled', 'Revenue', 'Loss'];
      body = reportData.servicePerformance.map((s: any) => [
        s.service_name || 'Unknown Service',
        Number(s.times_booked || 0),
        Number(s.completed_count || 0),
        Number(s.cancelled_count || 0),
        Number(s.attributed_revenue || 0) > 0 ? fmtMoney(s.attributed_revenue) : '-',
        Number(s.attributed_loss || 0) > 0 ? fmtMoney(s.attributed_loss) : '-',
      ]);
      filename = `Revenue_by_Services_${periodStart}${periodEnd ? `_${periodEnd}` : ''}.csv`;
    }

    downloadCsv(
      [
        [title],
        [],
        ['Report Period', periodLabel],
        ['Currency', selectedCurrency],
        ['Generated', format(new Date(), 'MMM d, yyyy h:mm a')],
        [],
        headers,
        ...body,
      ],
      filename
    );
  }

  function exportToCSV() {
    if (!reportData) return;

    const { range, periodStart, periodEnd } = getReportPeriodLabel();

    const csvRows: Array<Array<unknown>> = [
      ['SALON MANAGEMENT REPORT'],
      [],
      ['Report Period', range ? `${format(range.start, 'MMM d, yyyy')} - ${format(range.end, 'MMM d, yyyy')}` : 'Overall'],
      ['Period Start', periodStart],
      ['Period End', periodEnd],
      ['Currency', selectedCurrency],
      ['Generated', format(new Date(), 'MMM d, yyyy h:mm a')],
      [],
      ['SUMMARY'],
      ['Metric', 'Value'],
      ['Total Revenue', fmtMoney(reportData.totalRevenue)],
      ['Cash Revenue', fmtMoney(reportData.cashRevenue)],
      ['Card Revenue', fmtMoney(reportData.cardRevenue)],
      ['Cancellation Loss', fmtMoney(reportData.cancellationLoss)],
      [],
      ['PROFESSIONAL PERFORMANCE'],
      ['Professional Name', 'Role', 'Completed Appointments', 'Cancelled Appointments', 'Revenue', 'Loss'],
      ...reportData.professionalPerformance.map((p: any) => {
        return [
          p.professional_name || 'N/A',
          p.professional_role || 'N/A',
          Number(p.completed_appointments || 0),
          Number(p.cancelled_appointments || 0),
          Number(p.total_revenue || 0) > 0 ? fmtMoney(p.total_revenue) : '-',
          Number(p.total_loss || 0) > 0 ? fmtMoney(p.total_loss) : '-',
        ];
      }),
      [],
      ['SERVICE PERFORMANCE'],
      ['Service Name', 'Times Booked', 'Completed', 'Cancelled', 'Revenue', 'Loss'],
      ...reportData.servicePerformance.map((s: any) => {
        return [
          s.service_name || 'Unknown Service',
          Number(s.times_booked || 0),
          Number(s.completed_count || 0),
          Number(s.cancelled_count || 0),
          Number(s.attributed_revenue || 0) > 0 ? fmtMoney(s.attributed_revenue) : '-',
          Number(s.attributed_loss || 0) > 0 ? fmtMoney(s.attributed_loss) : '-',
        ];
      }),
      [],
      ['CUSTOMER REVENUE'],
      ['Customer Name', 'Total Appointments', 'Cancelled Appointments', 'Revenue', 'Loss', 'Last Visit'],
      ...reportData.customerRevenue.map((c: any) => {
        return [
          c.customerName || 'Customer',
          Number(c.appointments || 0),
          Number(c.cancelledAppointments || 0),
          Number(c.revenue || 0) > 0 ? fmtMoney(c.revenue) : '-',
          Number(c.loss || 0) > 0 ? fmtMoney(c.loss) : '-',
          c.lastVisit ? format(new Date(c.lastVisit), 'MMM d, yyyy') : '-',
        ];
      }),
      [],
      ['PAYMENT METHOD BREAKDOWN'],
      ['Payment Method', 'Revenue', 'Appointments'],
      ...reportData.paymentMethodBreakdown.map((p: any) => {
        return [
          p.method || 'Unknown',
          Number(p.revenue || 0) > 0 ? fmtMoney(p.revenue) : '-',
          Number(p.appointments || 0),
        ];
      }),
    ];

    downloadCsv(csvRows, `Salon_Report_${periodStart}_${periodEnd}.csv`);
  }
  

  const renderInsightSections = () => {
    if (!reportData) return null;

    switch (revenueView) {
      case 'customers':
        return (
          <CustomerRevenueTable data={reportData.customerRevenue} />
        );
      case 'professionals':
        return (
          <ProfessionalPerformanceTable data={reportData.professionalPerformance} />
        );
      case 'services':
        return (
          <ServicePerformanceTable data={reportData.servicePerformance} />
        );
      case 'payments':
        return (
          <PaymentMethodBreakdown data={reportData.paymentMethodBreakdown} />
        );
      default:
        return (
          <div className="space-y-4 sm:space-y-6">
            {/* Top Performers Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              {/* Revenue by Customer */}
              <Card>
                <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4 flex flex-row items-center justify-between space-y-0 gap-2">
                  <CardTitle className="text-lg sm:text-xl">Revenue by Customer</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs shrink-0"
                    onClick={() => exportCardToCSV('customers')}
                    disabled={loading || reportData.customerRevenue.length === 0}
                  >
                    <Download className="h-3.5 w-3.5 mr-1" />
                    Export
                  </Button>
                </CardHeader>
                <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
                  {reportData.customerRevenue.length > 0 ? (
                    <>
                      <div className="space-y-3 sm:space-y-4">
                        {reportData.customerRevenue.slice(0, 5).map((customer, index) => (
                          <div key={customer.customerId} className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 last:border-0">
                            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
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
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm sm:text-base text-slate-900 truncate">{customer.customerName}</p>
                                <p className="text-[10px] sm:text-xs text-slate-500">
                                  {customer.appointments} appointment{customer.appointments !== 1 ? 's' : ''} •{' '}
                                  {customer.cancelledAppointments} cancelled
                                </p>
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="font-semibold text-xs sm:text-sm text-slate-900">{formatCurrency(convertFromUSD(Number(customer.revenue || 0)))}</p>
                              {Number(customer.loss || 0) > 0 && (
                                <p className="text-[10px] sm:text-xs text-rose-600">-{formatCurrency(convertFromUSD(Number(customer.loss || 0)))} loss</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      {reportData.customerRevenue.length >= 5 && (
                        <div className="pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setCustomerDetailsOpen(true)}
                            className="text-xs text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] font-medium underline transition-colors"
                          >
                            View More ({reportData.customerRevenue.length - 5} more)
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No customer data available</p>
                  )}
                </CardContent>
              </Card>

              {/* Revenue by Professionals */}
              <Card>
                <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4 flex flex-row items-center justify-between space-y-0 gap-2">
                  <CardTitle className="text-lg sm:text-xl">Revenue by Professionals</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs shrink-0"
                    onClick={() => exportCardToCSV('professionals')}
                    disabled={loading || reportData.professionalPerformance.length === 0}
                  >
                    <Download className="h-3.5 w-3.5 mr-1" />
                    Export
                  </Button>
                </CardHeader>
                <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
                  {reportData.professionalPerformance.length > 0 ? (
                    <>
                      <div className="space-y-3 sm:space-y-4">
                        {reportData.professionalPerformance.slice(0, 5).map((professional, index) => (
                          <div key={professional.professional_id} className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 last:border-0">
                            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                              {(professional as any).professional_image ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={(professional as any).professional_image}
                                  alt={professional.professional_name}
                                  className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover flex-shrink-0"
                                />
                              ) : (
                                <div className="flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-slate-100 text-slate-600 text-xs sm:text-sm font-semibold flex-shrink-0">
                                  {professional.professional_name.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm sm:text-base text-slate-900 truncate">{professional.professional_name}</p>
                                <p className="text-[10px] sm:text-xs text-slate-500">
                                  {professional.professional_role} • {professional.completed_appointments} completed •{' '}
                                  {professional.cancelled_appointments} cancelled
                                </p>
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="font-semibold text-xs sm:text-sm text-slate-900">{formatCurrency(convertFromUSD(Number(professional.total_revenue || 0)))}</p>
                              {Number(professional.total_loss || 0) > 0 && (
                                <p className="text-[10px] sm:text-xs text-rose-600">-{formatCurrency(convertFromUSD(Number(professional.total_loss || 0)))} loss</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      {reportData.professionalPerformance.length >= 5 && (
                        <div className="pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setProfessionalDetailsOpen(true)}
                            className="text-xs text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] font-medium underline transition-colors"
                          >
                            View More ({reportData.professionalPerformance.length - 5} more)
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No professional data available</p>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Services and Payment Methods Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              {/* Revenue by Services */}
              <Card>
                <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4 flex flex-row items-center justify-between space-y-0 gap-2">
                  <CardTitle className="text-lg sm:text-xl">Revenue by Services</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs shrink-0"
                    onClick={() => exportCardToCSV('services')}
                    disabled={loading || reportData.servicePerformance.length === 0}
                  >
                    <Download className="h-3.5 w-3.5 mr-1" />
                    Export
                  </Button>
                </CardHeader>
                <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6">
                  {reportData.servicePerformance.length > 0 ? (
                    <>
                      <div className="space-y-3 sm:space-y-4">
                        {reportData.servicePerformance.slice(0, 5).map((service, index) => (
                          <div key={service.service_id || service.service_name} className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 last:border-0">
                            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                              <div className="flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 text-slate-600 text-xs sm:text-sm font-semibold flex-shrink-0">
                                {index + 1}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm sm:text-base text-slate-900 truncate">{service.service_name}</p>
                                <p className="text-[10px] sm:text-xs text-slate-500">
                                  {service.completed_count} completed • {service.times_booked} booked •{' '}
                                  {service.cancelled_count} cancelled
                                </p>
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="font-semibold text-xs sm:text-sm text-slate-900">{formatCurrency(convertFromUSD(Number(service.attributed_revenue || 0)))}</p>
                              {Number(service.attributed_loss || 0) > 0 && (
                                <p className="text-[10px] sm:text-xs text-rose-600">-{formatCurrency(convertFromUSD(Number(service.attributed_loss || 0)))} loss</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      {reportData.servicePerformance.length >= 5 && (
                        <div className="pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setServiceDetailsOpen(true)}
                            className="text-xs text-[var(--admin-blue)] hover:text-[var(--admin-blue-strong)] font-medium underline transition-colors"
                          >
                            View More ({reportData.servicePerformance.length - 5} more)
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-center text-xs sm:text-sm text-slate-500 py-6 sm:py-8">No service data available</p>
                  )}
                </CardContent>
              </Card>

              {/* Payment Method Breakdown */}
              <PaymentMethodBreakdown data={reportData.paymentMethodBreakdown} />
            </div>
          </div>
        );
    }
  };

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Reports</h1>
            <p className="text-sm sm:text-base text-slate-600 mt-1">Analytics and performance insights</p>
          </div>
          <Button onClick={exportToCSV} disabled={!reportData || loading} size="sm" className="w-full sm:w-auto text-sm">
            <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1.5 sm:mr-2" />
            Export CSV
          </Button>
        </div>

        <ReportFilters
          dateRange={dateRange}
          loading={loading}
          onDateRangeChange={setDateRange}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          onCustomStartDateChange={setCustomStartDate}
          onCustomEndDateChange={setCustomEndDate}
        />

        {loading && !reportData ? (
          <div className="flex items-center justify-center gap-3 py-16 text-sm text-slate-500">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--admin-border)] border-t-[var(--admin-blue)]" />
            Loading reports…
          </div>
        ) : null}

        {reportData && (
          <>
            <ReportSummaryCards
              totalRevenue={reportData.totalRevenue}
              cashRevenue={reportData.cashRevenue}
              cardRevenue={reportData.cardRevenue}
              averageDailyRevenue={reportData.averageDailyRevenue}
              averageTicketValue={reportData.averageTicketValue}
              cancellationLoss={reportData.cancellationLoss}
            />

            {/* Report View Tabs */}
            <Card>
              <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <CardTitle className="text-lg sm:text-xl whitespace-nowrap flex-shrink-0">Report View</CardTitle>
                  <div className="inline-flex flex-wrap gap-1 sm:gap-2 bg-slate-50 rounded-full p-1 border border-slate-200">
                    {[
                      { label: 'Overview', value: 'overall' as RevenueView },
                      { label: 'By Customer', value: 'customers' as RevenueView },
                      { label: 'By Professional', value: 'professionals' as RevenueView },
                      { label: 'By Service', value: 'services' as RevenueView },
                      { label: 'By Payment', value: 'payments' as RevenueView },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setRevenueView(option.value)}
                        disabled={loading}
                        className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition ${
                          revenueView === option.value
                            ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                            : 'text-slate-500 hover:text-slate-900'
                        } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
            </Card>

            {renderInsightSections()}
          </>
        )}
      </div>

      {/* Detail Sheets */}
      {reportData && (
        <>
          <CustomerRevenueDetailsSheet
            isOpen={customerDetailsOpen}
            onClose={() => setCustomerDetailsOpen(false)}
            data={reportData.customerRevenue}
          />
          <ProfessionalRevenueDetailsSheet
            isOpen={professionalDetailsOpen}
            onClose={() => setProfessionalDetailsOpen(false)}
            data={reportData.professionalPerformance}
          />
          <ServiceRevenueDetailsSheet
            isOpen={serviceDetailsOpen}
            onClose={() => setServiceDetailsOpen(false)}
            data={reportData.servicePerformance}
          />
        </>
      )}
    </DashboardLayout>
  );
}
