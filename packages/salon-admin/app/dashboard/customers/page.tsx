'use client';

import { useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { api, asList, fetchAllPages } from '@/lib/api-client';
import { getPageSnapshot, pageSnapshotKey, setPageSnapshot } from '@/lib/page-snapshot-cache';
import { Mail, Phone, Calendar, UserCheck, Power, PanelRightOpen, Search, LayoutGrid, Users, CalendarDays, CircleDollarSign } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useRequireBranchAction } from '@/hooks/useRequireBranchAction';
import { format } from 'date-fns';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useCurrency } from '@/lib/currency-context';
import { CustomerDeactivationDialog } from '@/components/customers/CustomerDeactivationDialog';
import { CustomerDetailsDialog } from '@/components/customers/CustomerDetailsDialog';
import { CustomerAvatar } from '@/components/customers/CustomerAvatar';
import { formatDisplayPhone } from '@/lib/phone-utils';
import { customerMatchesSearch } from '@/lib/list-search';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface CustomerProfile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  mobile: string | null;
  country_code: string | null;
  email: string | null;
  date_of_birth: string | null;
  gender: string | null;
  profile_image_url: string | null;
  created_at: string | null;
  updated_at: string | null;
  role: string | null;
  account_status: string | null;
  preferred_salon_id?: string | null;
  appointment_count?: number;
  // Reference ID fields
  reference_id?: string | null;
  customer_number?: number | null;
  year?: number | null;
  month?: number | null;
  // Display-only fields (from auth.users fallback, not stored in profiles)
  _displayFirstName?: string | null;
  _displayLastName?: string | null;
}

export default function CustomersPage() {
  const { salonId, salonReady, viewingAll } = useSalon();
  const { requireBranch } = useRequireBranchAction();
  const scopedSalonId = useScopedSalonId();
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'outstanding'>('all');
  const customersSnapKey = pageSnapshotKey(`customers:${statusFilter}`, scopedSalonId);
  const initialSnap = getPageSnapshot<{
    customers: CustomerProfile[];
    appointmentCounts: { [key: string]: number };
  }>(customersSnapKey);

  const [customers, setCustomers] = useState<CustomerProfile[]>(() => initialSnap?.customers || []);
  const [appointmentCounts, setAppointmentCounts] = useState<{ [key: string]: number }>(
    () => initialSnap?.appointmentCounts || {}
  );
  const [outstandingByUser, setOutstandingByUser] = useState<
    Record<string, { outstanding_usd: number; outstanding_appointment_count: number }>
  >({});
  const [collectingUserId, setCollectingUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !(initialSnap?.customers?.length));
  useSignalPageReady(salonReady && !loading);
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [customerTotal, setCustomerTotal] = useState(0);
  const [customerSummary, setCustomerSummary] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    appointments: 0,
  });
  const { toast } = useToast();

  // Deactivation dialog state (for customers with active appointments)
  const [deactivationTarget, setDeactivationTarget] = useState<{ id: string; name: string } | null>(null);
  const [deactivationDialogOpen, setDeactivationDialogOpen] = useState(false);

  // Simple confirm dialog state (activate / deactivate-no-appointments)
  const [confirmTarget, setConfirmTarget] = useState<{
    id: string;
    name: string;
    action: 'activate' | 'deactivate';
  } | null>(null);
  const [detailsCustomer, setDetailsCustomer] = useState<CustomerProfile | null>(null);
  const customersRef = useRef<CustomerProfile[]>([]);
  customersRef.current = customers;

  useEffect(() => {
    if (!salonReady) return;
    const key = pageSnapshotKey(`customers:${statusFilter}`, scopedSalonId);
    const snap = getPageSnapshot<{
      customers: CustomerProfile[];
      appointmentCounts: { [key: string]: number };
    }>(key);
    if (snap?.customers?.length) {
      setCustomers(snap.customers);
      setAppointmentCounts(snap.appointmentCounts || {});
      setLoading(false);
    }
    void fetchCustomers({ silent: Boolean(snap?.customers?.length) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, salonReady, salonId, viewingAll, currentPage, itemsPerPage, deferredSearch]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, deferredSearch, itemsPerPage]);

  async function fetchCustomers(opts?: { silent?: boolean }) {
    const silent = Boolean(opts?.silent);
    try {
      if (!silent && customersRef.current.length === 0) {
        setLoading(true);
      }

      let outstandingMap: Record<
        string,
        { outstanding_usd: number; outstanding_appointment_count: number }
      > = {};
      let adminIds = new Set<string>();

      const applyCustomerRows = (customersData: CustomerProfile[]) => {
        const onlyCustomers = (customersData || []).filter((customer) => {
          if (adminIds.has(customer.id)) return false;
          const role = String(customer.role || '').toLowerCase();
          if (role === 'admin' || role === 'super_admin') return false;
          return true;
        });
        const counts: { [key: string]: number } = {};
        onlyCustomers.forEach((customer) => {
          counts[customer.id] = Number(customer.appointment_count || 0);
        });
        setAppointmentCounts(counts);
        setCustomers(onlyCustomers);
        return { onlyCustomers, counts };
      };

      const customersPayload = (await api.customers(
        {
          page: currentPage,
          pageSize: itemsPerPage,
          status:
            statusFilter === 'all' || statusFilter === 'outstanding'
              ? undefined
              : statusFilter,
          outstanding: statusFilter === 'outstanding' ? '1' : undefined,
          q: deferredSearch.trim() || undefined,
          includeCounts: '1',
        },
        scopedSalonId
      )) as { items?: CustomerProfile[]; total?: number };
      const customersData = asList<CustomerProfile>(customersPayload);
      setCustomerTotal(Number(customersPayload?.total || customersData.length || 0));
      applyCustomerRows(customersData);
      if (!silent) setLoading(false);
      try {
        const summary = (await api.customersSummary(scopedSalonId)) as {
          total?: number;
          active?: number;
          inactive?: number;
          appointments?: number;
        };
        setCustomerSummary({
          total: Number(summary?.total || 0),
          active: Number(summary?.active || 0),
          inactive: Number(summary?.inactive || 0),
          appointments: Number(summary?.appointments || 0),
        });
      } catch {
        /* keep previous summary */
      }

      try {
        const rows = asList<any>(await api.outstandingFeeCustomers(scopedSalonId));
        for (const row of rows || []) {
          const id = String(row.id || '');
          if (!id) continue;
          outstandingMap[id] = {
            outstanding_usd: Number(row.outstanding_usd) || 0,
            outstanding_appointment_count: Number(row.outstanding_appointment_count) || 0,
          };
        }
      } catch {
        outstandingMap = {};
      }
      setOutstandingByUser(outstandingMap);

      let adminRows: Array<{ user_id?: string | null }> = [];
      try {
        adminRows = asList(await api.admins());
      } catch {
        adminRows = [];
      }
      adminIds = new Set(
        (adminRows || [])
          .map((row) => row.user_id)
          .filter((id): id is string => Boolean(id))
      );

      const { onlyCustomers, counts } = applyCustomerRows(customersData);
      setPageSnapshot(pageSnapshotKey(`customers:${statusFilter}`, scopedSalonId), {
        customers: onlyCustomers,
        appointmentCounts: counts,
      });
    } catch (error: any) {
      console.error('Error fetching customers:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to fetch customers',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }

  /** Resolve display name for a customer */
  function resolveCustomerName(customerId: string): string {
    const customer = customers.find((c) => c.id === customerId);
    if (!customer) return 'Customer';
    const first = customer.first_name || customer._displayFirstName || '';
    const last = customer.last_name || customer._displayLastName || '';
    return `${first} ${last}`.trim() || 'Customer';
  }

  /**
   * Called by the toggle button.
   * - Activating  → opens the simple confirm dialog immediately.
   * - Deactivating → checks for active appointments first:
   *     • none found → simple confirm dialog
   *     • found      → full deactivation dialog (cancel appointments + deactivate)
   */
  async function toggleCustomerStatus(customerId: string, currentStatus: string | null) {
    const newStatus = currentStatus === 'inactive' ? 'active' : 'inactive';
    if (
      !requireBranch(
        newStatus === 'active' ? 'activate this customer' : 'deactivate this customer',
      )
    ) {
      return;
    }
    const name = resolveCustomerName(customerId);

    if (newStatus === 'active') {
      // Always show confirm before activating
      setConfirmTarget({ id: customerId, name, action: 'activate' });
      return;
    }

    // Deactivating — check for active future appointments first
    try {
      const today = new Date().toISOString().split('T')[0];
      const activeAppts = (
        asList<any>(
          await api.appointments({ page: 1, pageSize: 50, userId: customerId, from: today }, scopedSalonId),
        )
      ).filter((row) => ['confirmed', 'pending', 'no_show'].includes(row.status));

      if (activeAppts && activeAppts.length > 0) {
        // Has active appointments → open the full deactivation dialog
        setDeactivationTarget({ id: customerId, name });
        setDeactivationDialogOpen(true);
      } else {
        // No active appointments → simple confirm dialog
        setConfirmTarget({ id: customerId, name, action: 'deactivate' });
      }
    } catch (error: any) {
      toast({ title: 'Error', description: error.message || 'Failed to check appointments', variant: 'destructive' });
    }
  }

  /** Executes a simple activate / deactivate (no appointment cancellation needed). */
  async function applyStatusChange(customerId: string, action: 'activate' | 'deactivate') {
    try {
      await api.setCustomerStatus(customerId, action === 'activate' ? 'active' : 'inactive');

      toast({
        title: action === 'activate' ? 'Customer activated' : 'Customer deactivated',
        description: `Customer account has been ${action === 'activate' ? 'activated' : 'deactivated'} successfully.`,
      });
      await fetchCustomers();
    } catch (error: any) {
      toast({ title: 'Error', description: error.message || 'Failed to update customer status', variant: 'destructive' });
    }
  }

  // Helper function to get display name (with fallback to auth metadata)
  function getDisplayName(customer: CustomerProfile): { first: string; last: string } {
    return {
      first: customer.first_name || customer._displayFirstName || '',
      last: customer.last_name || customer._displayLastName || '',
    };
  }

  const filteredCustomers = customers;

  const customerListStats = useMemo(() => {
    let active = 0;
    let appointments = 0;
    let outstandingUsd = 0;
    for (const customer of customers) {
      if (customer.account_status !== 'inactive') active += 1;
      appointments += Number(appointmentCounts[customer.id] || customer.appointment_count || 0);
      outstandingUsd += Number(outstandingByUser[customer.id]?.outstanding_usd || 0);
    }
    return {
      total: customerSummary.total || customerTotal,
      active: customerSummary.active,
      appointments: customerSummary.appointments,
      inactive: customerSummary.inactive,
      outstandingUsd,
      outstandingCount: Object.values(outstandingByUser).filter((r) => (r.outstanding_usd || 0) > 0.009)
        .length,
    };
  }, [customers, appointmentCounts, outstandingByUser, customerSummary, customerTotal]);

  async function collectCustomerOutstanding(customerId: string) {
    if (!requireBranch('collect outstanding fees')) return;
    setCollectingUserId(customerId);
    try {
      const summary = (await api.collectOutstandingFees(
        { userId: customerId },
        scopedSalonId
      )) as { totalUsd?: number };
      toast({
        title: 'Outstanding fees collected',
        description:
          Number(summary?.totalUsd || 0) > 0.009
            ? `Remaining dues: $${Number(summary.totalUsd).toFixed(2)}`
            : 'All outstanding cash fees marked collected.',
      });
      await fetchCustomers({ silent: true });
    } catch (error: any) {
      toast({
        title: 'Could not collect',
        description: error.message || 'Failed to collect outstanding fees',
        variant: 'destructive',
      });
    } finally {
      setCollectingUserId(null);
    }
  }

  const totalPages = Math.ceil(customerTotal / itemsPerPage) || 1;
  const startIndex = customerTotal === 0 ? 0 : (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + filteredCustomers.length;
  const paginatedCustomers = filteredCustomers;
  const showingEnd = filteredCustomers.length === 0 ? 0 : endIndex;

  const statusTabs: Array<{
    key: typeof statusFilter;
    label: string;
    count: number;
  }> = [
    { key: 'all', label: 'All', count: customerListStats.total },
    {
      key: 'active',
      label: 'Active',
      count:
        customerListStats.active,
    },
    {
      key: 'inactive',
      label: 'Deactivated',
      count:
        customerListStats.inactive ?? Math.max(customerListStats.total - customerListStats.active, 0),
    },
    {
      key: 'outstanding',
      label: 'Outstanding dues',
      count: customerListStats.outstandingCount,
    },
  ];

  const kpiCards = [
    {
      key: 'total',
      label: 'Total Customers',
      value: String(customerListStats.total),
      icon: LayoutGrid,
      tone: 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]',
      valueClass: 'text-[var(--admin-blue-strong)]',
    },
    {
      key: 'active',
      label: 'Active Customers',
      value: String(customerListStats.active),
      icon: Users,
      tone: 'bg-emerald-50 text-emerald-600',
      valueClass: 'text-emerald-700',
    },
    {
      key: 'appointments',
      label: 'Total Appointments',
      value: String(customerListStats.appointments),
      icon: CalendarDays,
      tone: 'bg-sky-50 text-sky-600',
      valueClass: 'text-sky-700',
    },
    {
      key: 'dues',
      label: 'Outstanding Dues',
      value: formatCurrency(convertFromUSD(customerListStats.outstandingUsd)),
      icon: CircleDollarSign,
      tone: 'bg-amber-50 text-amber-600',
      valueClass: 'text-amber-700',
    },
  ] as const;

  const formatDues = (usd: number) => formatCurrency(convertFromUSD(usd));

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
              Customers
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Manage customer profiles and information
            </p>
          </div>
          {/* Add Customer intentionally omitted */}
        </div>

        {(!loading || customers.length > 0) && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            {kpiCards.map((stat) => {
              const Icon = stat.icon;
              return (
                <Card
                  key={stat.key}
                  className="border-[var(--admin-border)] shadow-sm bg-white overflow-hidden"
                >
                  <CardContent className="p-3 sm:p-3.5 flex items-center gap-3">
                    <div
                      className={`h-9 w-9 sm:h-10 sm:w-10 rounded-full flex items-center justify-center flex-shrink-0 ${stat.tone}`}
                    >
                      <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xl sm:text-2xl font-bold leading-none tabular-nums truncate ${stat.valueClass}`}
                      >
                        {stat.value}
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
                        {stat.label}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <CardHeader className="p-0 space-y-0">
            <div className="flex flex-wrap items-center gap-1 px-2 sm:px-3 pt-2 border-b border-[var(--admin-border)] bg-white">
              {statusTabs.map((tab) => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() =>
                      setStatusFilter(tab.key)
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
                      active
                        ? 'border-[var(--admin-blue)] text-[var(--admin-blue-strong)]'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {tab.label}
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 px-3 py-2.5 bg-white">
              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search name, ID, email or phone"
                  className="h-9 pl-9 border-[var(--admin-border)] bg-[var(--admin-canvas)]/40 focus-visible:ring-[var(--admin-blue)]/30"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={String(itemsPerPage)}
                  onValueChange={(v) => {
                    setItemsPerPage(Number(v));
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="h-9 w-[110px] border-[var(--admin-border)] text-xs">
                    <SelectValue placeholder="Rows" />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 25, 50, 100].map((n) => (
                      <SelectItem key={n} value={String(n)} className="text-xs">
                        Rows: {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!loading && filteredCustomers.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    Showing{' '}
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {startIndex + 1}-{showingEnd}
                    </span>{' '}
                    of{' '}
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {customerTotal || filteredCustomers.length}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading && customers.length === 0 ? (
              <div className="py-16 flex items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--admin-blue)]" />
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="text-center py-12 px-4">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)]">
                  <Users className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-slate-800 mb-1">No customers found</p>
                <p className="text-sm text-slate-500 mb-3">
                  {deferredSearch.trim()
                    ? `No matches for “${deferredSearch.trim()}”.`
                    : statusFilter === 'outstanding'
                      ? 'No customers with outstanding dues.'
                      : 'No customers in this view yet.'}
                </p>
                {(deferredSearch.trim() || statusFilter !== 'all') && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchTerm('');
                      setStatusFilter('all');
                    }}
                    className="border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="block md:hidden space-y-2.5 px-3 pb-3 pt-1">
                  {paginatedCustomers.map((customer, index) => {
                    const actualIndex = startIndex + index;
                    const isInactive = customer.account_status === 'inactive';
                    const dues = outstandingByUser[customer.id]?.outstanding_usd || 0;
                    return (
                      <Card
                        key={customer.id}
                        className="border border-[var(--admin-border)] cursor-pointer hover:border-[var(--admin-blue)]/35 hover:shadow-sm transition-all"
                        onClick={() => setDetailsCustomer(customer)}
                      >
                        <CardContent className="p-3.5">
                          <div className="flex items-start gap-3">
                            <CustomerAvatar
                              src={customer.profile_image_url}
                              alt={`${getDisplayName(customer).first} ${getDisplayName(customer).last}`}
                              className="h-11 w-11"
                              iconClassName="h-5 w-5"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2 mb-1">
                                <div className="min-w-0">
                                  <div className="font-bold text-[15px] text-slate-900 truncate">
                                    {getDisplayName(customer).first}{' '}
                                    {getDisplayName(customer).last}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                                    {customer.reference_id ||
                                      `ID: ${customer.id.slice(0, 8)}…`}
                                  </div>
                                </div>
                                <Badge
                                  variant="secondary"
                                  className={`text-[10px] px-1.5 py-0 h-5 shrink-0 font-semibold ${
                                    isInactive
                                      ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  }`}
                                >
                                  {isInactive ? 'Deactivated' : 'Active'}
                                </Badge>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                                {customer.email && (
                                  <div className="flex items-center gap-1 min-w-0">
                                    <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span className="truncate max-w-[160px]">{customer.email}</span>
                                  </div>
                                )}
                                {formatDisplayPhone(customer.country_code, customer.mobile) && (
                                  <div className="flex items-center gap-1">
                                    <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span>
                                      {formatDisplayPhone(
                                        customer.country_code,
                                        customer.mobile
                                      )}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                                {customer.gender && (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] px-1.5 py-0 h-5 bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-border)]"
                                  >
                                    {customer.gender}
                                  </Badge>
                                )}
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 h-5 border-[var(--admin-border)] text-[var(--admin-blue-strong)]"
                                >
                                  {appointmentCounts[customer.id] || 0} appts
                                </Badge>
                                {dues > 0.009 ? (
                                  <Badge className="text-[10px] px-1.5 py-0 h-5 bg-amber-100 text-amber-900 border border-amber-200 hover:bg-amber-100">
                                    Due {formatDues(dues)}
                                  </Badge>
                                ) : null}
                                <span className="text-[10px] text-slate-400">#{actualIndex + 1}</span>
                              </div>
                              <div className="mt-2.5 flex justify-end gap-1.5">
                                {dues > 0.009 ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2 text-xs gap-1 border-amber-300 text-amber-900 hover:bg-amber-50 rounded-lg"
                                    disabled={collectingUserId === customer.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void collectCustomerOutstanding(customer.id);
                                    }}
                                  >
                                    {collectingUserId === customer.id
                                      ? 'Collecting…'
                                      : 'Collect dues'}
                                  </Button>
                                ) : null}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 px-2 text-xs gap-1 rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDetailsCustomer(customer);
                                  }}
                                >
                                  <PanelRightOpen className="h-4 w-4" />
                                  View
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={`h-8 w-8 p-0 rounded-lg ${
                                    isInactive
                                      ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50'
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleCustomerStatus(
                                      customer.id,
                                      customer.account_status
                                    );
                                  }}
                                  title={
                                    isInactive ? 'Enable Customer' : 'Disable Customer'
                                  }
                                >
                                  {isInactive ? (
                                    <UserCheck className="h-4 w-4" />
                                  ) : (
                                    <Power className="h-4 w-4" />
                                  )}
                                </Button>
                              </div>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <Table className="w-full min-w-[920px]">
                    <TableHeader>
                      <TableRow className="h-11 border-b border-[var(--admin-border)] hover:bg-transparent">
                        <TableHead className="w-12 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                          Sr.
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                          Customer
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 min-w-[180px]">
                          Contact
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[100px]">
                          Gender
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[130px]">
                          Date of Birth
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[100px]">
                          Appointments
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[100px]">
                          Dues
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[100px]">
                          Status
                        </TableHead>
                        <TableHead className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400 w-[150px]">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>

                    <TableBody>
                      {paginatedCustomers.map((customer, index) => {
                        const actualIndex = startIndex + index;
                        const isInactive = customer.account_status === 'inactive';
                        const dues =
                          outstandingByUser[customer.id]?.outstanding_usd || 0;
                        return (
                          <TableRow
                            key={customer.id}
                            className="h-14 cursor-pointer border-b border-slate-100 hover:bg-[var(--admin-blue-soft)]/25 transition-colors"
                            onClick={() => setDetailsCustomer(customer)}
                          >
                            <TableCell className="py-3 text-xs font-medium text-slate-400 tabular-nums">
                              {actualIndex + 1}
                            </TableCell>

                            <TableCell className="py-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <CustomerAvatar
                                  src={customer.profile_image_url}
                                  alt={`${getDisplayName(customer).first} ${getDisplayName(customer).last}`}
                                  className="h-9 w-9 shrink-0"
                                  iconClassName="h-4 w-4"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm text-slate-900 truncate">
                                    {getDisplayName(customer).first}{' '}
                                    {getDisplayName(customer).last}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono truncate">
                                    {customer.reference_id ||
                                      `ID: ${customer.id.slice(0, 8)}…`}
                                  </div>
                                </div>
                              </div>
                            </TableCell>

                            <TableCell className="py-3">
                              <div className="space-y-0.5 min-w-0">
                                {customer.email ? (
                                  <div className="flex items-center text-[11px] text-slate-600 min-w-0">
                                    <Mail className="h-3 w-3 mr-1.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{customer.email}</span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                                {formatDisplayPhone(
                                  customer.country_code,
                                  customer.mobile
                                ) ? (
                                  <div className="flex items-center text-[11px] text-slate-500">
                                    <Phone className="h-3 w-3 mr-1.5 text-slate-400 shrink-0" />
                                    <span>
                                      {formatDisplayPhone(
                                        customer.country_code,
                                        customer.mobile
                                      )}
                                    </span>
                                  </div>
                                ) : null}
                              </div>
                            </TableCell>

                            <TableCell className="py-3">
                              {customer.gender ? (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px] px-1.5 py-0 capitalize bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-border)]"
                                >
                                  {customer.gender}
                                </Badge>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </TableCell>

                            <TableCell className="py-3">
                              {customer.date_of_birth ? (
                                <div className="flex items-center text-[11px] text-slate-600">
                                  <Calendar className="h-3 w-3 mr-1.5 text-slate-400 shrink-0" />
                                  {format(
                                    new Date(customer.date_of_birth),
                                    'MMM d, yyyy'
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </TableCell>

                            <TableCell className="py-3">
                              <Badge
                                variant="outline"
                                className="text-[10px] px-1.5 py-0 border-[var(--admin-border)] text-[var(--admin-blue-strong)] bg-[var(--admin-blue-soft)]/40"
                              >
                                {appointmentCounts[customer.id] || 0} appts
                              </Badge>
                            </TableCell>

                            <TableCell className="py-3">
                              {dues > 0.009 ? (
                                <Badge className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-900 border border-amber-200 hover:bg-amber-100 tabular-nums">
                                  {formatDues(dues)}
                                </Badge>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </TableCell>

                            <TableCell className="py-3">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    isInactive ? 'bg-slate-400' : 'bg-emerald-500'
                                  }`}
                                />
                                <span
                                  className={
                                    isInactive ? 'text-slate-500' : 'text-emerald-700'
                                  }
                                >
                                  {isInactive ? 'Deactivated' : 'Active'}
                                </span>
                              </span>
                            </TableCell>

                            <TableCell
                              className="py-3"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center gap-1">
                                {dues > 0.009 ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-2 text-[10px] rounded-lg border-amber-300 text-amber-900 hover:bg-amber-50"
                                    disabled={collectingUserId === customer.id}
                                    onClick={() =>
                                      void collectCustomerOutstanding(customer.id)
                                    }
                                  >
                                    {collectingUserId === customer.id ? '…' : 'Collect'}
                                  </Button>
                                ) : null}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 px-2 text-xs gap-1 rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                                  onClick={() => setDetailsCustomer(customer)}
                                  title="View customer details"
                                >
                                  <PanelRightOpen className="h-3.5 w-3.5" />
                                  View
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={`h-8 w-8 p-0 rounded-lg ${
                                    isInactive
                                      ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50'
                                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                                  }`}
                                  onClick={() =>
                                    toggleCustomerStatus(
                                      customer.id,
                                      customer.account_status
                                    )
                                  }
                                  title={
                                    isInactive
                                      ? 'Enable Customer'
                                      : 'Disable Customer'
                                  }
                                >
                                  {isInactive ? (
                                    <UserCheck className="h-4 w-4" />
                                  ) : (
                                    <Power className="h-4 w-4" />
                                  )}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
          {!loading && filteredCustomers.length > 0 && totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-t border-[var(--admin-border)] bg-[var(--admin-canvas)]/40">
              <p className="text-xs text-slate-500">
                Page{' '}
                <span className="font-semibold text-slate-700 tabular-nums">
                  {currentPage}
                </span>{' '}
                of{' '}
                <span className="font-semibold text-slate-700 tabular-nums">
                  {totalPages}
                </span>
              </p>
              <div className="inline-flex gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 text-xs rounded-lg border-[var(--admin-border)]"
                >
                  Prev
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-3 text-xs rounded-lg border-[var(--admin-border)]"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* ── Simple Confirm Dialog (activate / deactivate with no appointments) ── */}
      <AlertDialog
        open={!!confirmTarget}
        onOpenChange={(v) => { if (!v) setConfirmTarget(null); }}
      >
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">
              {confirmTarget?.action === 'activate' ? 'Activate Customer?' : 'Deactivate Customer?'}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-slate-600">
              {confirmTarget?.action === 'activate' ? (
                <>
                  Are you sure you want to <span className="font-medium text-green-700">activate</span>{' '}
                  <span className="font-medium text-slate-800">{confirmTarget.name}</span>?
                  Their account will be restored and they will be able to make bookings again.
                </>
              ) : (
                <>
                  Are you sure you want to <span className="font-medium text-orange-700">deactivate</span>{' '}
                  <span className="font-medium text-slate-800">{confirmTarget?.name}</span>?
                  The customer has no upcoming appointments. Their account will be deactivated.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-8 px-4 text-xs">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={`h-8 px-4 text-xs ${
                confirmTarget?.action === 'activate'
                  ? 'bg-green-600 hover:bg-green-700'
                  : 'bg-orange-600 hover:bg-orange-700'
              }`}
              onClick={() => {
                if (confirmTarget) {
                  applyStatusChange(confirmTarget.id, confirmTarget.action);
                  setConfirmTarget(null);
                }
              }}
            >
              {confirmTarget?.action === 'activate' ? 'Yes, Activate' : 'Yes, Deactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Customer Deactivation Dialog (with active appointments) ── */}
      {deactivationTarget && (
        <CustomerDeactivationDialog
          open={deactivationDialogOpen}
          onOpenChange={(v) => {
            setDeactivationDialogOpen(v);
            if (!v) setDeactivationTarget(null);
          }}
          customerId={deactivationTarget.id}
          customerName={deactivationTarget.name}
          onDeactivated={async () => {
            toast({
              title: 'Customer deactivated',
              description: `${deactivationTarget.name}'s appointments have been cancelled and the account deactivated.`,
            });
            setDeactivationTarget(null);
            await fetchCustomers();
          }}
        />
      )}

      <CustomerDetailsDialog
        open={!!detailsCustomer}
        onOpenChange={(open) => {
          if (!open) setDetailsCustomer(null);
        }}
        customer={detailsCustomer}
        salonId={scopedSalonId}
        onOutstandingChanged={() => {
          void fetchCustomers({ silent: true });
        }}
      />
    </DashboardLayout>
  );
}