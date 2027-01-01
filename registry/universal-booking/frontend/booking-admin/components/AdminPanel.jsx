'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  BedDouble,
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  CalendarDays,
  Car,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  DoorOpen,
  Dumbbell,
  Eye,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Layers,
  Layers3,
  LayoutDashboard,
  ListOrdered,
  MapPin,
  Package,
  Paintbrush,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Scissors,
  Settings,
  Star,
  Stethoscope,
  Tag,
  Ticket,
  TrendingUp,
  Trophy,
  Truck,
  UserCog,
  Users,
  UtensilsCrossed,
  Warehouse,
  Wrench,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { useBookingContext } from '../../booking/context/BookingProvider.jsx';
import { createAdminApiClient } from '../services/adminApiClient.js';
import { formatMoney, humanizeToken, paymentStatusDisplay, statusDisplay } from '../../booking/utils/formatters.js';
import { AdminDashboard } from './AdminDashboard.jsx';
import { AdminCalendar } from './AdminCalendar.jsx';
import { AdminBookings } from './AdminBookings.jsx';
import { AdminCatalogManager } from './AdminCatalogManager.jsx';
import { AdminCustomers } from './AdminCustomers.jsx';
import { AdminTaxFeeSettings } from './AdminTaxFeeSettings.jsx';
import { AdminPoliciesManager } from './AdminPoliciesManager.jsx';
import { AdminRbacManager } from './AdminRbacManager.jsx';
import { AdminDuesManager } from './AdminDuesManager.jsx';
import { AdminPosWorkspace } from './AdminPosWorkspace.jsx';
import { AdminLedgerView, AdminMembershipsView } from './AdminLedgerAndMemberships.jsx';
import {
  AdminIntegrationEventsSection,
  AdminPricingRulesSection,
  AdminReviewsModeration,
} from './AdminPricingAndReviews.jsx';
import { AdminReadinessPanel } from './AdminReadinessPanel.jsx';
import { AdminStaffManager } from './AdminStaffManager.jsx';
import { AdminPresetBuilder } from './AdminPresetBuilder.jsx';
import { AdminThemeCustomizer } from './AdminThemeCustomizer.jsx';
import { AdminPackagesManager } from './AdminPackagesManager.jsx';
import { EmptyState } from '../../booking/components/ui/MediaFrame.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';

const NAV_ICON_MAP = {
  AlertCircle,
  Award,
  BarChart3,
  BedDouble,
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  CalendarDays,
  Car,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  DoorOpen,
  Dumbbell,
  GraduationCap,
  KeyRound,
  Layers,
  Layers3,
  LayoutDashboard,
  ListOrdered,
  MapPin,
  Package,
  Paintbrush,
  Palette,
  Scissors,
  Settings,
  Star,
  Stethoscope,
  Tag,
  Ticket,
  TrendingUp,
  Trophy,
  Truck,
  UserCog,
  Users,
  UtensilsCrossed,
  Warehouse,
  Wrench,
};

const FALLBACK_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'LayoutDashboard' },
      { id: 'calendar', label: 'Calendar', icon: 'CalendarDays' },
      { id: 'bookings', label: 'Bookings', icon: 'ClipboardList' },
      { id: 'catalog', label: 'Catalog', icon: 'Layers' },
      { id: 'presets', label: 'Presets & Branding', icon: 'Palette' },
      { id: 'settings', label: 'Policies & Settings', icon: 'Settings' },
    ],
  },
];

export function AdminPanel() {
  const { api, config, notify, refreshConfig, loadingConfig, configError, configErrorStatus } = useBookingContext();
  const adminApi = React.useMemo(() => createAdminApiClient(api), [api]);

  const [tab, setTab] = useState('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  React.useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem('ub_admin_sidebar_collapsed') === '1');
    } catch {
      // ignore storage restrictions
    }
  }, []);
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('ub_admin_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };
  const [maintenanceTarget, setMaintenanceTarget] = useState(null);
  const [maintenanceForm, setMaintenanceForm] = useState({ startAt: '', endAt: '', reason: 'Scheduled Maintenance' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [errorStatus, setErrorStatus] = useState(null);

  const [reports, setReports] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatus, setBookingStatus] = useState('');
  const [bookingSource, setBookingSource] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('');
  const [customers, setCustomers] = useState([]);
  const [settingsSubTab, setSettingsSubTab] = useState('general');
  const [catalog, setCatalog] = useState({ categories: [], services: [] });
  const [branchesData, setBranchesData] = useState({ branches: [], holidays: [] });
  const [staff, setStaff] = useState([]);
  const [resourcesData, setResourcesData] = useState({ resources: [], blocks: [] });
  const [packages, setPackages] = useState([]);
  const [groupSessions, setGroupSessions] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [settingsData, setSettingsData] = useState(null);
  const [calendarStatus, setCalendarStatus] = useState(null);
  const [presets, setPresets] = useState([]);
  const [paymentsData, setPaymentsData] = useState({ payments: [], refunds: [] });
  const [activeBranchId, setActiveBranchId] = useState(''); // '' = All Locations (HQ)
  const [duesData, setDuesData] = useState({ items: [], totalDueMinor: 0, count: 0 });
  const [waivers, setWaivers] = useState([]);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [memberships, setMemberships] = useState([]);
  const [customerMemberships, setCustomerMemberships] = useState([]);
  const [rbacMatrix, setRbacMatrix] = useState({});
  const [accessUsers, setAccessUsers] = useState([]);
  const [pricingRules, setPricingRules] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [integrationEvents, setIntegrationEvents] = useState([]);
  const loadSeqRef = React.useRef(0);
  const dashboardSeqRef = React.useRef(0);
  const [reportFilters, setReportFilters] = useState({ fromDate: '', toDate: '', serviceId: '', staffId: '', bookingSource: '' });
  const [dashboardFilters, setDashboardFilters] = useState({
    datePreset: 'all',
    fromDate: '',
    toDate: '',
    categoryId: '',
    serviceId: '',
    staffId: '',
    resourceId: '',
  });
  const [dashboardOverview, setDashboardOverview] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState(null);
  const [drilldownOpen, setDrilldownOpen] = useState(false);
  const [drilldownQuery, setDrilldownQuery] = useState(null);
  const [drilldownData, setDrilldownData] = useState(null);
  const [drilldownLoading, setDrilldownLoading] = useState(false);
  const [drilldownError, setDrilldownError] = useState(null);
  const [activeDrilldownKey, setActiveDrilldownKey] = useState(null);
  const [quickPayTarget, setQuickPayTarget] = useState(null);
  const [quickPayForm, setQuickPayForm] = useState({ amountMajor: '', method: 'card', note: '' });
  const [duesPolicyForm, setDuesPolicyForm] = useState({ restrictEnabled: false, maxUnpaidBookings: '', maxUnpaidMinor: '', requireReasonForWaiver: true });
  const [businessProfileForm, setBusinessProfileForm] = useState({
    businessName: '',
    logoUrl: '',
    email: '',
    phone: '',
    address: '',
    about: '',
    footerText: '',
    website: '',
    instagram: '',
    socialLinks: [],
    termsUrl: '',
    privacyUrl: '',
    amenities: '',
    policySummary: '',
  });

  // Forms
  const [newBranch, setNewBranch] = useState({
    name: '',
    code: '',
    timezone: '',
    currency: '',
  });
  const [newHoliday, setNewHoliday] = useState({ branch_id: '', holiday_date: '', name: '' });
  const [newResource, setNewResource] = useState({ name: '', code: '', category: 'room', sharing_mode: 'exclusive', capacity: 1, branch_id: '' });
  const [newSession, setNewSession] = useState({ branch_id: '', service_id: '', staff_id: '', title: '', start_at: '', end_at: '', max_capacity: 10, price_minor: 0 });
  const [newCoupon, setNewCoupon] = useState({ code: '', discount_type: 'percentage', discount_value: 10 });
  const [confirmAction, setConfirmAction] = useState(null);
  const [detailEntity, setDetailEntity] = useState(null); // { type, record }
  const [editBranch, setEditBranch] = useState(null);
  const [editHoliday, setEditHoliday] = useState(null);
  const [editResource, setEditResource] = useState(null);
  const [editSession, setEditSession] = useState(null);
  const [editCoupon, setEditCoupon] = useState(null);

  const userAccess = config?.userAccess || null;
  const isSuperAdmin = Boolean(userAccess?.isSuperAdmin);
  const assignedBranchIds = React.useMemo(
    () =>
      Array.isArray(userAccess?.allowedBranchIds)
        ? userAccess.allowedBranchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [],
    [userAccess?.allowedBranchIds]
  );
  const isSingleBranchAdmin = !isSuperAdmin && Boolean(userAccess?.isBranchRestricted) && assignedBranchIds.length === 1;
  const effectiveBranchId = activeBranchId
    ? Number(activeBranchId)
    : isSingleBranchAdmin
    ? assignedBranchIds[0]
    : undefined;
  const singleLocationMode = Boolean(
    config?.singleLocationMode ||
      (config?.features && config.features['multi-branch'] === false)
  );
  const userPermissions = Array.isArray(userAccess?.permissions) ? userAccess.permissions : [];
  const canAccessAdmin = Boolean(
    userAccess &&
      (userAccess.isSuperAdmin ||
        userPermissions.includes('*') ||
        userPermissions.includes('booking:admin') ||
        userPermissions.includes('booking:front_desk'))
  );
  const adminScopeReady = Boolean(config) && !loadingConfig;

  const loadAll = React.useCallback(async () => {
    if (!adminScopeReady || !canAccessAdmin) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    try {
      const bIdParam = effectiveBranchId;
      const [rep, bk, cust, cat, br, st, rs, pkgs, gs, wl, cp, stg, cal, prs, pay, duesRes, wvRes, ledRes, memRes, cmRes, rbacRes, accessRes, prRes, revRes, evRes] = await Promise.all([
        adminApi.getReports({
          branchId: bIdParam,
          fromDate: reportFilters.fromDate || undefined,
          toDate: reportFilters.toDate || undefined,
          serviceId: reportFilters.serviceId || undefined,
          staffId: reportFilters.staffId || undefined,
          bookingSource: reportFilters.bookingSource || undefined,
        }).catch(() => null),
        adminApi.listBookings({
          branchId: bIdParam,
          search: bookingSearch,
          status: bookingStatus,
          bookingSource: bookingSource || undefined,
          paymentStatus: paymentStatusFilter || undefined,
          limit: 100,
        }),
        adminApi.listCustomers({ branchId: bIdParam }).catch(() => ({ items: [] })),
        adminApi.getCatalog(),
        adminApi.getBranches(),
        adminApi.getStaff({ branchId: bIdParam }),
        adminApi.getResources({ branchId: bIdParam }),
        adminApi.listPackages({ includeArchived: true, branchId: bIdParam }).catch(() => []),
        api.listGroupSessions().catch(() => []),
        adminApi.listWaitlist({ branchId: bIdParam }).catch(() => []),
        adminApi.listCoupons().catch(() => []),
        adminApi.getSettings(),
        adminApi.getCalendarStatus().catch(() => null),
        isSuperAdmin ? adminApi.listPresets().catch(() => []) : Promise.resolve([]),
        adminApi.listPayments({ branchId: bIdParam }).catch(() => ({ payments: [], refunds: [] })),
        adminApi.listDues({ branchId: bIdParam }).catch(() => ({ items: [], totalDueMinor: 0, count: 0 })),
        adminApi.listWaivers({ branchId: bIdParam }).catch(() => []),
        adminApi.listLedger({ branchId: bIdParam }).catch(() => []),
        adminApi.listMemberships().catch(() => []),
        adminApi.listCustomerMemberships().catch(() => []),
        isSuperAdmin ? adminApi.getRolePermissions().catch(() => ({})) : Promise.resolve({}),
        isSuperAdmin && adminApi.listAccessUsers ? adminApi.listAccessUsers().catch(() => []) : Promise.resolve([]),
        adminApi.listPricingRules ? adminApi.listPricingRules({ branchId: bIdParam }).catch(() => []) : Promise.resolve([]),
        adminApi.listReviews ? adminApi.listReviews({ branchId: bIdParam }).catch(() => []) : Promise.resolve([]),
        isSuperAdmin && adminApi.listIntegrationEvents ? adminApi.listIntegrationEvents({ limit: 40 }).catch(() => []) : Promise.resolve([]),
      ]);
      if (seq !== loadSeqRef.current) return;
      setReports(rep);
      setBookings(bk?.items || []);
      setCustomers(cust?.items || (Array.isArray(cust) ? cust : []));
      setCatalog(cat || { categories: [], services: [] });
      setBranchesData(br || { branches: [], holidays: [] });
      setStaff(st || []);
      setResourcesData(rs || { resources: [], blocks: [] });
      setPackages(pkgs || []);
      setGroupSessions(gs || []);
      setWaitlist(wl || []);
      setCoupons(cp || []);
      setSettingsData(stg);
      const scopeBranchId = effectiveBranchId ? Number(effectiveBranchId) : null;
      const branchOverride = scopeBranchId ? stg?.branchSettings?.[String(scopeBranchId)] || {} : {};
      const unwrap = (entry) => (entry && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'value') ? entry.value : entry);
      const dp = unwrap(branchOverride.duesPolicy) || unwrap(stg?.settings?.duesPolicy) || {};
      setDuesPolicyForm({
        restrictEnabled: Boolean(dp.restrictEnabled),
        maxUnpaidBookings: dp.maxUnpaidBookings ?? '',
        maxUnpaidMinor: dp.maxUnpaidMinor ?? '',
        requireReasonForWaiver: dp.requireReasonForWaiver !== false,
      });
      const bp = unwrap(branchOverride.businessProfile) || unwrap(stg?.settings?.businessProfile) || {};
      setBusinessProfileForm({
        businessName: bp.businessName || '',
        logoUrl: bp.logoUrl || '',
        email: bp.email || '',
        phone: bp.phone || '',
        address: bp.address || '',
        about: bp.about || '',
        footerText: bp.footerText || '',
        website: bp.website || '',
        instagram: bp.instagram || '',
        socialLinks: Array.isArray(bp.socialLinks) ? bp.socialLinks : [],
        termsUrl: bp.termsUrl || '',
        privacyUrl: bp.privacyUrl || '',
        amenities: Array.isArray(bp.amenities) ? bp.amenities.join(', ') : (bp.amenities || ''),
        policySummary: bp.policySummary || '',
      });
      setCalendarStatus(cal);
      setPresets(Array.isArray(prs) ? prs : prs?.presets || []);
      setPaymentsData(pay || { payments: [], refunds: [] });
      setDuesData(duesRes || { items: [], totalDueMinor: 0, count: 0 });
      setWaivers(wvRes || []);
      setLedgerEntries(ledRes || []);
      setMemberships(memRes || []);
      setCustomerMemberships(cmRes || []);
      setRbacMatrix(rbacRes || {});
      setAccessUsers(Array.isArray(accessRes) ? accessRes : []);
      setPricingRules(Array.isArray(prRes) ? prRes : []);
      setReviews(Array.isArray(revRes) ? revRes : []);
      setIntegrationEvents(Array.isArray(evRes) ? evRes : []);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.message);
      setErrorStatus(err.status || null);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [adminApi, api, effectiveBranchId, isSuperAdmin, bookingSearch, bookingStatus, bookingSource, paymentStatusFilter, reportFilters, adminScopeReady, canAccessAdmin]);

  const loadDashboardOverview = React.useCallback(async () => {
    if (!adminScopeReady || !canAccessAdmin) return;
    const seq = ++dashboardSeqRef.current;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const bIdParam = effectiveBranchId;
      const ov = await adminApi.getDashboardOverview({
        branchId: bIdParam,
        datePreset: dashboardFilters.datePreset || 'all',
        fromDate: dashboardFilters.fromDate || undefined,
        toDate: dashboardFilters.toDate || undefined,
        categoryId: dashboardFilters.categoryId || undefined,
        serviceId: dashboardFilters.serviceId || undefined,
        staffId: dashboardFilters.staffId || undefined,
        resourceId: dashboardFilters.resourceId || undefined,
      });
      if (seq !== dashboardSeqRef.current) return;
      setDashboardOverview(ov);
    } catch (err) {
      if (seq !== dashboardSeqRef.current) return;
      setDashboardError(err.message || 'Failed to load dashboard overview');
    } finally {
      if (seq === dashboardSeqRef.current) {
        setDashboardLoading(false);
      }
    }
  }, [adminApi, effectiveBranchId, dashboardFilters, adminScopeReady, canAccessAdmin]);

  const fetchDrilldown = React.useCallback(async (querySpec, append = false) => {
    if (!querySpec) return;
    setDrilldownLoading(true);
    setDrilldownError(null);
    try {
      const bIdParam = querySpec.branchId ?? effectiveBranchId;
      const res = await adminApi.getDashboardDrilldown({
        type: querySpec.type,
        page: querySpec.page || 1,
        limit: querySpec.limit || 15,
        branchId: bIdParam || undefined,
        status: querySpec.status || undefined,
        date: querySpec.date || undefined,
        datePreset: dashboardFilters.datePreset || 'all',
        fromDate: dashboardFilters.fromDate || undefined,
        toDate: dashboardFilters.toDate || undefined,
        categoryId: dashboardFilters.categoryId || undefined,
        serviceId: querySpec.serviceId ?? (dashboardFilters.serviceId || undefined),
        staffId: querySpec.staffId ?? (dashboardFilters.staffId || undefined),
        resourceId: querySpec.resourceId ?? (dashboardFilters.resourceId || undefined),
      });
      setDrilldownData((prev) => (append && prev ? { ...res, items: [...(prev.items || []), ...(res.items || [])] } : res));
    } catch (err) {
      setDrilldownError(err.message || 'Unable to load records');
    } finally {
      setDrilldownLoading(false);
    }
  }, [adminApi, effectiveBranchId, dashboardFilters]);

  const handleOpenDrilldown = React.useCallback((type, opts = {}) => {
    const spec = { type, page: 1, limit: 15, ...opts };
    setActiveDrilldownKey(opts.key || type);
    setDrilldownQuery(spec);
    setDrilldownOpen(true);
    fetchDrilldown(spec, false);
  }, [fetchDrilldown]);

  const handleLoadMoreDrilldown = React.useCallback(() => {
    if (!drilldownQuery || !drilldownData?.hasMore) return;
    const nextSpec = { ...drilldownQuery, page: (drilldownData.page || 1) + 1 };
    setDrilldownQuery(nextSpec);
    fetchDrilldown(nextSpec, true);
  }, [drilldownQuery, drilldownData, fetchDrilldown]);

  const handleCloseDrilldown = React.useCallback(() => {
    setDrilldownOpen(false);
    setActiveDrilldownKey(null);
  }, []);

  const refreshDashboardAndDrawer = React.useCallback(async () => {
    await Promise.all([loadAll(), loadDashboardOverview()]);
    if (drilldownOpen && drilldownQuery) {
      await fetchDrilldown({ ...drilldownQuery, page: 1 }, false);
    }
  }, [loadAll, loadDashboardOverview, drilldownOpen, drilldownQuery, fetchDrilldown]);

  const handleViewAll = React.useCallback((target) => {
    if (!target?.tab) return;
    const f = target.filters || {};
    if (target.tab === 'bookings') {
      setBookingStatus(f.status || '');
      setBookingSource(f.bookingSource || '');
      setPaymentStatusFilter(f.paymentStatus || '');
      setBookingSearch(f.search || '');
    }
    setDrilldownOpen(false);
    setActiveDrilldownKey(null);
    setTab(target.tab);
  }, []);

  const handleQuickApprove = React.useCallback((booking) => {
    setConfirmAction({
      title: 'Approve Booking',
      message: `Approve booking ${booking.reference_code} for ${booking.customer_first_name || 'customer'}?`,
      confirmLabel: 'Approve',
      destructive: false,
      onConfirm: async () => {
        await adminApi.approveBooking(booking.id, 'Approved from dashboard');
        notify(`Booking ${booking.reference_code} approved.`, 'success');
        await refreshDashboardAndDrawer();
      },
    });
  }, [adminApi, notify, refreshDashboardAndDrawer]);

  const handleQuickReject = React.useCallback((booking) => {
    setConfirmAction({
      title: 'Reject Booking',
      message: `Reject booking ${booking.reference_code}? This will notify the customer and release reserved capacity.`,
      confirmLabel: 'Reject',
      destructive: true,
      onConfirm: async () => {
        await adminApi.rejectBooking(booking.id, 'Rejected from dashboard');
        notify(`Booking ${booking.reference_code} rejected.`, 'success');
        await refreshDashboardAndDrawer();
      },
    });
  }, [adminApi, notify, refreshDashboardAndDrawer]);

  const handleQuickNotifyWaitlist = React.useCallback((entry) => {
    setConfirmAction({
      title: 'Notify Waitlist Guest',
      message: `Send an availability notification to ${entry.customer_name || entry.customer_email || 'this guest'}?`,
      confirmLabel: 'Send Notification',
      destructive: false,
      onConfirm: async () => {
        await adminApi.notifyWaitlist({
          entryId: entry.id,
          branchId: entry.branch_id,
          serviceId: entry.service_id,
          desiredDate: entry.desired_date,
        });
        notify('Waitlist guest notified.', 'success');
        await refreshDashboardAndDrawer();
      },
    });
  }, [adminApi, notify, refreshDashboardAndDrawer]);

  const handleQuickCollectPayment = React.useCallback((booking) => {
    const due = Number(booking.due_minor ?? Math.max(0, Number(booking.total_minor || 0) - Number(booking.paid_minor || 0) - Number(booking.waived_fee_minor || 0)));
    setQuickPayTarget({ ...booking, due_minor: due });
    setQuickPayForm({
      amountMajor: (due / 100).toFixed(2),
      method: 'card',
      note: 'Collected from dashboard',
    });
  }, []);

  React.useEffect(() => {
    if (loadingConfig) {
      setLoading(true);
      return;
    }
    if (configError) {
      setLoading(false);
      setError(configError);
      setErrorStatus(configErrorStatus);
      return;
    }
    if (!canAccessAdmin) {
      setLoading(false);
      setError(
        userAccess
          ? 'Missing required permission: booking:front_desk'
          : 'Authentication required.'
      );
      setErrorStatus(userAccess ? 403 : 401);
      return;
    }
    loadAll();
  }, [loadAll, loadingConfig, configError, configErrorStatus, canAccessAdmin, userAccess]);

  React.useEffect(() => {
    if (!adminScopeReady || !canAccessAdmin) return;
    loadDashboardOverview();
  }, [loadDashboardOverview, adminScopeReady, canAccessAdmin]);

  // Auto-select the single authorized location and reset open drawers on branch/role change
  React.useEffect(() => {
    const available = branchesData.branches || [];
    if (isSingleBranchAdmin) {
      const onlyId = String(assignedBranchIds[0]);
      if (activeBranchId !== onlyId) {
        setActiveBranchId(onlyId);
      }
      return;
    }
    if (available.length === 0) return;
    if (singleLocationMode || (!isSuperAdmin && available.length === 1)) {
      const onlyId = String(available[0].id);
      if (activeBranchId !== onlyId) {
        setActiveBranchId(onlyId);
      }
      return;
    }
    if (activeBranchId && !available.some((b) => String(b.id) === String(activeBranchId))) {
      setActiveBranchId(isSuperAdmin ? '' : String(available[0].id));
    }
  }, [branchesData.branches, singleLocationMode, isSuperAdmin, isSingleBranchAdmin, assignedBranchIds, activeBranchId]);

  const handleBranchSwitch = React.useCallback((nextId) => {
    setActiveBranchId(nextId);
    setDetailEntity(null);
    setDrilldownOpen(false);
    setActiveDrilldownKey(null);
    setDrilldownData(null);
  }, []);

  const adminExperience = config?.adminExperience || null;
  const terminology = config?.settings?.terminology || {};
  const screenHints = adminExperience?.screenHints || {};
  const navGroups = React.useMemo(() => {
    if (Array.isArray(adminExperience?.groups) && adminExperience.groups.length > 0) {
      return adminExperience.groups;
    }
    if (!adminScopeReady || !canAccessAdmin) return [];
    return FALLBACK_GROUPS;
  }, [adminExperience, adminScopeReady, canAccessAdmin]);
  const allowedTabIds = React.useMemo(() => {
    if (Array.isArray(adminExperience?.allowedTabIds) && adminExperience.allowedTabIds.length > 0) {
      return adminExperience.allowedTabIds;
    }
    return navGroups.flatMap((g) => g.items.map((it) => it.id));
  }, [adminExperience, navGroups]);

  React.useEffect(() => {
    if (allowedTabIds.length > 0 && !allowedTabIds.includes(tab)) {
      setTab(allowedTabIds[0] || 'dashboard');
    }
  }, [allowedTabIds, tab]);

  React.useEffect(() => {
    const timezone = config?.settings?.timezone || '';
    const currency = config?.settings?.currency || '';
    if (!timezone && !currency) return;
    setNewBranch((prev) => ({
      ...prev,
      timezone: prev.timezone || timezone,
      currency: prev.currency || currency,
    }));
  }, [config?.settings?.timezone, config?.settings?.currency]);

  React.useEffect(() => {
    if (!isSuperAdmin && ['rbac', 'branch_permissions'].includes(settingsSubTab)) {
      setSettingsSubTab('general');
    }
  }, [isSuperAdmin, settingsSubTab]);

  const resourceTypeOptions = React.useMemo(() => {
    const rt = config?.settings?.resourceTypes;
    if (Array.isArray(rt) && rt.length > 0) {
      return rt.map((t) => (typeof t === 'string' ? { value: t, label: humanizeToken(t) } : { value: t.key || t.value || t.name, label: t.label || humanizeToken(t.key || t.name) }));
    }
    return [
      { value: 'room', label: 'Room' },
      { value: 'suite', label: 'Suite' },
      { value: 'bay', label: 'Service Bay' },
      { value: 'chair', label: 'Station / Chair' },
      { value: 'vehicle', label: 'Vehicle' },
      { value: 'equipment', label: 'Equipment' },
      { value: 'court', label: 'Court / Lane' },
      { value: 'table', label: 'Table' },
    ];
  }, [config?.settings?.resourceTypes]);

  const currentTabLabel = React.useMemo(() => {
    for (const group of navGroups) {
      const match = (group.items || []).find((item) => item.id === tab);
      if (match) return match.label;
    }
    return 'Overview';
  }, [navGroups, tab]);
  const handleExportDashboardCsv = React.useCallback(async () => {
    try {
      const bIdParam = effectiveBranchId;
      const csv = await adminApi.exportReportsCsv({
        branchId: bIdParam,
        fromDate: reportFilters.fromDate || undefined,
        toDate: reportFilters.toDate || undefined,
        serviceId: reportFilters.serviceId || undefined,
        staffId: reportFilters.staffId || undefined,
        bookingSource: reportFilters.bookingSource || undefined,
      });
      const blob = new Blob([typeof csv === 'string' ? csv : ''], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `booking-report-${effectiveBranchId || 'hq'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Report CSV exported.', 'success');
    } catch (err) {
      notify(err.message || 'Could not export CSV report.', 'error');
    }
  }, [adminApi, effectiveBranchId, reportFilters, notify]);

  const branchSingular = terminology.branchSingular || 'Location';
  const branchPlural = terminology.branchPlural || 'Locations';

  const isHqView = isSuperAdmin && !activeBranchId;
  const settingsScopeBranchId = isSuperAdmin ? (activeBranchId ? Number(activeBranchId) : null) : (effectiveBranchId ? Number(effectiveBranchId) : null);
  const branchConfigPolicy = settingsData?.branchConfigPolicy || {};
  const isSettingLocked = (key) => {
    if (isSuperAdmin && !settingsScopeBranchId) return false;
    if (!settingsScopeBranchId) return true;
    if ((branchConfigPolicy.lockedKeys || []).includes(key)) return true;
    const flag = {
      businessProfile: 'allowBranchProfileOverrides',
      taxRules: 'allowBranchTaxOverrides',
      feeRules: 'allowBranchFeeOverrides',
      paymentPolicy: 'allowBranchPaymentOverrides',
      duesPolicy: 'allowBranchDuesOverrides',
      savedThemeDesigns: 'allowBranchThemeOverrides',
    }[key];
    return flag ? branchConfigPolicy[flag] === false : false;
  };
  const hasBranchOverride = (key) => Boolean(settingsScopeBranchId && settingsData?.branchSettings?.[String(settingsScopeBranchId)]?.[key]);
  const presetDisplayLabel = adminExperience?.presetLabel || 'Admin Console';
  const adminRoleLabel = adminExperience?.roleLabel || userAccess?.roleLabel || (isSuperAdmin ? 'Super Admin · HQ' : `${branchSingular} Admin`);
  const brandInitial = String(presetDisplayLabel).trim().charAt(0).toUpperCase() || 'B';

  return (
    <div className={`${adminStyles.adminLayout}${sidebarCollapsed ? ` ${adminStyles.adminLayoutCollapsed}` : ''}`}>
      <aside
        className={`${adminStyles.sidebar}${sidebarCollapsed ? ` ${adminStyles.sidebarCollapsed}` : ''}`}
        aria-label="Admin sections"
      >
        <div className={adminStyles.sidebarHeader}>
          {!sidebarCollapsed && (
            <div className={adminStyles.sidebarBrand}>
              <span className={adminStyles.sidebarBrandMark} aria-hidden="true">
                {brandInitial}
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span className={adminStyles.sidebarHeaderTitle}>{presetDisplayLabel}</span>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--ub-text-subtle)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {adminRoleLabel}
                </span>
              </div>
            </div>
          )}
          <button
            type="button"
            className={adminStyles.collapseBtn}
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        {navGroups.map((group) => (
          <div key={group.id} className={adminStyles.navGroup}>
            {!sidebarCollapsed && group.label && <div className={adminStyles.navGroupLabel}>{group.label}</div>}
            {group.items.map((t) => {
              const IconComp = NAV_ICON_MAP[t.icon] || LayoutDashboard;
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={sidebarCollapsed ? t.label : undefined}
                  aria-label={t.label}
                  className={`${adminStyles.navBtn} ${sidebarCollapsed ? adminStyles.navBtnCollapsed : ''} ${isActive ? adminStyles.navBtnActive : ''}`}
                  onClick={() => setTab(t.id)}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className={adminStyles.navBtnInner}>
                    <IconComp size={16} className={adminStyles.navIcon} aria-hidden="true" />
                    {!sidebarCollapsed && <span className={adminStyles.navBtnLabel}>{t.label}</span>}
                  </span>
                  {!sidebarCollapsed && isActive && <span className={adminStyles.navActiveDot} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        ))}

        {!sidebarCollapsed && allowedTabIds.includes('readiness') && (
          <div className={adminStyles.sidebarHelpCard}>
            <div className={adminStyles.sidebarHelpIcon} aria-hidden="true">
              <HelpCircle size={15} />
            </div>
            <p className={adminStyles.sidebarHelpTitle}>Need a hand?</p>
            <p className={adminStyles.sidebarHelpText}>
              Review your setup checklist and launch readiness steps.
            </p>
            <button
              type="button"
              className={adminStyles.sidebarHelpLink}
              onClick={() => setTab('readiness')}
            >
              Open setup checklist
            </button>
          </div>
        )}
      </aside>

      <div className={adminStyles.mainColumn}>
        <div className={adminStyles.topBar}>
          <div className={adminStyles.breadcrumb} aria-label="Breadcrumb">
            <span>{presetDisplayLabel}</span>
            <ChevronRight size={14} aria-hidden="true" />
            <span className={adminStyles.breadcrumbCurrent}>{currentTabLabel}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                padding: '3px 9px',
                borderRadius: '999px',
                border: '1px solid var(--ub-border)',
                background: isSuperAdmin ? 'rgba(13, 148, 136, 0.1)' : 'var(--ub-surface-subtle)',
                color: isSuperAdmin ? 'var(--ub-accent-strong, #0f766e)' : 'var(--ub-text)',
                whiteSpace: 'nowrap',
              }}
            >
              {adminRoleLabel}
            </span>
            {!singleLocationMode && !isSingleBranchAdmin && (isSuperAdmin || branchesData.branches.length > 1) && (
              <div className={adminStyles.scopePill}>
                <CalendarDays size={14} style={{ color: 'var(--ub-text-subtle)', flexShrink: 0 }} aria-hidden="true" />
                <label htmlFor="hq-branch-switcher" className={adminStyles.scopePillLabel}>
                  {branchSingular} View
                </label>
                <select
                  id="hq-branch-switcher"
                  className={adminStyles.scopePillSelect}
                  value={activeBranchId}
                  onChange={(e) => handleBranchSwitch(e.target.value)}
                >
                  <option value="">
                    {isSuperAdmin ? `All ${branchPlural} (HQ)` : `All Assigned ${branchPlural}`}
                  </option>
                  {branchesData.branches.map((br) => (
                    <option key={br.id} value={String(br.id)}>
                      {br.name} {br.is_active === 0 ? '(Archived)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!singleLocationMode && (
              <BranchBadge
                branchId={effectiveBranchId || null}
                branches={branchesData.branches}
                globalLabel={isSuperAdmin ? 'HQ Overview' : 'Assigned Location'}
              />
            )}
            <button
              type="button"
              className={adminStyles.collapseBtn}
              onClick={loadAll}
              title="Refresh data"
              aria-label="Refresh admin data"
              disabled={loading}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <main className={adminStyles.main}>
        {error ? (
          <EmptyState
            title={
              errorStatus === 429
                ? 'Too many requests'
                : errorStatus === 401
                ? 'Authentication required'
                : errorStatus === 403
                ? 'Admin access required'
                : 'Unable to load admin data'
            }
            description={error}
            actionLabel="Retry"
            onAction={() => {
              if (configError) refreshConfig();
              else loadAll();
            }}
          />
        ) : loading && !reports ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className={common.skeleton} style={{ height: 96 }} />
            <div className={common.skeleton} style={{ height: 280 }} />
          </div>
        ) : (
          <>
            {tab === 'pos' && (
              <AdminPosWorkspace
                branches={branchesData.branches.filter((b) => b.is_active !== 0)}
                activeBranchId={effectiveBranchId || null}
                bookings={bookings}
                services={catalog.services}
                staff={staff}
                resources={resourcesData.resources}
                currency={branchesData.branches[0]?.currency || 'USD'}
                terminology={terminology}
                capabilities={config?.capabilities || {}}
                features={config?.features || {}}
                permissions={adminExperience?.permissions || null}
                onCreateBooking={async (payload, idempotencyKey = null) => {
                  const res = await adminApi.createManualBooking(payload, idempotencyKey);
                  const ticket = res?.booking?.queue_number ? ` · Ticket ${res.booking.queue_number}` : '';
                  notify(`Desk booking created (${res?.booking?.reference_code || ''}${ticket}).`, 'success');
                  loadAll();
                  return res;
                }}
                onTransitionStatus={async (id, status, reason = '') => {
                  await adminApi.transitionStatus(id, status, reason);
                  notify(`Status updated to ${statusDisplay(status).label}.`, 'success');
                  loadAll();
                }}
                onReassign={async (id, payload) => {
                  await adminApi.reassignBooking(id, payload);
                  notify('Assignment updated.', 'success');
                  loadAll();
                }}
                onRecordPayment={async (id, payload, idempotencyKey = null) => {
                  const res = await adminApi.recordPayment(id, payload, idempotencyKey);
                  notify('Payment collected and recorded.', 'success');
                  loadAll();
                  return res;
                }}
                onGetInvoice={(id) => adminApi.getBookingInvoice(id)}
              />
            )}

            {tab === 'dues' && (
              <AdminDuesManager
                dues={duesData}
                waivers={waivers}
                branches={branchesData.branches}
                showBranchColumn={!effectiveBranchId && !singleLocationMode}
                duesPolicy={settingsData?.settings?.duesPolicy?.value || settingsData?.settings?.duesPolicy || {}}
                currency={branchesData.branches[0]?.currency || 'USD'}
                onCollectPayment={async (bookingId, payload) => {
                  await adminApi.recordPayment(bookingId, payload);
                  notify('Payment collected and recorded in ledger.', 'success');
                  loadAll();
                }}
                onWaiveDue={async (bookingId, payload) => {
                  await adminApi.waiveDue(bookingId, payload);
                  notify('Waiver recorded with mandatory audit reason.', 'success');
                  loadAll();
                }}
              />
            )}

            {tab === 'ledger' && (
              <AdminLedgerView
                entries={ledgerEntries}
                branches={branchesData.branches}
                showBranchColumn={!effectiveBranchId && !singleLocationMode}
                currency={branchesData.branches[0]?.currency || 'USD'}
              />
            )}

            {tab === 'memberships' && (
              <AdminMembershipsView
                plans={memberships}
                customerMemberships={customerMemberships}
                currency={branchesData.branches[0]?.currency || 'USD'}
                onSavePlan={async (payload) => {
                  await adminApi.saveMembership(payload);
                  notify('Membership plan saved.', 'success');
                  loadAll();
                }}
                onAssignCustomer={async (payload) => {
                  await adminApi.assignCustomerMembership(payload);
                  notify('Customer enrolled in membership.', 'success');
                  loadAll();
                }}
              />
            )}

            {tab === 'dashboard' && (
              <>
                <AdminReadinessPanel compact adminApi={adminApi} onNavigateTab={setTab} />
                <AdminDashboard
                  dashboard={adminExperience?.dashboard}
                  overview={dashboardOverview}
                  terminology={terminology}
                  reports={reports}
                  bookings={bookings}
                  categories={catalog.categories}
                  services={catalog.services}
                  staff={staff}
                  resources={resourcesData.resources}
                  branches={branchesData.branches}
                  activeBranchId={effectiveBranchId || null}
                  isHqView={isHqView}
                  groupSessions={groupSessions}
                  filters={dashboardFilters}
                  onFiltersChange={(patch) => setDashboardFilters((prev) => ({ ...prev, ...patch }))}
                  onResetFilters={() => setDashboardFilters({
                    datePreset: 'all',
                    fromDate: '',
                    toDate: '',
                    categoryId: '',
                    serviceId: '',
                    staffId: '',
                    resourceId: '',
                  })}
                  onNavigateTab={setTab}
                  onViewAll={handleViewAll}
                  onRefresh={refreshDashboardAndDrawer}
                  onExportCsv={handleExportDashboardCsv}
                  refreshing={loading || dashboardLoading}
                  error={dashboardError}
                  drilldownOpen={drilldownOpen}
                  drilldownData={drilldownData}
                  drilldownLoading={drilldownLoading}
                  drilldownError={drilldownError}
                  activeDrilldownKey={activeDrilldownKey}
                  onOpenDrilldown={handleOpenDrilldown}
                  onCloseDrilldown={handleCloseDrilldown}
                  onLoadMoreDrilldown={handleLoadMoreDrilldown}
                  onRetryDrilldown={() => drilldownQuery && fetchDrilldown(drilldownQuery, false)}
                  onQuickApprove={handleQuickApprove}
                  onQuickReject={handleQuickReject}
                  onQuickCollectPayment={handleQuickCollectPayment}
                  onQuickNotifyWaitlist={handleQuickNotifyWaitlist}
                  showStaffFilter={Boolean(allowedTabIds.includes('staff'))}
                  showResourceFilter={Boolean(allowedTabIds.includes('resources'))}
                />
              </>
            )}

            {tab === 'readiness' && (
              <AdminReadinessPanel adminApi={adminApi} onNavigateTab={setTab} />
            )}

            {tab === 'themes' && (
              <AdminThemeCustomizer
                adminApi={adminApi}
                branches={branchesData.branches}
                notify={notify}
                onRefreshConfig={refreshConfig}
                isSuperAdmin={isSuperAdmin}
                defaultBranchId={effectiveBranchId || ''}
                themeLocked={Boolean(
                  !isSuperAdmin &&
                    (settingsData?.branchConfigPolicy?.allowBranchThemeOverrides === false ||
                      (settingsData?.branchConfigPolicy?.lockedKeys || []).includes('savedThemeDesigns'))
                )}
              />
            )}

            {tab === 'calendar' && (
              <AdminCalendar
                bookings={bookings}
                branches={branchesData.branches}
                services={catalog.services || []}
                staff={staff}
                resources={resourcesData.resources}
                blocks={resourcesData.blocks}
                defaultView={adminExperience?.calendar?.defaultView || 'week'}
                isHotelMode={Boolean(
                  config?.settings?.bookingModels?.overnight === true &&
                    !config?.settings?.bookingModels?.appointment &&
                    !config?.settings?.bookingModels?.staffBased &&
                    !String(config?.activePresetKey || '').includes('rental')
                )}
                title={screenHints.calendarTitle || `${terminology.bookingSingular || 'Booking'} Calendar`}
                subtitle={screenHints.calendarSubtitle || 'Inspect daily, weekly, monthly, or agenda schedules and manage availability blocks.'}
                terminology={terminology}
                onCreateBlock={async (payload) => {
                  await adminApi.createBlock(payload);
                  notify('Availability block added.', 'success');
                  loadAll();
                }}
                onUpdateBlock={async (id, payload) => {
                  await adminApi.updateBlock(id, payload);
                  notify('Availability block updated.', 'success');
                  loadAll();
                }}
                onDeleteBlock={async (id) => {
                  await adminApi.deleteBlock(id);
                  notify('Availability block removed.', 'success');
                  loadAll();
                }}
                onUpdateHousekeeping={async (resourceId, status) => {
                  try {
                    await adminApi.updateResourceHousekeeping(resourceId, { status });
                    notify(`Room housekeeping updated to ${status.replace(/_/g, ' ')}.`, 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onSelectBooking={() => setTab('bookings')}
                onRescheduleBooking={async (bookingId, newStartAt) => {
                  try {
                    await adminApi.rescheduleBooking(bookingId, { newStartAt, reason: 'Moved via calendar' });
                    notify('Booking rescheduled.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onExportIcs={async (params) => {
                  try {
                    const ics = await adminApi.exportCalendarIcs(params);
                    const blob = new Blob([typeof ics === 'string' ? ics : ''], { type: 'text/calendar;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'booking-schedule.ics';
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('Schedule .ics exported.', 'success');
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              />
            )}

            {tab === 'bookings' && (
              <AdminBookings
                bookings={bookings}
                branches={branchesData.branches}
                showBranchColumn={!effectiveBranchId && !singleLocationMode}
                activeBranchId={effectiveBranchId || null}
                services={catalog.services}
                staff={staff}
                resources={resourcesData.resources}
                title={screenHints.bookingsTitle || `${terminology.bookingPlural || 'Bookings'} & Walk-ins`}
                subtitle={screenHints.bookingsSubtitle || 'Manage online reservations, manual desk bookings, and walk-in queues with full financial tracking.'}
                terminology={terminology}
                showCheckInOut={Boolean(screenHints.showCheckInOut || config?.capabilities?.supportsOvernight)}
                showOccupancy={Boolean(screenHints.showOccupancy || (adminExperience?.dashboard?.bookingColumns || []).includes('occupancy'))}
                showQueue={Boolean(screenHints.showQueue || (adminExperience?.dashboard?.bookingColumns || []).includes('queue'))}
                search={bookingSearch}
                onSearchChange={setBookingSearch}
                statusFilter={bookingStatus}
                onStatusFilterChange={setBookingStatus}
                bookingSource={bookingSource}
                onBookingSourceChange={setBookingSource}
                paymentStatus={paymentStatusFilter}
                onPaymentStatusChange={setPaymentStatusFilter}
                onCreateManual={async (payload, idempotencyKey = null) => {
                  try {
                    const res = await adminApi.createManualBooking(payload, idempotencyKey);
                    const ticket = res?.booking?.queue_number ? ` (Queue ${res.booking.queue_number})` : '';
                    notify(`Booking created${ticket}.`, 'success');
                    loadAll();
                    return res || true;
                  } catch (err) {
                    notify(err.message, 'error');
                    return false;
                  }
                }}
                onTransitionStatus={async (id, status, reason = '') => {
                  try {
                    await adminApi.transitionStatus(id, status, reason);
                    notify(`Status updated to ${statusDisplay(status).label}.`, 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onApprove={async (id) => {
                  try {
                    await adminApi.approveBooking(id, 'Approved by admin');
                    notify('Booking approved.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onReject={async (id) => {
                  try {
                    await adminApi.rejectBooking(id, 'Rejected by admin');
                    notify('Booking rejected.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onReassign={async (id, payload) => {
                  try {
                    await adminApi.reassignBooking(id, payload);
                    notify('Booking reassigned.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onRefund={async (id, payload) => {
                  try {
                    await adminApi.recordRefund(id, payload);
                    notify('Refund recorded.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onRecordPayment={async (id, payload, idempotencyKey = null) => {
                  try {
                    await adminApi.recordPayment(id, payload, idempotencyKey);
                    notify('Payment recorded.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                    throw err;
                  }
                }}
                onGetInvoice={(id) => adminApi.getBookingInvoice(id)}
                onGetCancelPreview={async (id) => adminApi.getCancellationPreview(id)}
                onUpdateItemStatus={async (bookingId, itemId, payload) => {
                  try {
                    await adminApi.updateBookingItemStatus(bookingId, itemId, payload);
                    notify('Visit item updated.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onPreviewBookingChange={(bookingId, payload) => adminApi.previewBookingChange(bookingId, payload)}
                onCommitBookingChange={async (bookingId, payload) => {
                  try {
                    await adminApi.commitBookingChange(bookingId, payload);
                    notify('Booking updated with ledger price delta.', 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
                onGetBookingHistory={(bookingId) => adminApi.getBookingHistory(bookingId)}
                onNavigateTab={(nextTab) => setTab(nextTab)}
                inventoryInstalled={Boolean(config?.integrations?.inventoryInstalled)}
                onCompleteItemWithMaterials={async (bookingId, itemId, payload) => {
                  try {
                    const res = await adminApi.completeItemWithMaterials(bookingId, itemId, payload);
                    const invStatus = res?.materials?.status || 'recorded';
                    notify(`Item completed (inventory: ${invStatus}).`, 'success');
                    loadAll();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              />
            )}

            {tab === 'customers' && (
              <AdminCustomers
                customers={customers}
                bookings={bookings}
                branches={branchesData.branches}
                showBranchColumn={!effectiveBranchId && !singleLocationMode}
                memberships={customerMemberships}
                terminology={terminology}
                onRefresh={loadAll}
              />
            )}

            {tab === 'catalog' && (
              <AdminCatalogManager
                catalog={catalog}
                activePresetKey={settingsData?.settings?.industryPreset?.value || settingsData?.settings?.industryPreset || 'multi-domain'}
                defaultCurrency={branchesData.branches[0]?.currency || 'USD'}
                title={screenHints.catalogTitle || `${terminology.servicePlural || 'Services'} & Categories`}
                subtitle={screenHints.catalogSubtitle || 'Organize your catalog, configure pricing units and booking rules, and control online visibility.'}
                terminology={terminology}
                offeringConfig={config?.offeringConfig || null}
                onSaveService={async (payload) => {
                  const res = await adminApi.saveService(payload);
                  notify(
                    payload._statusOnly
                      ? `Service marked ${payload.status}.`
                      : payload.id
                      ? 'Service updated.'
                      : payload.status === 'draft'
                      ? 'Service saved as draft.'
                      : 'Service created.',
                    'success'
                  );
                  await Promise.all([loadAll(), refreshConfig()]);
                  return res;
                }}
                onDuplicateService={async (id) => {
                  try {
                    await adminApi.duplicateService(id);
                    notify('Service duplicated as a hidden draft.', 'success');
                    await Promise.all([loadAll(), refreshConfig()]);
                  } catch (err) {
                    notify(err.message || 'Unable to duplicate service.', 'error');
                  }
                }}
                onArchiveService={async (id) => {
                  await adminApi.archiveService(id);
                  notify('Service archived.', 'success');
                  await Promise.all([loadAll(), refreshConfig()]);
                }}
                onSaveCategory={async (payload) => {
                  const res = await adminApi.saveCategory(payload);
                  notify(payload.id ? 'Category updated.' : 'Category created.', 'success');
                  await Promise.all([loadAll(), refreshConfig()]);
                  return res;
                }}
                onDeleteCategory={async (id, reassignToCategoryId = null) => {
                  await adminApi.deleteCategory(id, reassignToCategoryId);
                  notify('Category archived.', 'success');
                  await Promise.all([loadAll(), refreshConfig()]);
                }}
              />
            )}

            {tab === 'staff' && (
              <AdminStaffManager
                adminApi={adminApi}
                staff={staff}
                branches={branchesData.branches}
                categories={catalog.categories || []}
                services={catalog.services || []}
                bookings={bookings}
                reviews={reviews}
                activeBranchId={effectiveBranchId || null}
                singleLocationMode={singleLocationMode}
                allowMultiBranchStaff={Boolean(settingsData?.settings?.allowMultiBranchStaff?.value ?? settingsData?.settings?.allowMultiBranchStaff ?? false)}
                terminology={terminology}
                screenHints={screenHints}
                notify={notify}
                onReload={loadAll}
              />
            )}

            {tab === 'branches' && (
              <div>
                <PageHeader
                  title={screenHints.branchesTitle || `${branchPlural}, Operating Hours & Holidays`}
                  description={screenHints.branchesSubtitle || `Configure bookable ${branchPlural.toLowerCase()}, timezones, currencies, and operating hours. HQ overview is separate from bookable locations.`}
                />
                {isSuperAdmin && (
                  <form
                    className={common.card}
                    style={{ padding: 18, marginBottom: 20 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await adminApi.saveBranch({
                        ...newBranch,
                        code: newBranch.code || newBranch.name.toUpperCase().replace(/\s+/g, '').slice(0, 10),
                        operatingHours: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
                          day_of_week: dow,
                          open_time: '09:00:00',
                          close_time: '18:00:00',
                          is_closed: false,
                        })),
                      });
                      notify('Location saved.', 'success');
                      setNewBranch({
                        name: '',
                        code: '',
                        timezone: config?.settings?.timezone || '',
                        currency: config?.settings?.currency || '',
                      });
                      loadAll();
                      refreshConfig();
                    }}
                  >
                    <div className={adminStyles.formGrid}>
                      <input className={common.input} placeholder="Branch name" value={newBranch.name} onChange={(e) => setNewBranch((p) => ({ ...p, name: e.target.value }))} required />
                      <input className={common.input} placeholder="Code" value={newBranch.code} onChange={(e) => setNewBranch((p) => ({ ...p, code: e.target.value }))} />
                      <input className={common.input} placeholder="Timezone (IANA)" value={newBranch.timezone} onChange={(e) => setNewBranch((p) => ({ ...p, timezone: e.target.value }))} />
                      <input className={common.input} placeholder="Currency" value={newBranch.currency} onChange={(e) => setNewBranch((p) => ({ ...p, currency: e.target.value }))} />
                      <button type="submit" className={common.btnPrimary}>Add Location</button>
                    </div>
                  </form>
                )}

                <div className={common.tableWrap}>
                  <table className={common.table}>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Timezone</th>
                        <th>Currency</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branchesData.branches.map((br) => {
                        const brStatus = br.status || (br.is_active === 0 ? 'archived' : 'active');
                        const isArchived = brStatus === 'archived' || br.is_active === 0;
                        const isInactive = brStatus === 'inactive';
                        const runBranchTransition = async (targetStatus) => {
                          try {
                            const impact = targetStatus === 'active' ? null : await adminApi.getBranchImpact(br.id);
                            if (targetStatus === 'active') {
                              await adminApi.setBranchStatus(br.id, 'active');
                              notify(`${br.name} is now active.`, 'success');
                              loadAll();
                              refreshConfig();
                              return;
                            }
                            const blocked = targetStatus === 'archived' ? !impact?.canArchive : !impact?.canDeactivate;
                            const depParts = [];
                            if (impact?.unresolvedCount > 0) depParts.push(`${impact.unresolvedCount} upcoming booking(s)`);
                            if (impact?.activeHoldsCount > 0) depParts.push(`${impact.activeHoldsCount} active hold(s)`);
                            if (impact?.activeStaffCount > 0) depParts.push(`${impact.activeStaffCount} assigned staff`);
                            if (impact?.activeResourcesCount > 0) depParts.push(`${impact.activeResourcesCount} active resource(s)`);
                            if (impact?.linkedPackagesCount > 0) depParts.push(`${impact.linkedPackagesCount} linked package(s)`);
                            if (blocked) {
                              const reasonText =
                                (impact?.reasons || []).join(' ') ||
                                (impact?.isLastActiveBranch
                                  ? `Cannot ${targetStatus === 'archived' ? 'archive' : 'deactivate'} the last active ${branchSingular.toLowerCase()}.`
                                  : `Resolve dependencies first: ${depParts.join(', ')}.`);
                              notify(reasonText, 'error');
                              return;
                            }
                            const depMsg = depParts.length > 0 ? ` Dependencies detected: ${depParts.join(', ')}.` : ' No blocking dependencies found.';
                            setConfirmAction({
                              title: `${targetStatus === 'archived' ? 'Archive' : 'Deactivate'} ${br.name}?`,
                              message: `This ${branchSingular.toLowerCase()} will stop accepting new bookings. Historical records stay preserved.${depMsg}`,
                              confirmLabel: targetStatus === 'archived' ? 'Archive' : 'Deactivate',
                              destructive: targetStatus === 'archived',
                              onConfirm: async () => {
                                try {
                                  await adminApi.setBranchStatus(br.id, targetStatus);
                                  notify(`${targetStatus === 'archived' ? 'Archived' : 'Deactivated'} ${br.name}.`, 'success');
                                  loadAll();
                                  refreshConfig();
                                } catch (err) {
                                  notify(err.message, 'error');
                                }
                              },
                            });
                          } catch (err) {
                            notify(err.message || 'Could not check location dependencies.', 'error');
                          }
                        };
                        return (
                          <tr key={br.id}>
                            <td className={common.mono}>{br.code}</td>
                            <td style={{ fontWeight: 600 }}>
                              {br.name}
                              {br.is_default ? ' · Default' : ''}
                            </td>
                            <td>{br.timezone}</td>
                            <td>{br.currency}</td>
                            <td>{isArchived ? 'Archived' : isInactive ? 'Inactive' : 'Active'}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  className={common.btnSecondary}
                                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => setDetailEntity({ type: 'branch', record: br })}
                                >
                                  <Eye size={13} /> Details
                                </button>
                                <ActionMenu
                                  ariaLabel={`Actions for ${br.name}`}
                                  items={[
                                    { label: `Edit ${branchSingular}`, onClick: () => setEditBranch({ ...br }) },
                                    ...(isSuperAdmin
                                      ? isArchived || isInactive
                                        ? [{
                                            label: isArchived ? 'Restore / Activate' : 'Activate',
                                            onClick: () => runBranchTransition('active'),
                                          }]
                                        : [
                                            {
                                              label: 'Deactivate',
                                              onClick: () => runBranchTransition('inactive'),
                                            },
                                            ...(!br.is_default
                                              ? [{
                                                  label: 'Archive',
                                                  destructive: true,
                                                  onClick: () => runBranchTransition('archived'),
                                                }]
                                              : []),
                                          ]
                                      : []),
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Branch Holidays & Closures Management */}
                <div style={{ marginTop: 28 }}>
                  <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Holidays &amp; Special Closures</h3>
                  <form
                    className={common.card}
                    style={{ padding: 16, marginBottom: 16 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const bId = activeBranchId ? Number(activeBranchId) : (newHoliday.branch_id ? Number(newHoliday.branch_id) : null);
                      if (!bId) {
                        notify(`Please select a ${branchSingular.toLowerCase()} for this closure.`, 'error');
                        return;
                      }
                      try {
                        await adminApi.saveHoliday({
                          branch_id: bId,
                          holiday_date: newHoliday.holiday_date,
                          name: newHoliday.name.trim(),
                        });
                        notify('Holiday closure saved.', 'success');
                        setNewHoliday({ branch_id: '', holiday_date: '', name: '' });
                        loadAll();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <div className={adminStyles.formGrid}>
                      {isHqView && (
                        <select
                          className={common.select}
                          value={newHoliday.branch_id}
                          onChange={(e) => setNewHoliday((p) => ({ ...p, branch_id: e.target.value }))}
                          required
                        >
                          <option value="">Select {branchSingular}...</option>
                          {branchesData.branches.filter((b) => b.is_active !== 0).map((b) => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </select>
                      )}
                      <input type="date" className={common.input} value={newHoliday.holiday_date} onChange={(e) => setNewHoliday((p) => ({ ...p, holiday_date: e.target.value }))} required />
                      <input className={common.input} placeholder="Holiday / Closure reason" value={newHoliday.name} onChange={(e) => setNewHoliday((p) => ({ ...p, name: e.target.value }))} required />
                      <button type="submit" className={common.btnPrimary}>Add Closure</button>
                    </div>
                  </form>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>{branchSingular}</th>
                          <th>Reason</th>
                          <th style={{ textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(branchesData.holidays || []).filter((h) => !activeBranchId || Number(h.branch_id) === Number(activeBranchId)).length === 0 ? (
                          <tr><td colSpan={4} style={{ color: 'var(--ub-text-subtle)' }}>No holiday closures scheduled.</td></tr>
                        ) : (
                          (branchesData.holidays || [])
                            .filter((h) => !activeBranchId || Number(h.branch_id) === Number(activeBranchId))
                            .map((h) => (
                              <tr key={h.id}>
                                <td className={common.mono}>{String(h.holiday_date).slice(0, 10)}</td>
                                <td><BranchBadge branchId={h.branch_id} branches={branchesData.branches} /></td>
                                <td>{h.name || 'Closed'}</td>
                                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <ActionMenu
                                      ariaLabel={`Actions for holiday ${h.name || h.holiday_date}`}
                                      items={[
                                        {
                                          label: 'Edit Closure',
                                          onClick: () => setEditHoliday({ ...h, holiday_date: String(h.holiday_date).slice(0, 10) }),
                                        },
                                        {
                                          label: 'Remove Closure',
                                          destructive: true,
                                          onClick: () =>
                                            setConfirmAction({
                                              title: `Remove holiday closure (${String(h.holiday_date).slice(0, 10)})?`,
                                              message: 'Online bookings will reopen for this date according to regular operating hours.',
                                              confirmLabel: 'Remove Closure',
                                              destructive: true,
                                              onConfirm: async () => {
                                                try {
                                                  await adminApi.deleteHoliday(h.id);
                                                  notify('Holiday closure removed.', 'success');
                                                  loadAll();
                                                } catch (err) {
                                                  notify(err.message, 'error');
                                                }
                                              },
                                            }),
                                        },
                                      ]}
                                    />
                                  </div>
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'resources' && (
              <div>
                <PageHeader
                  title={screenHints.resourcesTitle || `${terminology.resourcePlural || 'Resources'} & Capacities`}
                  description={screenHints.resourcesSubtitle || 'Manage physical rooms, bays, vehicles, equipment, capacity limits, and maintenance blocks.'}
                  badge={
                    activeBranchId ? (
                      <BranchBadge branchId={activeBranchId} branches={branchesData.branches} />
                    ) : (
                      <span className={`${common.branchChip} ${common.branchChipGlobal}`}>All {branchPlural}</span>
                    )
                  }
                />
                <form
                  className={common.card}
                  style={{ padding: 18, marginBottom: 20 }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const targetBranchId = activeBranchId
                      ? Number(activeBranchId)
                      : newResource.branch_id
                      ? Number(newResource.branch_id)
                      : null;
                    if (!targetBranchId) {
                      notify(`Please select an explicit ${branchSingular.toLowerCase()} for this ${terminology.resourceSingular?.toLowerCase() || 'resource'}.`, 'error');
                      return;
                    }
                    await adminApi.saveResource({
                      ...newResource,
                      branch_id: targetBranchId,
                      code: newResource.code || newResource.name.toUpperCase().replace(/\s+/g, '-').slice(0, 12),
                      capacity: Number(newResource.capacity),
                    });
                    notify(`${terminology.resourceSingular || 'Resource'} saved.`, 'success');
                    setNewResource({ name: '', code: '', category: resourceTypeOptions[0]?.value || 'room', sharing_mode: 'exclusive', capacity: 1, branch_id: '' });
                    loadAll();
                  }}
                >
                  <div className={adminStyles.formGrid}>
                    <input className={common.input} placeholder={`${terminology.resourceSingular || 'Resource'} name`} value={newResource.name} onChange={(e) => setNewResource((p) => ({ ...p, name: e.target.value }))} required />
                    <input className={common.input} placeholder="Code" value={newResource.code} onChange={(e) => setNewResource((p) => ({ ...p, code: e.target.value }))} />
                    {isHqView && (
                      <select
                        className={common.select}
                        value={newResource.branch_id}
                        onChange={(e) => setNewResource((p) => ({ ...p, branch_id: e.target.value }))}
                        required
                      >
                        <option value="">Select {branchSingular}...</option>
                        {branchesData.branches.filter((b) => b.is_active !== 0).map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    )}
                    <select className={common.select} value={newResource.category} onChange={(e) => setNewResource((p) => ({ ...p, category: e.target.value }))}>
                      {resourceTypeOptions.map((rt) => (
                        <option key={rt.value} value={rt.value}>{rt.label}</option>
                      ))}
                    </select>
                    <select className={common.select} value={newResource.sharing_mode} onChange={(e) => setNewResource((p) => ({ ...p, sharing_mode: e.target.value }))}>
                      <option value="exclusive">Exclusive</option>
                      <option value="shared">Shared</option>
                      <option value="capacity">Capacity-based</option>
                    </select>
                    <input className={common.input} type="number" min={1} value={newResource.capacity} onChange={(e) => setNewResource((p) => ({ ...p, capacity: e.target.value }))} />
                    <button type="submit" className={common.btnPrimary}>Add {terminology.resourceSingular || 'Resource'}</button>
                  </div>
                </form>

                {maintenanceTarget && (
                  <form
                    className={common.card}
                    style={{ padding: 18, marginBottom: 20, borderColor: 'var(--ub-accent)' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await adminApi.createBlock({
                          branch_id: maintenanceTarget.branch_id || branchesData.branches[0]?.id || 1,
                          target_type: 'resource',
                          target_id: maintenanceTarget.id,
                          start_at: new Date(maintenanceForm.startAt).toISOString(),
                          end_at: new Date(maintenanceForm.endAt).toISOString(),
                          reason: maintenanceForm.reason || 'Scheduled Maintenance',
                        });
                        notify(`Maintenance block created for ${maintenanceTarget.name}.`, 'success');
                        setMaintenanceTarget(null);
                        loadAll();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: 8 }}>
                      Block {maintenanceTarget.name} for Unavailable / Maintenance Period
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      {(Array.isArray(config?.offeringConfig?.blockReasons)
                        ? config.offeringConfig.blockReasons
                        : config?.offeringConfig?.blockReasons?.resource || ['Scheduled Maintenance', 'Cleaning / Turnover', 'Out of Service', 'Private / Reserved']
                      ).map((reasonOpt) => (
                        <button
                          key={reasonOpt}
                          type="button"
                          className={maintenanceForm.reason === reasonOpt ? common.btnPrimary : common.btnSecondary}
                          style={{ minHeight: 28, padding: '2px 10px', fontSize: '0.75rem' }}
                          onClick={() => setMaintenanceForm((p) => ({ ...p, reason: reasonOpt }))}
                        >
                          {reasonOpt}
                        </button>
                      ))}
                    </div>
                    <div className={adminStyles.formGrid}>
                      <input type="datetime-local" className={common.input} value={maintenanceForm.startAt} onChange={(e) => setMaintenanceForm((p) => ({ ...p, startAt: e.target.value }))} required />
                      <input type="datetime-local" className={common.input} value={maintenanceForm.endAt} onChange={(e) => setMaintenanceForm((p) => ({ ...p, endAt: e.target.value }))} required />
                      <input className={common.input} placeholder="Reason" value={maintenanceForm.reason} onChange={(e) => setMaintenanceForm((p) => ({ ...p, reason: e.target.value }))} required />
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="submit" className={common.btnPrimary}>Save Block</button>
                        <button type="button" className={common.btnSecondary} onClick={() => setMaintenanceTarget(null)}>Cancel</button>
                      </div>
                    </div>
                  </form>
                )}

                <div className={common.tableWrap}>
                  <table className={common.table}>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        {isHqView && !singleLocationMode && <th>{branchSingular}</th>}
                        <th>Type</th>
                        <th>Mode</th>
                        <th className={common.numCol}>Capacity</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resourcesData.resources
                        .filter((r) => !activeBranchId || Number(r.branch_id) === Number(activeBranchId))
                        .map((r) => {
                        const activeBlocks = (resourcesData.blocks || []).filter((bl) => bl.target_type === 'resource' && Number(bl.target_id) === Number(r.id)).length;
                        return (
                          <tr key={r.id}>
                            <td className={common.mono}>{r.code}</td>
                            <td style={{ fontWeight: 600 }}>{r.name}</td>
                            {isHqView && !singleLocationMode && (
                              <td><BranchBadge branchId={r.branch_id} branches={branchesData.branches} warnEmpty /></td>
                            )}
                            <td>{humanizeToken(r.category)}</td>
                            <td>{humanizeToken(r.sharing_mode)}</td>
                            <td className={`${common.numCol} ${common.tabular}`}>{r.capacity}</td>
                            <td>
                              {r.status}
                              {activeBlocks > 0 ? ` · ${activeBlocks} block${activeBlocks === 1 ? '' : 's'}` : ''}
                            </td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  className={common.btnSecondary}
                                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => setDetailEntity({ type: 'resource', record: r })}
                                >
                                  <Eye size={13} /> Details
                                </button>
                                <ActionMenu
                                  ariaLabel={`Actions for ${r.name}`}
                                  items={[
                                    { label: `Edit ${terminology.resourceSingular || 'Resource'}`, onClick: () => setEditResource({ ...r }) },
                                    {
                                      label: 'Block Maintenance',
                                      onClick: () => {
                                        const now = new Date();
                                        const plus4h = new Date(now.getTime() + 4 * 3600000);
                                        setMaintenanceTarget(r);
                                        setMaintenanceForm({
                                          startAt: now.toISOString().slice(0, 16),
                                          endAt: plus4h.toISOString().slice(0, 16),
                                          reason: 'Scheduled Maintenance',
                                        });
                                      },
                                    },
                                    {
                                      label: r.status === 'active' ? 'Deactivate' : 'Activate',
                                      onClick: async () => {
                                        try {
                                          await adminApi.saveResource({ ...r, id: r.id, status: r.status === 'active' ? 'inactive' : 'active' });
                                          notify(`${r.name} marked ${r.status === 'active' ? 'inactive' : 'active'}.`, 'success');
                                          loadAll();
                                        } catch (err) {
                                          notify(err.message, 'error');
                                        }
                                      },
                                    },
                                    ...(r.status !== 'archived'
                                      ? [{
                                          label: 'Archive',
                                          destructive: true,
                                          onClick: () =>
                                            setConfirmAction({
                                              title: `Archive ${r.name}?`,
                                              message: 'This resource will stop accepting new assignments while historical bookings stay intact.',
                                              confirmLabel: 'Archive',
                                              destructive: true,
                                              onConfirm: async () => {
                                                try {
                                                  await adminApi.saveResource({ ...r, id: r.id, status: 'archived' });
                                                  notify(`${r.name} archived.`, 'success');
                                                  loadAll();
                                                } catch (err) {
                                                  notify(err.message, 'error');
                                                }
                                              },
                                            }),
                                        }]
                                      : []),
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Active Maintenance & Availability Blocks */}
                {(resourcesData.blocks || []).filter((bl) => bl.target_type === 'resource').length > 0 && (
                  <div style={{ marginTop: 22 }}>
                    <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Active Maintenance Blocks</h3>
                    <div className={common.tableWrap}>
                      <table className={common.table}>
                        <thead>
                          <tr>
                            <th>{terminology.resourceSingular || 'Resource'}</th>
                            {isHqView && !singleLocationMode && <th>{branchSingular}</th>}
                            <th>Window</th>
                            <th>Reason</th>
                            <th style={{ textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(resourcesData.blocks || [])
                            .filter((bl) => bl.target_type === 'resource' && (!activeBranchId || Number(bl.branch_id) === Number(activeBranchId)))
                            .map((bl) => {
                              const resName = resourcesData.resources.find((x) => Number(x.id) === Number(bl.target_id))?.name || `#${bl.target_id}`;
                              return (
                                <tr key={bl.id}>
                                  <td style={{ fontWeight: 600 }}>{resName}</td>
                                  {isHqView && !singleLocationMode && (
                                    <td><BranchBadge branchId={bl.branch_id} branches={branchesData.branches} /></td>
                                  )}
                                  <td className={common.mono} style={{ fontSize: '0.8125rem' }}>
                                    {new Date(bl.start_at).toLocaleString()} → {new Date(bl.end_at).toLocaleString()}
                                  </td>
                                  <td>{bl.reason || 'Maintenance'}</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <button
                                      type="button"
                                      className={common.btnGhost}
                                      style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.8125rem', color: 'var(--ub-danger)' }}
                                      onClick={() =>
                                        setConfirmAction({
                                          title: `Remove maintenance block on ${resName}?`,
                                          message: 'This resource will immediately become bookable again during this window.',
                                          confirmLabel: 'Remove Block',
                                          destructive: true,
                                          onConfirm: async () => {
                                            try {
                                              await adminApi.deleteBlock(bl.id);
                                              notify('Maintenance block removed.', 'success');
                                              loadAll();
                                            } catch (err) {
                                              notify(err.message, 'error');
                                            }
                                          },
                                        })
                                      }
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'classes_packages' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
                <div>
                  <PageHeader
                    title={screenHints.classesTitle || 'Group Classes & Sessions'}
                    description="Schedule capacity-limited classes, workshops, or group sessions and track seat availability."
                  />
                  <form
                    className={common.card}
                    style={{ padding: 16, marginBottom: 16 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const bId = activeBranchId ? Number(activeBranchId) : (newSession.branch_id ? Number(newSession.branch_id) : null);
                      if (!bId) {
                        notify(`Please select a ${branchSingular.toLowerCase()} for this session.`, 'error');
                        return;
                      }
                      try {
                        await adminApi.saveGroupSession({
                          branch_id: bId,
                          service_id: Number(newSession.service_id || catalog.services[0]?.id || 0),
                          staff_id: newSession.staff_id ? Number(newSession.staff_id) : null,
                          title: newSession.title.trim(),
                          start_at: new Date(newSession.start_at).toISOString(),
                          end_at: new Date(newSession.end_at).toISOString(),
                          max_capacity: Number(newSession.max_capacity || 10),
                          price_minor: Math.round(Number(newSession.price_minor || 0)),
                        });
                        notify('Group session scheduled.', 'success');
                        setNewSession({ branch_id: '', service_id: '', staff_id: '', title: '', start_at: '', end_at: '', max_capacity: 10, price_minor: 0 });
                        loadAll();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <div className={adminStyles.formGrid}>
                      <input className={common.input} placeholder="Session title" value={newSession.title} onChange={(e) => setNewSession((p) => ({ ...p, title: e.target.value }))} required />
                      {isHqView && (
                        <select className={common.select} value={newSession.branch_id} onChange={(e) => setNewSession((p) => ({ ...p, branch_id: e.target.value }))} required>
                          <option value="">Select {branchSingular}...</option>
                          {branchesData.branches.filter((b) => b.is_active !== 0).map((b) => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </select>
                      )}
                      <select className={common.select} value={newSession.service_id} onChange={(e) => setNewSession((p) => ({ ...p, service_id: e.target.value }))} required>
                        <option value="">Select service...</option>
                        {(catalog.services || []).map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                      <select className={common.select} value={newSession.staff_id} onChange={(e) => setNewSession((p) => ({ ...p, staff_id: e.target.value }))}>
                        <option value="">Optional instructor...</option>
                        {staff.filter((s) => s.is_active !== false).map((s) => (
                          <option key={s.id} value={s.id}>{s.display_name}</option>
                        ))}
                      </select>
                      <input type="datetime-local" className={common.input} value={newSession.start_at} onChange={(e) => setNewSession((p) => ({ ...p, start_at: e.target.value }))} required />
                      <input type="datetime-local" className={common.input} value={newSession.end_at} onChange={(e) => setNewSession((p) => ({ ...p, end_at: e.target.value }))} required />
                      <input type="number" min={1} className={common.input} placeholder="Max seats" value={newSession.max_capacity} onChange={(e) => setNewSession((p) => ({ ...p, max_capacity: e.target.value }))} required />
                      <input type="number" min={0} className={common.input} placeholder="Price (minor units)" value={newSession.price_minor} onChange={(e) => setNewSession((p) => ({ ...p, price_minor: e.target.value }))} />
                      <button type="submit" className={common.btnPrimary}>Schedule Session</button>
                    </div>
                  </form>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>Session</th>
                          <th>{branchSingular}</th>
                          <th>Start</th>
                          <th className={common.numCol}>Booked</th>
                          <th className={common.numCol}>Remaining</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupSessions.length === 0 ? (
                          <tr><td colSpan={7} style={{ color: 'var(--ub-text-subtle)' }}>No group sessions scheduled yet.</td></tr>
                        ) : (
                          groupSessions.map((gs) => (
                            <tr key={gs.id}>
                              <td style={{ fontWeight: 600 }}>{gs.title}</td>
                              <td><BranchBadge branchId={gs.branch_id} branches={branchesData.branches} /></td>
                              <td>{new Date(gs.start_at).toLocaleString()}</td>
                              <td className={`${common.numCol} ${common.tabular}`}>{gs.booked_seats} / {gs.max_capacity}</td>
                              <td className={`${common.numCol} ${common.tabular}`}>{gs.remaining_seats}</td>
                              <td>{gs.status}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <button
                                    type="button"
                                    className={common.btnSecondary}
                                    style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                    onClick={() => setDetailEntity({ type: 'session', record: gs })}
                                  >
                                    <Eye size={13} /> Details
                                  </button>
                                  <ActionMenu
                                    ariaLabel={`Actions for ${gs.title}`}
                                    items={[
                                      {
                                        label: 'Edit Session',
                                        onClick: () =>
                                          setEditSession({
                                            ...gs,
                                            start_at: gs.start_at ? new Date(gs.start_at).toISOString().slice(0, 16) : '',
                                            end_at: gs.end_at ? new Date(gs.end_at).toISOString().slice(0, 16) : '',
                                          }),
                                      },
                                      ...(gs.status !== 'cancelled'
                                        ? [{
                                            label: 'Cancel Session',
                                            destructive: true,
                                            onClick: () =>
                                              setConfirmAction({
                                                title: `Cancel session "${gs.title}"?`,
                                                message: 'New seat bookings will stop for this session.',
                                                confirmLabel: 'Cancel Session',
                                                destructive: true,
                                                onConfirm: async () => {
                                                  try {
                                                    await adminApi.saveGroupSession({ ...gs, id: gs.id, status: 'cancelled' });
                                                    notify(`Session "${gs.title}" cancelled.`, 'success');
                                                    loadAll();
                                                  } catch (err) {
                                                    notify(err.message, 'error');
                                                  }
                                                },
                                              }),
                                          }]
                                        : []),
                                    ]}
                                  />
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <AdminPackagesManager
                  adminApi={adminApi}
                  packages={packages}
                  services={catalog.services || []}
                  branches={branchesData.branches || []}
                  settingsData={settingsData}
                  showBranchColumn={isHqView && !singleLocationMode}
                  notify={notify}
                  onReload={loadAll}
                />
              </div>
            )}

            {tab === 'waitlist_coupons' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
                <div>
                  <h2 className={common.title} style={{ marginBottom: 12 }}>Promo Coupons</h2>
                  {isSuperAdmin && (
                    <form
                      className={common.card}
                      style={{ padding: 18, marginBottom: 16 }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await adminApi.saveCoupon({
                          ...newCoupon,
                          discount_value: Number(newCoupon.discount_value),
                        });
                        notify('Coupon created.', 'success');
                        setNewCoupon({ code: '', discount_type: 'percentage', discount_value: 10 });
                        loadAll();
                      }}
                    >
                      <div className={adminStyles.formGrid}>
                        <input className={common.input} placeholder="Code (e.g. SPRING20)" value={newCoupon.code} onChange={(e) => setNewCoupon((p) => ({ ...p, code: e.target.value }))} required />
                        <select className={common.select} value={newCoupon.discount_type} onChange={(e) => setNewCoupon((p) => ({ ...p, discount_type: e.target.value }))}>
                          <option value="percentage">Percentage (%)</option>
                          <option value="fixed">Fixed (Minor Units)</option>
                        </select>
                        <input className={common.input} type="number" value={newCoupon.discount_value} onChange={(e) => setNewCoupon((p) => ({ ...p, discount_value: e.target.value }))} required />
                        <button type="submit" className={common.btnPrimary}>Save Coupon</button>
                      </div>
                    </form>
                  )}
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>Code</th>
                          <th>Type</th>
                          <th className={common.numCol}>Value</th>
                          <th className={common.numCol}>Redeemed</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {coupons.map((c) => (
                          <tr key={c.id}>
                            <td className={common.mono}>{c.code}</td>
                            <td>{c.discount_type}</td>
                            <td className={`${common.numCol} ${common.tabular}`}>{c.discount_value}</td>
                            <td className={`${common.numCol} ${common.tabular}`}>{c.redeemed_count}</td>
                            <td>{c.is_active === 0 || c.is_active === false ? 'Inactive' : 'Active'}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <button
                                  type="button"
                                  className={common.btnSecondary}
                                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => setDetailEntity({ type: 'coupon', record: c })}
                                >
                                  <Eye size={13} /> Details
                                </button>
                                <ActionMenu
                                  ariaLabel={`Actions for coupon ${c.code}`}
                                  items={[
                                    { label: 'Edit Coupon', onClick: () => setEditCoupon({ ...c }) },
                                    {
                                      label: c.is_active === 0 || c.is_active === false ? 'Activate' : 'Deactivate',
                                      onClick: async () => {
                                        try {
                                          await adminApi.saveCoupon({ ...c, id: c.id, is_active: c.is_active === 0 || c.is_active === false ? 1 : 0 });
                                          notify(`Coupon ${c.code} updated.`, 'success');
                                          loadAll();
                                        } catch (err) {
                                          notify(err.message, 'error');
                                        }
                                      },
                                    },
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h2 className={common.title} style={{ marginBottom: 12 }}>Waiting List Queue</h2>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Customer</th>
                          {isHqView && !singleLocationMode && <th>{branchSingular}</th>}
                          <th>Desired Date</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {waitlist.map((w) => (
                          <tr key={w.id}>
                            <td className={common.tabular}>{w.position_order}</td>
                            <td>{w.customer_name} ({w.customer_email})</td>
                            {isHqView && !singleLocationMode && (
                              <td><BranchBadge branchId={w.branch_id} branches={branchesData.branches} /></td>
                            )}
                            <td className={common.mono}>{String(w.desired_date).slice(0, 10)}</td>
                            <td>{w.status}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <button
                                  type="button"
                                  className={common.btnSecondary}
                                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => setDetailEntity({ type: 'waitlist', record: w })}
                                >
                                  <Eye size={13} /> Details
                                </button>
                                {w.status === 'waiting' && (
                                  <button
                                    type="button"
                                    className={common.btnSecondary}
                                    style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                    onClick={async () => {
                                      await adminApi.notifyWaitlist({
                                        branchId: w.branch_id,
                                        serviceId: w.service_id,
                                        desiredDate: String(w.desired_date).slice(0, 10),
                                      });
                                      notify('Next waitlist candidate notified with claim window.', 'success');
                                      loadAll();
                                    }}
                                  >
                                    Notify Next
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'pricing_rules' && (
              <AdminPricingRulesSection
                pricingRules={pricingRules}
                services={catalog.services || []}
                branches={branchesData.branches || []}
                showBranchColumn={isHqView && !singleLocationMode}
                notify={notify}
                onSave={async (payload) => {
                  await adminApi.savePricingRule(payload);
                  loadAll();
                }}
                onDelete={async (id) => {
                  await adminApi.deletePricingRule(id);
                  loadAll();
                }}
              />
            )}

            {tab === 'reviews' && (
              <AdminReviewsModeration
                reviews={reviews}
                branches={branchesData.branches || []}
                showBranchColumn={isHqView && !singleLocationMode}
                notify={notify}
                onModerate={async (id, payload) => {
                  await adminApi.moderateReview(id, payload);
                  loadAll();
                }}
              />
            )}

            {tab === 'payments' && (() => {
              const allPayments = paymentsData.payments || [];
              const allRefunds = paymentsData.refunds || [];
              const payCurrencies = [...new Set(allPayments.map((p) => p.currency || 'USD'))];
              const refCurrencies = [...new Set(allRefunds.map((r) => r.currency || 'USD'))];
              const primaryCurrency = payCurrencies[0] || refCurrencies[0] || branchesData.branches[0]?.currency || 'USD';
              const collectedMinor = allPayments
                .filter((p) => ['succeeded', 'paid', 'captured', 'completed'].includes(String(p.status || '').toLowerCase()))
                .reduce((s, p) => s + Number(p.amount_minor || 0), 0);
              const refundedMinor = allRefunds
                .filter((r) => !['failed', 'cancelled'].includes(String(r.status || '').toLowerCase()))
                .reduce((s, r) => s + Number(r.amount_minor || 0), 0);
              const retainedFeeMinor = (bookings || []).reduce(
                (s, b) => s + Number(b.cancellation_fee_minor || 0) + Number(b.no_show_fee_minor || 0),
                0
              );
              const mixedCurrency = payCurrencies.length > 1 || refCurrencies.length > 1;
              return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                <PageHeader
                  title="Payments & Refunds"
                  description="Track captured payments, outstanding balances, refunds, and retained policy fees across bookings."
                />

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: 12 }}>
                  <div className={common.card} style={{ padding: 14 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Collected Payments</div>
                    <div className={common.mono} style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 2 }}>
                      {mixedCurrency ? 'Mixed currencies' : formatMoney(collectedMinor, primaryCurrency)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{allPayments.length} transactions</div>
                  </div>
                  <div className={common.card} style={{ padding: 14 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Outstanding Balances</div>
                    <div className={common.mono} style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 2 }}>
                      {formatMoney(duesData.totalDueMinor || 0, primaryCurrency)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{duesData.count || 0} open accounts</div>
                  </div>
                  <div className={common.card} style={{ padding: 14 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Refunded Amounts</div>
                    <div className={common.mono} style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 2 }}>
                      {mixedCurrency ? 'Mixed currencies' : formatMoney(refundedMinor, primaryCurrency)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{allRefunds.length} refunds</div>
                  </div>
                  <div className={common.card} style={{ padding: 14 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>Policy Fees (Cancel / No-show)</div>
                    <div className={common.mono} style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: 2 }}>
                      {formatMoney(retainedFeeMinor, primaryCurrency)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Audited on bookings</div>
                  </div>
                </div>

                <div>
                  <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Payment Records</h3>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Booking</th>
                          {isHqView && !singleLocationMode && <th>{branchSingular}</th>}
                          <th>Provider</th>
                          <th>Status</th>
                          <th className={common.numCol}>Amount</th>
                          <th style={{ textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(paymentsData.payments || []).length === 0 ? (
                          <tr>
                            <td colSpan={isHqView && !singleLocationMode ? 7 : 6} style={{ color: 'var(--ub-text-subtle)' }}>No payment records yet.</td>
                          </tr>
                        ) : (
                          (paymentsData.payments || []).map((pay) => {
                            const ps = paymentStatusDisplay(pay.status);
                            return (
                              <tr key={pay.id}>
                                <td className={common.mono}>{pay.id}</td>
                                <td className={common.mono}>#{pay.booking_id}</td>
                                {isHqView && !singleLocationMode && (
                                  <td><BranchBadge branchId={pay.branch_id} branches={branchesData.branches} /></td>
                                )}
                                <td>{humanizeToken(pay.provider || pay.provider_name || 'manual')}</td>
                                <td>{ps.label}</td>
                                <td className={`${common.numCol} ${common.mono}`}>{formatMoney(pay.amount_minor, pay.currency || 'USD')}</td>
                                <td style={{ textAlign: 'right' }}>
                                  <button
                                    type="button"
                                    className={common.btnSecondary}
                                    style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                    onClick={() => setDetailEntity({ type: 'payment', record: pay })}
                                  >
                                    <Eye size={13} /> Details
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Refund Records</h3>
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Booking</th>
                          {isHqView && !singleLocationMode && <th>{branchSingular}</th>}
                          <th>Reason</th>
                          <th>Status</th>
                          <th className={common.numCol}>Amount</th>
                          <th style={{ textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(paymentsData.refunds || []).length === 0 ? (
                          <tr>
                            <td colSpan={isHqView && !singleLocationMode ? 7 : 6} style={{ color: 'var(--ub-text-subtle)' }}>No refunds recorded.</td>
                          </tr>
                        ) : (
                          (paymentsData.refunds || []).map((rf) => (
                            <tr key={rf.id}>
                              <td className={common.mono}>{rf.id}</td>
                              <td className={common.mono}>#{rf.booking_id}</td>
                              {isHqView && !singleLocationMode && (
                                <td><BranchBadge branchId={rf.branch_id} branches={branchesData.branches} /></td>
                              )}
                              <td>{rf.reason || '—'}</td>
                              <td>{paymentStatusDisplay(rf.status || 'completed').label}</td>
                              <td className={`${common.numCol} ${common.mono}`}>{formatMoney(rf.amount_minor, rf.currency || 'USD')}</td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className={common.btnSecondary}
                                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.78rem' }}
                                  onClick={() => setDetailEntity({ type: 'refund', record: rf })}
                                >
                                  <Eye size={13} /> Details
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              );
            })()}

            {tab === 'presets' && isSuperAdmin && (
              <AdminPresetBuilder
                adminApi={adminApi}
                presets={presets}
                activePresetKey={settingsData?.settings?.industryPreset?.value || settingsData?.settings?.industryPreset || 'multi-domain'}
                notify={notify}
                onReload={loadAll}
                onRefreshConfig={refreshConfig}
              />
            )}

            {tab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                <PageHeader
                  title="Policies & Settings"
                  description={
                    isSuperAdmin
                      ? 'Configure HQ defaults or location overrides for profile, taxes, fees, cancellation policies, integrations, and audit activity.'
                      : 'Configure your assigned location profile, taxes, fees, local policies, and audit activity. HQ defaults apply until you save an override.'
                  }
                />

                {(settingsScopeBranchId || isHqView) && (
                  <div className={common.card} style={{ padding: 14, fontSize: '0.84rem' }}>
                    {isHqView
                      ? `Editing HQ defaults. Select a ${branchSingular.toLowerCase()} to create location-specific overrides.`
                      : `Editing ${branchesData.branches.find((b) => Number(b.id) === Number(settingsScopeBranchId))?.name || `${branchSingular} #${settingsScopeBranchId}`}. Unsaved keys inherit HQ defaults.`}
                    {!isSuperAdmin && !settingsScopeBranchId && (
                      <div style={{ marginTop: 6 }}>Select a {branchSingular.toLowerCase()} before saving location overrides.</div>
                    )}
                  </div>
                )}

                <div className={common.segmented} role="tablist" aria-label="Settings sections">
                  {[
                    { id: 'general', label: 'General & Integrations' },
                    { id: 'business_profile', label: 'Business Profile' },
                    { id: 'admin_profile', label: 'Admin Profile' },
                    { id: 'taxes_fees', label: 'Taxes & Fees' },
                    { id: 'policies', label: 'Cancellation & Deposit Policies' },
                    { id: 'dues_policy', label: 'Dues Policy' },
                    ...(isSuperAdmin ? [{ id: 'branch_permissions', label: 'Branch Permissions' }] : []),
                    ...(isSuperAdmin ? [{ id: 'rbac', label: 'Roles & Permissions' }] : []),
                    { id: 'audit', label: 'Audit History' },
                  ].map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      role="tab"
                      aria-selected={settingsSubTab === sec.id}
                      className={`${common.segmentBtn} ${settingsSubTab === sec.id ? common.segmentBtnActive : ''}`}
                      onClick={() => setSettingsSubTab(sec.id)}
                    >
                      {sec.label}
                    </button>
                  ))}
                </div>

                {settingsSubTab === 'general' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div className={common.card} style={{ padding: 20 }}>
                      <h3 style={{ margin: '0 0 8px' }}>Optional Google Calendar Synchronization</h3>
                      <p style={{ margin: '0 0 12px', fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
                        Status: {calendarStatus?.isConfigured ? 'Credentials detected on server' : 'Not configured (bookings continue normally without external calendar credentials)'}
                        {Array.isArray(calendarStatus?.syncModes) && calendarStatus.syncModes.length > 0 && (
                          <span> · Mode: {calendarStatus.syncModes.join(', ')}</span>
                        )}
                      </p>
                      {(calendarStatus?.connections || []).length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {calendarStatus.connections.map((conn) => (
                            <div
                              key={conn.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 10,
                                padding: '8px 0',
                                borderTop: '1px solid var(--ub-border)',
                                fontSize: '0.875rem',
                              }}
                            >
                              <span>
                                <strong>{conn.calendar_name || conn.external_calendar_id || `Connection #${conn.id}`}</strong>{' '}
                                <span style={{ color: 'var(--ub-text-muted)' }}>· {conn.status || 'active'}</span>
                              </span>
                              <button
                                type="button"
                                className={common.btnDanger}
                                onClick={() =>
                                  setConfirmAction({
                                    title: `Disconnect ${conn.calendar_name || conn.external_calendar_id || 'Calendar'}?`,
                                    message: 'Two-way calendar sync will stop immediately until reconnected.',
                                    confirmLabel: 'Disconnect',
                                    destructive: true,
                                    onConfirm: async () => {
                                      try {
                                        await adminApi.disconnectCalendar(conn.id);
                                        notify('Calendar connection disconnected.', 'success');
                                        loadAll();
                                      } catch (err) {
                                        notify(err.message, 'error');
                                      }
                                    },
                                  })
                                }
                              >
                                Disconnect
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <AdminIntegrationEventsSection events={integrationEvents} />
                  </div>
                )}

                {settingsSubTab === 'business_profile' && (
                  <form
                    className={common.card}
                    style={{ padding: 20, maxWidth: 820 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const sanitizeUrl = (u) => {
                        const s = String(u || '').trim();
                        if (!s) return '';
                        if (s.startsWith('/') || /^https?:\/\//i.test(s)) return s;
                        return '';
                      };
                      try {
                        if (isSettingLocked('businessProfile')) {
                          notify('HQ has locked business profile overrides for this location.', 'error');
                          return;
                        }
                        await adminApi.saveSetting({
                          key: 'businessProfile',
                          isPublic: true,
                          ...(settingsScopeBranchId ? { branchId: settingsScopeBranchId } : {}),
                          value: {
                            businessName: businessProfileForm.businessName.trim(),
                            logoUrl: sanitizeUrl(businessProfileForm.logoUrl),
                            email: businessProfileForm.email.trim(),
                            phone: businessProfileForm.phone.trim(),
                            address: businessProfileForm.address.trim(),
                            about: businessProfileForm.about.trim(),
                            footerText: businessProfileForm.footerText.trim(),
                            website: sanitizeUrl(businessProfileForm.website),
                            instagram: businessProfileForm.instagram.trim(),
                            socialLinks: (businessProfileForm.socialLinks || [])
                              .filter((l) => l && (l.label || l.url))
                              .map((l) => ({ label: String(l.label || '').trim(), url: sanitizeUrl(l.url) })),
                            termsUrl: sanitizeUrl(businessProfileForm.termsUrl),
                            privacyUrl: sanitizeUrl(businessProfileForm.privacyUrl),
                            amenities: businessProfileForm.amenities.split(',').map((s) => s.trim()).filter(Boolean),
                            policySummary: businessProfileForm.policySummary.trim(),
                          },
                        });
                        notify('Business profile saved and published.', 'success');
                        await Promise.all([loadAll(), refreshConfig()]);
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <h3 style={{ margin: '0 0 6px' }}>{terminology.branchSingular || 'Business'} Profile</h3>
                    <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>
                      Published brand details, social channels, amenities, and legal policy links shown on customer-facing screens.
                    </p>
                    <div className={adminStyles.formGrid}>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-name">Business Name</label>
                        <input id="bp-name" className={common.input} placeholder="e.g., Your Business Name" value={businessProfileForm.businessName} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, businessName: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-logo">Logo URL</label>
                        <input id="bp-logo" className={common.input} placeholder="https://... or /assets/..." value={businessProfileForm.logoUrl} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, logoUrl: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-email">Contact Email</label>
                        <input id="bp-email" type="email" className={common.input} placeholder="hello@business.example" value={businessProfileForm.email} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, email: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-phone">Contact Phone</label>
                        <input id="bp-phone" className={common.input} placeholder="+1 555-0100" value={businessProfileForm.phone} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, phone: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <label className={common.label} htmlFor="bp-addr">Primary Address</label>
                        <input id="bp-addr" className={common.input} placeholder="Street, City, Region, Postal Code" value={businessProfileForm.address} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, address: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-web">Website</label>
                        <input id="bp-web" className={common.input} placeholder="https://..." value={businessProfileForm.website} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, website: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-ig">Primary Social Handle</label>
                        <input id="bp-ig" className={common.input} placeholder="@yourhandle or https://..." value={businessProfileForm.instagram} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, instagram: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                          <label className={common.label} style={{ margin: 0 }}>Additional Social Links</label>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 28, padding: '3px 10px', fontSize: '0.75rem' }}
                            onClick={() => setBusinessProfileForm((p) => ({ ...p, socialLinks: [...(p.socialLinks || []), { label: '', url: '' }] }))}
                          >
                            + Add Link
                          </button>
                        </div>
                        {(businessProfileForm.socialLinks || []).map((lnk, idx) => (
                          <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                            <input
                              className={common.input}
                              style={{ width: 160 }}
                              placeholder="Platform (e.g. Facebook)"
                              value={lnk.label || ''}
                              onChange={(e) => setBusinessProfileForm((p) => ({ ...p, socialLinks: p.socialLinks.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)) }))}
                            />
                            <input
                              className={common.input}
                              style={{ flex: 1 }}
                              placeholder="https://..."
                              value={lnk.url || ''}
                              onChange={(e) => setBusinessProfileForm((p) => ({ ...p, socialLinks: p.socialLinks.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)) }))}
                            />
                            <button
                              type="button"
                              className={common.btnGhost}
                              onClick={() => setBusinessProfileForm((p) => ({ ...p, socialLinks: p.socialLinks.filter((_, i) => i !== idx) }))}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-terms">Terms of Service URL</label>
                        <input id="bp-terms" className={common.input} placeholder="https://... or /terms" value={businessProfileForm.termsUrl} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, termsUrl: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="bp-privacy">Privacy Policy URL</label>
                        <input id="bp-privacy" className={common.input} placeholder="https://... or /privacy" value={businessProfileForm.privacyUrl} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, privacyUrl: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <label className={common.label} htmlFor="bp-amen">Amenities (comma-separated)</label>
                        <input id="bp-amen" className={common.input} placeholder="Parking, Wi-Fi, Refreshments, Accessible Entrance" value={businessProfileForm.amenities} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, amenities: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <label className={common.label} htmlFor="bp-about">About Business</label>
                        <textarea id="bp-about" rows={3} className={common.textarea} placeholder="Describe your business, specialties, and guest experience..." value={businessProfileForm.about} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, about: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <label className={common.label} htmlFor="bp-pol">Customer-Facing Policy Summary</label>
                        <textarea id="bp-pol" rows={3} className={common.textarea} placeholder="Arrival guidance, cancellation notice summary, and deposit notes..." value={businessProfileForm.policySummary} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, policySummary: e.target.value }))} />
                      </div>
                      <div className={common.fieldGroup} style={{ gridColumn: '1 / -1' }}>
                        <label className={common.label} htmlFor="bp-footer">Footer Notice</label>
                        <input id="bp-footer" className={common.input} placeholder="e.g., © Your Business. All rights reserved." value={businessProfileForm.footerText} onChange={(e) => setBusinessProfileForm((p) => ({ ...p, footerText: e.target.value }))} />
                      </div>
                    </div>
                    <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="submit" className={common.btnPrimary} disabled={isSettingLocked('businessProfile')}>
                        {settingsScopeBranchId ? 'Save Location Profile Override' : 'Save Business Profile'}
                      </button>
                      {settingsScopeBranchId && hasBranchOverride('businessProfile') && (
                        <button
                          type="button"
                          className={common.btnSecondary}
                          onClick={async () => {
                            try {
                              await adminApi.resetSetting({ key: 'businessProfile', branchId: settingsScopeBranchId });
                              notify('Location profile reset to HQ default.', 'success');
                              await Promise.all([loadAll(), refreshConfig()]);
                            } catch (err) {
                              notify(err.message, 'error');
                            }
                          }}
                        >
                          Reset to HQ Default
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {settingsSubTab === 'admin_profile' && (
                  <div className={common.card} style={{ padding: 20, maxWidth: 680 }}>
                    <h3 style={{ margin: '0 0 6px' }}>Administrator Profile</h3>
                    <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>
                      Managed through your host authentication provider. Password updates and credentials are never stored or exposed here.
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, padding: 14, borderRadius: 'var(--ub-radius-md)', background: 'var(--ub-surface-subtle)', fontSize: '0.86rem' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Assigned Role</div>
                        <div style={{ fontWeight: 600 }}>{adminRoleLabel}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Active {branchSingular} Scope</div>
                        <div style={{ fontWeight: 600 }}>
                          {effectiveBranchId
                            ? branchesData.branches.find((b) => Number(b.id) === Number(effectiveBranchId))?.name || `${branchSingular} #${effectiveBranchId}`
                            : isSuperAdmin
                            ? `All ${branchPlural} (HQ View)`
                            : `Assigned ${branchPlural}`}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Accessible {branchPlural}</div>
                        <div style={{ fontWeight: 600 }}>{branchesData.branches.length}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Password &amp; MFA</div>
                        <div style={{ fontWeight: 600 }}>Host Auth Managed</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
                      <button type="button" className={common.btnSecondary} onClick={() => setSettingsSubTab('business_profile')}>
                        Edit Business Profile
                      </button>
                      {isSuperAdmin && (
                        <button type="button" className={common.btnSecondary} onClick={() => setSettingsSubTab('rbac')}>
                          Roles &amp; Permissions
                        </button>
                      )}
                      <button type="button" className={common.btnSecondary} onClick={() => setSettingsSubTab('audit')}>
                        View Audit History
                      </button>
                    </div>
                  </div>
                )}

                {settingsSubTab === 'dues_policy' && (
                  <form
                    className={common.card}
                    style={{ padding: 20, maxWidth: 620 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (isSettingLocked('duesPolicy')) {
                        notify('HQ has locked dues policy overrides for this location.', 'error');
                        return;
                      }
                      await adminApi.saveSetting({
                        key: 'duesPolicy',
                        ...(settingsScopeBranchId ? { branchId: settingsScopeBranchId } : {}),
                        value: {
                          restrictEnabled: Boolean(duesPolicyForm.restrictEnabled),
                          maxUnpaidBookings: duesPolicyForm.maxUnpaidBookings === '' ? null : Number(duesPolicyForm.maxUnpaidBookings),
                          maxUnpaidMinor: duesPolicyForm.maxUnpaidMinor === '' ? null : Number(duesPolicyForm.maxUnpaidMinor),
                          requireReasonForWaiver: Boolean(duesPolicyForm.requireReasonForWaiver),
                        },
                      });
                      notify('Dues policy updated.', 'success');
                      loadAll();
                    }}
                  >
                    <h3 style={{ margin: '0 0 8px' }}>Configurable Customer Dues Policy</h3>
                    <p style={{ margin: '0 0 14px', fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
                      Optional guardrails for customers with unpaid balances or cancellation fees. Leave thresholds empty for advisory-only mode.
                    </p>
                    <div className={adminStyles.formGrid}>
                      <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                        <input
                          type="checkbox"
                          checked={duesPolicyForm.restrictEnabled}
                          onChange={(e) => setDuesPolicyForm((p) => ({ ...p, restrictEnabled: e.target.checked }))}
                        />
                        Restrict new online bookings when thresholds are reached
                      </label>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="dp-cnt">Max Unpaid Bookings</label>
                        <input
                          id="dp-cnt"
                          type="number"
                          min="1"
                          placeholder="Unlimited"
                          className={common.input}
                          value={duesPolicyForm.maxUnpaidBookings}
                          onChange={(e) => setDuesPolicyForm((p) => ({ ...p, maxUnpaidBookings: e.target.value }))}
                        />
                      </div>
                      <div className={common.fieldGroup}>
                        <label className={common.label} htmlFor="dp-amt">Max Unpaid Amount (Minor Units)</label>
                        <input
                          id="dp-amt"
                          type="number"
                          min="1"
                          placeholder="Unlimited"
                          className={common.input}
                          value={duesPolicyForm.maxUnpaidMinor}
                          onChange={(e) => setDuesPolicyForm((p) => ({ ...p, maxUnpaidMinor: e.target.value }))}
                        />
                      </div>
                    </div>
                    <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="submit" className={common.btnPrimary} disabled={isSettingLocked('duesPolicy')}>
                        {settingsScopeBranchId ? 'Save Location Dues Override' : 'Save Dues Policy'}
                      </button>
                      {settingsScopeBranchId && hasBranchOverride('duesPolicy') && (
                        <button
                          type="button"
                          className={common.btnSecondary}
                          onClick={async () => {
                            try {
                              await adminApi.resetSetting({ key: 'duesPolicy', branchId: settingsScopeBranchId });
                              notify('Location dues policy reset to HQ default.', 'success');
                              loadAll();
                            } catch (err) {
                              notify(err.message, 'error');
                            }
                          }}
                        >
                          Reset to HQ Default
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {settingsSubTab === 'branch_permissions' && isSuperAdmin && (
                  <form
                    className={common.card}
                    style={{ padding: 20, maxWidth: 680 }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await adminApi.saveSetting({
                          key: 'branchConfigPolicy',
                          isPublic: false,
                          value: branchConfigPolicy,
                        });
                        notify('Branch configuration permissions saved.', 'success');
                        await loadAll();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <h3 style={{ margin: '0 0 8px' }}>HQ Branch Configuration Permissions</h3>
                    <p style={{ margin: '0 0 14px', fontSize: '0.875rem', color: 'var(--ub-text-muted)' }}>
                      Control which settings branch administrators may override. Locked settings always use HQ defaults.
                    </p>
                    {[
                      ['allowBranchProfileOverrides', 'Allow branch business profile overrides'],
                      ['allowBranchTaxOverrides', 'Allow branch tax rule overrides'],
                      ['allowBranchFeeOverrides', 'Allow branch fee rule overrides'],
                      ['allowBranchPaymentOverrides', 'Allow branch payment/deposit overrides'],
                      ['allowBranchDuesOverrides', 'Allow branch dues policy overrides'],
                      ['allowBranchThemeOverrides', 'Allow branch branding and theme overrides'],
                    ].map(([key, label]) => (
                      <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', marginBottom: 8 }}>
                        <input
                          type="checkbox"
                          checked={branchConfigPolicy[key] !== false}
                          onChange={(e) =>
                            setSettingsData((prev) => ({
                              ...prev,
                              branchConfigPolicy: { ...(prev?.branchConfigPolicy || {}), [key]: e.target.checked },
                            }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                    <div style={{ marginTop: 16 }}>
                      <button type="submit" className={common.btnPrimary}>Save Branch Permissions</button>
                    </div>
                  </form>
                )}

                {settingsSubTab === 'rbac' && isSuperAdmin && (
                  <AdminRbacManager
                    rbacMatrix={rbacMatrix}
                    accessUsers={accessUsers}
                    branches={branchesData.branches}
                    terminology={terminology}
                    singleLocationMode={singleLocationMode}
                    roleAssignments={
                      Array.isArray(settingsData?.settings?.roleAssignments?.value)
                        ? settingsData.settings.roleAssignments.value
                        : Array.isArray(settingsData?.settings?.roleAssignments)
                        ? settingsData.settings.roleAssignments
                        : []
                    }
                    staff={staff}
                    onSaveRole={async (payload) => {
                      await adminApi.saveRolePermissions(payload);
                      notify(`Role "${payload.roleKey}" saved.`, 'success');
                      await loadAll();
                    }}
                    onDeleteRole={async (roleKey) => {
                      await adminApi.deleteRolePermissions(roleKey);
                      notify(`Role "${roleKey}" deleted.`, 'success');
                      await loadAll();
                    }}
                    onSaveAccessUser={async (payload) => {
                      await adminApi.saveAccessUser(payload);
                      notify(`Access updated for ${payload.email}.`, 'success');
                      await loadAll();
                    }}
                    onDeleteAccessUser={async (email) => {
                      await adminApi.deleteAccessUser(email);
                      notify(`Access removed for ${email}.`, 'success');
                      await loadAll();
                    }}
                    onSaveAssignments={async (assignments) => {
                      await adminApi.saveSetting({ key: 'roleAssignments', value: assignments, isPublic: false });
                      notify('Role assignments updated.', 'success');
                      await loadAll();
                    }}
                  />
                )}

                {settingsSubTab === 'taxes_fees' && (
                  <AdminTaxFeeSettings
                    settingsData={settingsData}
                    branchId={settingsScopeBranchId}
                    taxLocked={isSettingLocked('taxRules')}
                    feeLocked={isSettingLocked('feeRules')}
                    onSaveSetting={async (payload) => {
                      await adminApi.saveSetting({
                        ...payload,
                        ...(settingsScopeBranchId ? { branchId: settingsScopeBranchId } : {}),
                      });
                      notify('Tax & fee settings saved.', 'success');
                      await Promise.all([loadAll(), refreshConfig()]);
                    }}
                    onResetSetting={
                      settingsScopeBranchId
                        ? async (key) => {
                            await adminApi.resetSetting({ key, branchId: settingsScopeBranchId });
                            notify('Reset to HQ default.', 'success');
                            await Promise.all([loadAll(), refreshConfig()]);
                          }
                        : null
                    }
                  />
                )}

                {settingsSubTab === 'policies' && (
                  <AdminPoliciesManager
                    policies={settingsData?.policies || []}
                    branches={branchesData?.branches || []}
                    services={catalog?.services || []}
                    isSuperAdmin={isSuperAdmin}
                    defaultBranchId={settingsScopeBranchId || ''}
                    allowGlobalPolicies={isSuperAdmin}
                    onSavePolicy={async (payload) => {
                      await adminApi.savePolicy(payload);
                      notify(payload.id ? 'Policy updated.' : 'Policy created.', 'success');
                      await Promise.all([loadAll(), refreshConfig()]);
                    }}
                    onDeletePolicy={async (id) => {
                      try {
                        await adminApi.deletePolicy(id);
                        notify('Policy deleted.', 'success');
                        await Promise.all([loadAll(), refreshConfig()]);
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  />
                )}

                {settingsSubTab === 'audit' && (
                  <div className={common.tableWrap}>
                    <table className={common.table}>
                      <thead>
                        <tr>
                          <th>Action</th>
                          <th>Entity</th>
                          <th>Actor</th>
                          <th>Timestamp</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(settingsData?.auditLogs || []).slice(0, 20).map((log) => (
                          <tr key={log.id}>
                            <td className={common.mono}>{log.action}</td>
                            <td>{humanizeToken(log.entityType || log.entity_type)} #{log.entityId || log.entity_id}</td>
                            <td>{humanizeToken(log.actorRole || log.actor_role || 'system')}</td>
                            <td className={common.mono}>{new Date(log.created_at).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'reports' && (
              <div>
                <PageHeader
                  title="Reporting & Analytics"
                  description="Distinguishes recognized booking revenue from net collected payments, taxes, fees, refunds, and dues."
                  actions={
                    <button
                      type="button"
                      className={common.btnPrimary}
                      onClick={async () => {
                        const csv = await adminApi.exportReportsCsv({
                          branchId: activeBranchId ? Number(activeBranchId) : undefined,
                          ...reportFilters,
                        });
                        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'bookings-report.csv';
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      Download CSV Export
                    </button>
                  }
                />

                {/* Filters */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
                  <input
                    type="date"
                    className={common.input}
                    style={{ width: 160 }}
                    aria-label="Report start date"
                    value={reportFilters.fromDate}
                    onChange={(e) => setReportFilters((p) => ({ ...p, fromDate: e.target.value }))}
                  />
                  <input
                    type="date"
                    className={common.input}
                    style={{ width: 160 }}
                    aria-label="Report end date"
                    value={reportFilters.toDate}
                    onChange={(e) => setReportFilters((p) => ({ ...p, toDate: e.target.value }))}
                  />
                  <select
                    className={common.select}
                    style={{ width: 190 }}
                    aria-label="Filter report by service"
                    value={reportFilters.serviceId}
                    onChange={(e) => setReportFilters((p) => ({ ...p, serviceId: e.target.value }))}
                  >
                    <option value="">All Services</option>
                    {catalog.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <select
                    className={common.select}
                    style={{ width: 180 }}
                    aria-label="Filter report by provider"
                    value={reportFilters.staffId}
                    onChange={(e) => setReportFilters((p) => ({ ...p, staffId: e.target.value }))}
                  >
                    <option value="">All Providers</option>
                    {staff.map((st) => <option key={st.id} value={st.id}>{st.display_name}</option>)}
                  </select>
                  <select
                    className={common.select}
                    style={{ width: 180 }}
                    aria-label="Filter report by source"
                    value={reportFilters.bookingSource}
                    onChange={(e) => setReportFilters((p) => ({ ...p, bookingSource: e.target.value }))}
                  >
                    <option value="">All Sources</option>
                    <option value="customer_web">Customer Web</option>
                    <option value="admin_manual">Admin Manual</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="on_demand">On-Demand</option>
                  </select>
                </div>

                <div className={adminStyles.kpiGrid}>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Recognized Revenue</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.recognizedRevenueMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Net Collections</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.netCollectionsMinor ?? reports?.summary?.collectedPaymentMinor ?? 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Outstanding Dues</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.outstandingDueMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Refunded</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.refundedMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Taxes Collected</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.taxMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Fees Charged</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.feeMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>Discounts Applied</div>
                    <div className={adminStyles.kpiValue}>{formatMoney(reports?.summary?.discountMinor || 0)}</div>
                  </div>
                  <div className={adminStyles.kpiCard}>
                    <div className={adminStyles.kpiLabel}>No-Show Rate</div>
                    <div className={adminStyles.kpiValue}>{reports?.summary?.noShowRatePct || 0}%</div>
                  </div>
                </div>

                <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 12 }}>Revenue by {branchSingular}</h3>
                <div className={common.tableWrap} style={{ marginBottom: 20 }}>
                  <table className={common.table}>
                    <thead>
                      <tr>
                        <th>{branchSingular}</th>
                        <th>Currency</th>
                        <th className={common.numCol}>Bookings</th>
                        <th className={common.numCol}>Gross</th>
                        <th className={common.numCol}>Collected</th>
                        <th className={common.numCol}>Refunded</th>
                        <th className={common.numCol}>Net</th>
                        <th className={common.numCol}>Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reports?.byBranch || []).length === 0 ? (
                        <tr><td colSpan={8} style={{ color: 'var(--ub-text-subtle)' }}>No branch activity in range.</td></tr>
                      ) : (
                        (reports?.byBranch || []).map((row) => (
                          <tr key={`${row.branchId}_${row.currency}`}>
                            <td style={{ fontWeight: 600 }}>{row.branchName}</td>
                            <td className={common.mono}>{row.currency}</td>
                            <td className={`${common.numCol} ${common.tabular}`}>{row.totalBookings}</td>
                            <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.recognizedRevenueMinor, row.currency)}</td>
                            <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.collectedPaymentMinor, row.currency)}</td>
                            <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.refundedMinor, row.currency)}</td>
                            <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>{formatMoney(row.netCollectionsMinor, row.currency)}</td>
                            <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.outstandingDueMinor, row.currency)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 12 }}>Service Popularity</h3>
                <div className={common.tableWrap} style={{ marginBottom: 20 }}>
                  <table className={common.table}>
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th className={common.numCol}>Bookings</th>
                        <th className={common.numCol}>Recognized Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reports?.servicePopularity || []).map((row) => (
                        <tr key={row.service_id}>
                          <td style={{ fontWeight: 600 }}>{row.service_name}</td>
                          <td className={`${common.numCol} ${common.tabular}`}>{row.booking_count}</td>
                          <td className={`${common.numCol} ${common.mono}`}>{formatMoney(row.revenue_minor, reports?.summary?.currency || 'USD')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 18 }}>
                  <div>
                    <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Bookings by Source</h3>
                    <div className={common.tableWrap}>
                      <table className={common.table}>
                        <thead>
                          <tr>
                            <th>Source</th>
                            <th className={common.numCol}>Count</th>
                            <th className={common.numCol}>Volume</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(reports?.sourceBreakdown || []).map((s) => (
                            <tr key={s.source}>
                              <td>{humanizeToken(s.source || 'customer_web')}</td>
                              <td className={`${common.numCol} ${common.tabular}`}>{s.count}</td>
                              <td className={`${common.numCol} ${common.mono}`}>{formatMoney(s.revenue_minor)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <h3 className={common.title} style={{ fontSize: '1.0625rem', marginBottom: 10 }}>Resource Utilization</h3>
                    <div className={common.tableWrap}>
                      <table className={common.table}>
                        <thead>
                          <tr>
                            <th>Resource</th>
                            <th className={common.numCol}>Bookings</th>
                            <th className={common.numCol}>Minutes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(reports?.resourceUtilization || []).length === 0 ? (
                            <tr><td colSpan={3} style={{ color: 'var(--ub-text-subtle)' }}>No resource allocations in range.</td></tr>
                          ) : (
                            (reports?.resourceUtilization || []).map((r) => (
                              <tr key={r.resource_id}>
                                <td>{resourcesData.resources.find((x) => Number(x.id) === Number(r.resource_id))?.name || `Resource #${r.resource_id}`}</td>
                                <td className={`${common.numCol} ${common.tabular}`}>{r.booking_count}</td>
                                <td className={`${common.numCol} ${common.tabular}`}>{r.booked_minutes} min</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        </main>
      </div>

      <Modal
        open={Boolean(quickPayTarget)}
        onClose={() => setQuickPayTarget(null)}
        size="sm"
        title="Collect Payment"
        subtitle={quickPayTarget ? `${quickPayTarget.reference_code} · Balance ${formatMoney(quickPayTarget.due_minor, quickPayTarget.currency)}` : ''}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, width: '100%' }}>
            <button type="button" className={common.btnSecondary} onClick={() => setQuickPayTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                const amtMinor = Math.round(Number(quickPayForm.amountMajor || 0) * 100);
                if (!Number.isFinite(amtMinor) || amtMinor <= 0) {
                  notify('Enter a valid positive payment amount.', 'error');
                  return;
                }
                const target = quickPayTarget;
                setQuickPayTarget(null);
                setConfirmAction({
                  title: 'Confirm Payment Collection',
                  message: `Record ${formatMoney(amtMinor, target.currency)} via ${quickPayForm.method} for ${target.reference_code}?`,
                  confirmLabel: 'Record Payment',
                  destructive: false,
                  onConfirm: async () => {
                    await adminApi.recordPayment(target.id, {
                      amountMinor: amtMinor,
                      method: quickPayForm.method,
                      note: quickPayForm.note,
                    });
                    notify('Payment recorded in ledger.', 'success');
                    await refreshDashboardAndDrawer();
                  },
                });
              }}
            >
              Continue
            </button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className={common.label}>Amount ({quickPayTarget?.currency || 'USD'})</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              className={common.input}
              value={quickPayForm.amountMajor}
              onChange={(e) => setQuickPayForm((p) => ({ ...p, amountMajor: e.target.value }))}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className={common.label}>Payment Method</span>
            <select
              className={common.select}
              value={quickPayForm.method}
              onChange={(e) => setQuickPayForm((p) => ({ ...p, method: e.target.value }))}
            >
              <option value="card">Card</option>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className={common.label}>Note</span>
            <input
              type="text"
              className={common.input}
              value={quickPayForm.note}
              onChange={(e) => setQuickPayForm((p) => ({ ...p, note: e.target.value }))}
            />
          </label>
        </div>
      </Modal>

      {/* Unified Read-Only / Inspection Details Drawer */}
      <Drawer
        open={Boolean(detailEntity)}
        onClose={() => setDetailEntity(null)}
        title={
          detailEntity?.type === 'branch'
            ? detailEntity.record.name
            : detailEntity?.type === 'resource'
            ? detailEntity.record.name
            : detailEntity?.type === 'session'
            ? detailEntity.record.title
            : detailEntity?.type === 'coupon'
            ? `Coupon ${detailEntity.record.code}`
            : detailEntity?.type === 'waitlist'
            ? `Waitlist #${detailEntity.record.position_order}`
            : detailEntity?.type === 'payment'
            ? `Payment #${detailEntity.record.id}`
            : detailEntity?.type === 'refund'
            ? `Refund #${detailEntity.record.id}`
            : 'Details'
        }
        subtitle={
          detailEntity?.type === 'payment' || detailEntity?.type === 'refund'
            ? 'Immutable Financial Record (Read-Only)'
            : 'Record Overview'
        }
        size="md"
        footer={
          detailEntity?.type === 'branch' ? (
            <button type="button" className={common.btnPrimary} onClick={() => { setEditBranch({ ...detailEntity.record }); setDetailEntity(null); }}>Edit</button>
          ) : detailEntity?.type === 'resource' ? (
            <button type="button" className={common.btnPrimary} onClick={() => { setEditResource({ ...detailEntity.record }); setDetailEntity(null); }}>Edit</button>
          ) : detailEntity?.type === 'coupon' ? (
            <button type="button" className={common.btnPrimary} onClick={() => { setEditCoupon({ ...detailEntity.record }); setDetailEntity(null); }}>Edit</button>
          ) : detailEntity?.type === 'session' ? (
            <button
              type="button"
              className={common.btnPrimary}
              onClick={() => {
                const gs = detailEntity.record;
                setEditSession({
                  ...gs,
                  start_at: gs.start_at ? new Date(gs.start_at).toISOString().slice(0, 16) : '',
                  end_at: gs.end_at ? new Date(gs.end_at).toISOString().slice(0, 16) : '',
                });
                setDetailEntity(null);
              }}
            >
              Edit Session
            </button>
          ) : null
        }
      >
        {detailEntity && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            {detailEntity.type === 'branch' && (
              <>
                <div><strong>Code:</strong> <span className={common.mono}>{detailEntity.record.code}</span></div>
                <div><strong>Timezone:</strong> {detailEntity.record.timezone}</div>
                <div><strong>Currency:</strong> {detailEntity.record.currency}</div>
                <div><strong>Status:</strong> {detailEntity.record.is_active === 0 ? 'Archived' : 'Active'}</div>
                <div><strong>Default Location:</strong> {detailEntity.record.is_default ? 'Yes' : 'No'}</div>
              </>
            )}
            {detailEntity.type === 'resource' && (
              <>
                <div><strong>Code:</strong> <span className={common.mono}>{detailEntity.record.code}</span></div>
                <div><strong>Branch:</strong> <BranchBadge branchId={detailEntity.record.branch_id} branches={branchesData.branches} warnEmpty /></div>
                <div><strong>Type:</strong> {humanizeToken(detailEntity.record.category)}</div>
                <div><strong>Sharing Mode:</strong> {humanizeToken(detailEntity.record.sharing_mode)}</div>
                <div><strong>Capacity:</strong> {detailEntity.record.capacity}</div>
                <div><strong>Status:</strong> {detailEntity.record.status}</div>
              </>
            )}
            {detailEntity.type === 'session' && (
              <>
                <div><strong>Branch:</strong> <BranchBadge branchId={detailEntity.record.branch_id} branches={branchesData.branches} /></div>
                <div><strong>Start:</strong> {new Date(detailEntity.record.start_at).toLocaleString()}</div>
                <div><strong>End:</strong> {new Date(detailEntity.record.end_at).toLocaleString()}</div>
                <div><strong>Seats:</strong> {detailEntity.record.booked_seats} booked / {detailEntity.record.max_capacity} max ({detailEntity.record.remaining_seats} remaining)</div>
                <div><strong>Price:</strong> <span className={common.mono}>{formatMoney(detailEntity.record.price_minor || 0, 'USD')}</span></div>
                <div><strong>Status:</strong> {detailEntity.record.status}</div>
              </>
            )}
            {detailEntity.type === 'coupon' && (
              <>
                <div><strong>Code:</strong> <span className={common.mono}>{detailEntity.record.code}</span></div>
                <div><strong>Discount Type:</strong> {detailEntity.record.discount_type}</div>
                <div><strong>Discount Value:</strong> {detailEntity.record.discount_value}</div>
                <div><strong>Redeemed:</strong> {detailEntity.record.redeemed_count || 0}</div>
                <div><strong>Status:</strong> {detailEntity.record.is_active === 0 || detailEntity.record.is_active === false ? 'Inactive' : 'Active'}</div>
              </>
            )}
            {detailEntity.type === 'waitlist' && (
              <>
                <div><strong>Position:</strong> #{detailEntity.record.position_order}</div>
                <div><strong>Customer:</strong> {detailEntity.record.customer_name} ({detailEntity.record.customer_email})</div>
                <div><strong>Desired Date:</strong> <span className={common.mono}>{String(detailEntity.record.desired_date).slice(0, 10)}</span></div>
                <div><strong>Status:</strong> {detailEntity.record.status}</div>
              </>
            )}
            {(detailEntity.type === 'payment' || detailEntity.type === 'refund') && (
              <>
                <div><strong>Record ID:</strong> <span className={common.mono}>{detailEntity.record.id}</span></div>
                <div><strong>Booking:</strong> <span className={common.mono}>#{detailEntity.record.booking_id}</span></div>
                <div><strong>Amount:</strong> <span className={common.mono}>{formatMoney(detailEntity.record.amount_minor, detailEntity.record.currency || 'USD')}</span></div>
                <div><strong>Status:</strong> {paymentStatusDisplay(detailEntity.record.status || 'completed').label}</div>
                {detailEntity.type === 'payment' && <div><strong>Provider:</strong> {humanizeToken(detailEntity.record.provider || detailEntity.record.provider_name || 'manual')}</div>}
                {detailEntity.type === 'refund' && <div><strong>Reason:</strong> {detailEntity.record.reason || '—'}</div>}
                <div className={common.card} style={{ padding: 10, fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                  Financial payment and refund records are immutable for audit integrity. Use the booking refund/payment actions to record offsetting entries.
                </div>
              </>
            )}
          </div>
        )}
      </Drawer>

      {/* Edit Branch Modal */}
      <Modal
        open={Boolean(editBranch)}
        onClose={() => setEditBranch(null)}
        title={`Edit ${branchSingular}`}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setEditBranch(null)}>Cancel</button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                try {
                  await adminApi.saveBranch({ ...editBranch, id: editBranch.id });
                  notify(`${branchSingular} updated.`, 'success');
                  setEditBranch(null);
                  loadAll();
                  refreshConfig();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editBranch && (
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Name</label>
              <input className={common.input} value={editBranch.name || ''} onChange={(e) => setEditBranch((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Code</label>
              <input className={common.input} value={editBranch.code || ''} onChange={(e) => setEditBranch((p) => ({ ...p, code: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Timezone (IANA)</label>
              <input className={common.input} value={editBranch.timezone || ''} onChange={(e) => setEditBranch((p) => ({ ...p, timezone: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Currency</label>
              <input className={common.input} value={editBranch.currency || ''} onChange={(e) => setEditBranch((p) => ({ ...p, currency: e.target.value }))} />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Holiday Modal */}
      <Modal
        open={Boolean(editHoliday)}
        onClose={() => setEditHoliday(null)}
        title="Edit Holiday Closure"
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setEditHoliday(null)}>Cancel</button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                try {
                  await adminApi.saveHoliday({ ...editHoliday, id: editHoliday.id });
                  notify('Holiday closure updated.', 'success');
                  setEditHoliday(null);
                  loadAll();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editHoliday && (
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Date</label>
              <input type="date" className={common.input} value={editHoliday.holiday_date || ''} onChange={(e) => setEditHoliday((p) => ({ ...p, holiday_date: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Reason</label>
              <input className={common.input} value={editHoliday.name || ''} onChange={(e) => setEditHoliday((p) => ({ ...p, name: e.target.value }))} />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Resource Modal */}
      <Modal
        open={Boolean(editResource)}
        onClose={() => setEditResource(null)}
        title={`Edit ${terminology.resourceSingular || 'Resource'}`}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setEditResource(null)}>Cancel</button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                try {
                  await adminApi.saveResource({ ...editResource, id: editResource.id, capacity: Number(editResource.capacity || 1) });
                  notify(`${terminology.resourceSingular || 'Resource'} updated.`, 'success');
                  setEditResource(null);
                  loadAll();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editResource && (
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Name</label>
              <input className={common.input} value={editResource.name || ''} onChange={(e) => setEditResource((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Code</label>
              <input className={common.input} value={editResource.code || ''} onChange={(e) => setEditResource((p) => ({ ...p, code: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Sharing Mode</label>
              <select className={common.select} value={editResource.sharing_mode || 'exclusive'} onChange={(e) => setEditResource((p) => ({ ...p, sharing_mode: e.target.value }))}>
                <option value="exclusive">Exclusive</option>
                <option value="shared">Shared</option>
                <option value="capacity">Capacity-based</option>
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Capacity</label>
              <input type="number" min={1} className={common.input} value={editResource.capacity ?? 1} onChange={(e) => setEditResource((p) => ({ ...p, capacity: e.target.value }))} />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Group Session Modal */}
      <Modal
        open={Boolean(editSession)}
        onClose={() => setEditSession(null)}
        title="Edit Group Session"
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setEditSession(null)}>Cancel</button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                try {
                  await adminApi.saveGroupSession({
                    ...editSession,
                    id: editSession.id,
                    start_at: new Date(editSession.start_at).toISOString(),
                    end_at: new Date(editSession.end_at).toISOString(),
                    max_capacity: Number(editSession.max_capacity || 1),
                    price_minor: Math.round(Number(editSession.price_minor || 0)),
                  });
                  notify('Group session updated.', 'success');
                  setEditSession(null);
                  loadAll();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editSession && (
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Title</label>
              <input className={common.input} value={editSession.title || ''} onChange={(e) => setEditSession((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Max Capacity</label>
              <input type="number" min={1} className={common.input} value={editSession.max_capacity ?? 10} onChange={(e) => setEditSession((p) => ({ ...p, max_capacity: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Start</label>
              <input type="datetime-local" className={common.input} value={editSession.start_at || ''} onChange={(e) => setEditSession((p) => ({ ...p, start_at: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>End</label>
              <input type="datetime-local" className={common.input} value={editSession.end_at || ''} onChange={(e) => setEditSession((p) => ({ ...p, end_at: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Price (minor units)</label>
              <input type="number" min={0} className={common.input} value={editSession.price_minor ?? 0} onChange={(e) => setEditSession((p) => ({ ...p, price_minor: e.target.value }))} />
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Coupon Modal */}
      <Modal
        open={Boolean(editCoupon)}
        onClose={() => setEditCoupon(null)}
        title={`Edit Coupon ${editCoupon?.code || ''}`}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setEditCoupon(null)}>Cancel</button>
            <button
              type="button"
              className={common.btnPrimary}
              onClick={async () => {
                try {
                  await adminApi.saveCoupon({ ...editCoupon, id: editCoupon.id, discount_value: Number(editCoupon.discount_value || 0) });
                  notify('Coupon updated.', 'success');
                  setEditCoupon(null);
                  loadAll();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Changes
            </button>
          </>
        }
      >
        {editCoupon && (
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Code</label>
              <input className={common.input} value={editCoupon.code || ''} onChange={(e) => setEditCoupon((p) => ({ ...p, code: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Type</label>
              <select className={common.select} value={editCoupon.discount_type || 'percentage'} onChange={(e) => setEditCoupon((p) => ({ ...p, discount_type: e.target.value }))}>
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed (Minor Units)</option>
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Value</label>
              <input type="number" className={common.input} value={editCoupon.discount_value ?? 0} onChange={(e) => setEditCoupon((p) => ({ ...p, discount_value: e.target.value }))} />
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || 'Confirm action'}
        message={confirmAction?.message}
        confirmLabel={confirmAction?.confirmLabel || 'Confirm'}
        destructive={Boolean(confirmAction?.destructive)}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const fn = confirmAction?.onConfirm;
          setConfirmAction(null);
          if (fn) await fn();
        }}
      />
    </div>
  );
}
