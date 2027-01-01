import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import {
  buildServicePresetMap,
  matchesBookingPresetScope,
  matchesRelatedRecordPresetScope,
} from '../utils/presetIsolation.js';
import { mysqlUtcMs } from '../utils/timezone.js';

const ACTIVE_BOOKING_STATUSES = new Set(['confirmed', 'checked_in', 'in_progress', 'partially_completed']);
const RECOGNIZED_STATUSES = new Set(['confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed']);
const CLOSED_EXCLUDED = new Set(['cancelled', 'rejected']);
const PENDING_STATUSES = new Set(['pending', 'pending_approval', 'awaiting_payment', 'pending_payment']);

/**
 * Industry-adaptive KPI card definitions for all 16 built-in presets + fallback/custom presets.
 * Every card maps directly to a real backend metric AND a drill-down type.
 */
const INDUSTRY_DASHBOARD_PROFILES = {
  'salon-spa': {
    eyebrow: 'Salon & Spa Operations',
    primaryKpis: [
      { key: 'totalBookings', label: 'Total Appointments', icon: 'CalendarDays', tone: 'blue', drilldown: 'bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'availableStaffCount', label: 'Available Stylists', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'outstandingDueMinor', label: 'Outstanding Dues', icon: 'AlertCircle', tone: 'amber', format: 'money', drilldown: 'dues' },
    ],
    secondaryKpis: [
      { key: 'todayBookings', label: "Today's Appointments", drilldown: 'today_bookings' },
      { key: 'walkIns', label: 'Walk-ins', drilldown: 'walk_ins', requiresFeature: 'walk-in-booking' },
      { key: 'activePackages', label: 'Active Packages', drilldown: 'packages', requiresFeature: 'package-booking' },
      { key: 'refundedMinor', label: 'Refunds Issued', format: 'money', drilldown: 'refunds' },
    ],
  },
  'hotel-accommodation': {
    eyebrow: 'Property & Occupancy',
    primaryKpis: [
      { key: 'occupancyRatePct', label: 'Occupancy Rate', icon: 'BedDouble', tone: 'blue', format: 'percent', drilldown: 'confirmed' },
      { key: 'recognizedRevenueMinor', label: 'Room Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'todayArrivals', label: "Today's Arrivals", icon: 'KeyRound', tone: 'green', drilldown: 'arrivals_today' },
      { key: 'todayDepartures', label: "Today's Departures", icon: 'DoorOpen', tone: 'amber', drilldown: 'departures_today' },
    ],
    secondaryKpis: [
      { key: 'activeResourceCount', label: 'Rooms / Suites Inventory', drilldown: 'resources' },
      { key: 'totalBookings', label: 'Upcoming Reservations', drilldown: 'bookings' },
      { key: 'depositsCollectedMinor', label: 'Deposits Held', format: 'money', drilldown: 'deposits' },
      { key: 'outstandingDueMinor', label: 'Unpaid Folios', format: 'money', drilldown: 'dues' },
    ],
  },
  'gym-fitness': {
    eyebrow: 'Club & Class Operations',
    primaryKpis: [
      { key: 'classCapacityPct', label: 'Class Fill Rate', icon: 'Dumbbell', tone: 'blue', format: 'percent', drilldown: 'group_sessions', requiresFeature: 'group-bookings' },
      { key: 'activeMemberships', label: 'Active Memberships', icon: 'Award', tone: 'purple', drilldown: 'memberships' },
      { key: 'availableStaffCount', label: 'Trainer Availability', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'waitlistCount', label: 'Waiting List', icon: 'ListOrdered', tone: 'amber', drilldown: 'waitlist', requiresFeature: 'waiting-list' },
    ],
    secondaryKpis: [
      { key: 'todayBookings', label: "Today's Sessions", drilldown: 'today_bookings' },
      { key: 'completedBookings', label: 'Completed Visits', drilldown: 'completed' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', format: 'money', drilldown: 'payments' },
      { key: 'outstandingDueMinor', label: 'Outstanding Dues', format: 'money', drilldown: 'dues' },
    ],
  },
  'car-wash-detailing': {
    eyebrow: 'Bay & Wash Queue',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Vehicles", icon: 'Car', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'walkIns', label: 'Waiting Queue', icon: 'ListOrdered', tone: 'amber', drilldown: 'walk_ins' },
      { key: 'resourceUtilizationPct', label: 'Bay Utilization', icon: 'Boxes', tone: 'green', format: 'percent', drilldown: 'resources' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'Active Washes', drilldown: 'confirmed' },
      { key: 'completedBookings', label: 'Completed Vehicles', drilldown: 'completed' },
      { key: 'activePackages', label: 'Wash Packages', drilldown: 'packages', requiresFeature: 'package-booking' },
      { key: 'outstandingDueMinor', label: 'Unpaid Tickets', format: 'money', drilldown: 'dues' },
    ],
  },
  'auto-workshop': {
    eyebrow: 'Service Bay Operations',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Jobs", icon: 'Wrench', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'resourceUtilizationPct', label: 'Bay Utilization', icon: 'Boxes', tone: 'green', format: 'percent', drilldown: 'resources' },
      { key: 'pendingApprovals', label: 'Pending Estimates', icon: 'AlertCircle', tone: 'amber', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'In Service / Confirmed', drilldown: 'confirmed' },
      { key: 'availableStaffCount', label: 'Available Technicians', drilldown: 'staff' },
      { key: 'outstandingDueMinor', label: 'Outstanding Invoices', format: 'money', drilldown: 'dues' },
      { key: 'refundedMinor', label: 'Refunds', format: 'money', drilldown: 'refunds' },
    ],
  },
  'car-vehicle-rental': {
    eyebrow: 'Fleet & Rental Desk',
    primaryKpis: [
      { key: 'activeRentals', label: 'Active Rentals', icon: 'Car', tone: 'blue', drilldown: 'active_rentals' },
      { key: 'todayArrivals', label: 'Pickups Today', icon: 'KeyRound', tone: 'green', drilldown: 'arrivals_today' },
      { key: 'overdueReturns', label: 'Overdue Returns', icon: 'AlertCircle', tone: 'amber', drilldown: 'overdue_returns' },
      { key: 'depositsCollectedMinor', label: 'Deposits Held', icon: 'CreditCard', tone: 'purple', format: 'money', drilldown: 'deposits' },
    ],
    secondaryKpis: [
      { key: 'todayDepartures', label: 'Returns Today', drilldown: 'departures_today' },
      { key: 'activeResourceCount', label: 'Available Fleet Units', drilldown: 'resources' },
      { key: 'netCollectionsMinor', label: 'Rental Revenue', format: 'money', drilldown: 'payments' },
      { key: 'outstandingDueMinor', label: 'Balances Due', format: 'money', drilldown: 'dues' },
    ],
  },
  'equipment-rental': {
    eyebrow: 'Depot & Gear Rental',
    primaryKpis: [
      { key: 'activeRentals', label: 'Active Rentals', icon: 'Truck', tone: 'blue', drilldown: 'active_rentals' },
      { key: 'activeResourceCount', label: 'Equipment Units', icon: 'Boxes', tone: 'green', drilldown: 'resources' },
      { key: 'overdueReturns', label: 'Overdue Returns', icon: 'AlertCircle', tone: 'amber', drilldown: 'overdue_returns' },
      { key: 'depositsCollectedMinor', label: 'Security Deposits', icon: 'CreditCard', tone: 'purple', format: 'money', drilldown: 'deposits' },
    ],
    secondaryKpis: [
      { key: 'todayArrivals', label: 'Dispatches Today', drilldown: 'arrivals_today' },
      { key: 'todayDepartures', label: 'Returns Due Today', drilldown: 'departures_today' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', format: 'money', drilldown: 'payments' },
      { key: 'outstandingDueMinor', label: 'Outstanding Dues', format: 'money', drilldown: 'dues' },
    ],
  },
  'hospital-clinic': {
    eyebrow: 'Clinical Operations',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Appointments", icon: 'Stethoscope', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'availableStaffCount', label: 'Doctors Available', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'pendingApprovals', label: 'Pending Approvals', icon: 'AlertCircle', tone: 'amber', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
      { key: 'completedBookings', label: 'Completed Consults', icon: 'CheckCircle2', tone: 'purple', drilldown: 'completed' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'Confirmed Queue', drilldown: 'confirmed' },
      { key: 'noShowBookings', label: 'No-Show Patients', drilldown: 'no_show' },
      { key: 'netCollectionsMinor', label: 'Billing Collected', format: 'money', drilldown: 'payments' },
      { key: 'outstandingDueMinor', label: 'Patient Balances', format: 'money', drilldown: 'dues' },
    ],
  },
  'dental-clinic': {
    eyebrow: 'Dental Practice Overview',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Visits", icon: 'Stethoscope', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'availableStaffCount', label: 'Dentists Available', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'pendingApprovals', label: 'Pending Approvals', icon: 'AlertCircle', tone: 'amber', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Billing', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'Confirmed Chairs', drilldown: 'confirmed' },
      { key: 'noShowBookings', label: 'No-Shows', drilldown: 'no_show' },
      { key: 'outstandingDueMinor', label: 'Balances Due', format: 'money', drilldown: 'dues' },
      { key: 'activeResourceCount', label: 'Active Operatories', drilldown: 'resources' },
    ],
  },
  'consultation-professional': {
    eyebrow: 'Advisory & Consultations',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Sessions", icon: 'CalendarDays', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Fees', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'availableStaffCount', label: 'Available Advisors', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'pendingApprovals', label: 'Pending Requests', icon: 'AlertCircle', tone: 'amber', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'Upcoming Confirmed', drilldown: 'confirmed' },
      { key: 'activeCustomers', label: 'Active Clients', drilldown: 'customers' },
      { key: 'outstandingDueMinor', label: 'Unpaid Invoices', format: 'money', drilldown: 'dues' },
      { key: 'completedBookings', label: 'Completed Sessions', drilldown: 'completed' },
    ],
  },
  'restaurant-reservations': {
    eyebrow: 'Dining Floor Overview',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Reservations", icon: 'UtensilsCrossed', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'confirmedBookings', label: 'Confirmed Covers', icon: 'CheckCircle2', tone: 'green', drilldown: 'confirmed' },
      { key: 'waitlistCount', label: 'Waitlist Parties', icon: 'ListOrdered', tone: 'amber', drilldown: 'waitlist', requiresFeature: 'waiting-list' },
      { key: 'depositsCollectedMinor', label: 'Deposits Collected', icon: 'CreditCard', tone: 'purple', format: 'money', drilldown: 'deposits' },
    ],
    secondaryKpis: [
      { key: 'activeResourceCount', label: 'Tables & Zones', drilldown: 'resources' },
      { key: 'noShowBookings', label: 'No-Show Parties', drilldown: 'no_show' },
      { key: 'walkIns', label: 'Walk-in Seating', drilldown: 'walk_ins' },
      { key: 'netCollectionsMinor', label: 'Total Collected', format: 'money', drilldown: 'payments' },
    ],
  },
  'meeting-rooms-coworking': {
    eyebrow: 'Workspace Hub Overview',
    primaryKpis: [
      { key: 'resourceUtilizationPct', label: 'Space Utilization', icon: 'Boxes', tone: 'blue', format: 'percent', drilldown: 'resources' },
      { key: 'todayBookings', label: "Today's Bookings", icon: 'CalendarDays', tone: 'green', drilldown: 'today_bookings' },
      { key: 'activeMemberships', label: 'Active Members', icon: 'Award', tone: 'purple', drilldown: 'memberships' },
      { key: 'outstandingDueMinor', label: 'Unpaid Invoices', icon: 'AlertCircle', tone: 'amber', format: 'money', drilldown: 'dues' },
    ],
    secondaryKpis: [
      { key: 'activeResourceCount', label: 'Rooms & Desks', drilldown: 'resources' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', format: 'money', drilldown: 'payments' },
      { key: 'pendingApprovals', label: 'Pending Approvals', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
      { key: 'activeCustomers', label: 'Active Accounts', drilldown: 'customers' },
    ],
  },
  'sports-facilities': {
    eyebrow: 'Complex & Court Operations',
    primaryKpis: [
      { key: 'resourceUtilizationPct', label: 'Court Utilization', icon: 'Trophy', tone: 'blue', format: 'percent', drilldown: 'resources' },
      { key: 'todayBookings', label: "Today's Reservations", icon: 'CalendarDays', tone: 'green', drilldown: 'today_bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'waitlistCount', label: 'Waiting List', icon: 'ListOrdered', tone: 'amber', drilldown: 'waitlist', requiresFeature: 'waiting-list' },
    ],
    secondaryKpis: [
      { key: 'classCapacityPct', label: 'Clinic Fill Rate', format: 'percent', drilldown: 'group_sessions', requiresFeature: 'group-bookings' },
      { key: 'activeResourceCount', label: 'Active Courts / Lanes', drilldown: 'resources' },
      { key: 'outstandingDueMinor', label: 'Balances Due', format: 'money', drilldown: 'dues' },
      { key: 'completedBookings', label: 'Completed Bookings', drilldown: 'completed' },
    ],
  },
  'events-workshops': {
    eyebrow: 'Events & Ticketing',
    primaryKpis: [
      { key: 'classCapacityPct', label: 'Seat Fill Rate', icon: 'Ticket', tone: 'blue', format: 'percent', drilldown: 'group_sessions', requiresFeature: 'group-bookings' },
      { key: 'netCollectionsMinor', label: 'Ticket Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'confirmedBookings', label: 'Confirmed Orders', icon: 'CheckCircle2', tone: 'green', drilldown: 'confirmed' },
      { key: 'waitlistCount', label: 'Waitlisted Guests', icon: 'ListOrdered', tone: 'amber', drilldown: 'waitlist', requiresFeature: 'waiting-list' },
    ],
    secondaryKpis: [
      { key: 'todayBookings', label: "Today's Events", drilldown: 'today_bookings' },
      { key: 'activeCustomers', label: 'Registered Attendees', drilldown: 'customers' },
      { key: 'refundedMinor', label: 'Refunds Issued', format: 'money', drilldown: 'refunds' },
      { key: 'outstandingDueMinor', label: 'Unpaid Orders', format: 'money', drilldown: 'dues' },
    ],
  },
  'home-services': {
    eyebrow: 'Dispatch & Field Jobs',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Dispatches", icon: 'MapPin', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'availableStaffCount', label: 'Available Technicians', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'unassignedCount', label: 'Unassigned Jobs', icon: 'AlertCircle', tone: 'amber', drilldown: 'unassigned' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
    ],
    secondaryKpis: [
      { key: 'confirmedBookings', label: 'Scheduled Jobs', drilldown: 'confirmed' },
      { key: 'completedBookings', label: 'Completed Jobs', drilldown: 'completed' },
      { key: 'outstandingDueMinor', label: 'Open Invoices', format: 'money', drilldown: 'dues' },
      { key: 'activeCustomers', label: 'Active Clients', drilldown: 'customers' },
    ],
  },
  'educational-appointments': {
    eyebrow: 'Campus & Tutoring',
    primaryKpis: [
      { key: 'todayBookings', label: "Today's Sessions", icon: 'GraduationCap', tone: 'blue', drilldown: 'today_bookings' },
      { key: 'availableStaffCount', label: 'Available Instructors', icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'classCapacityPct', label: 'Workshop Fill Rate', icon: 'BookOpen', tone: 'purple', format: 'percent', drilldown: 'group_sessions', requiresFeature: 'group-bookings' },
      { key: 'pendingApprovals', label: 'Pending Requests', icon: 'AlertCircle', tone: 'amber', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
    ],
    secondaryKpis: [
      { key: 'completedBookings', label: 'Completed Sessions', drilldown: 'completed' },
      { key: 'activeCustomers', label: 'Active Students', drilldown: 'customers' },
      { key: 'netCollectionsMinor', label: 'Collected Tuition', format: 'money', drilldown: 'payments' },
      { key: 'outstandingDueMinor', label: 'Pending Balances', format: 'money', drilldown: 'dues' },
    ],
  },
};

const DEFAULT_DASHBOARD_PROFILE = {
  eyebrow: 'Operations Overview',
  primaryKpis: [
    { key: 'totalBookings', label: 'Total Bookings', icon: 'CalendarDays', tone: 'blue', drilldown: 'bookings' },
    { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
    { key: 'availableStaffCount', label: 'Available Staff', icon: 'Users', tone: 'green', drilldown: 'staff' },
    { key: 'outstandingDueMinor', label: 'Outstanding Dues', icon: 'AlertCircle', tone: 'amber', format: 'money', drilldown: 'dues' },
  ],
  secondaryKpis: [
    { key: 'todayBookings', label: "Today's Bookings", drilldown: 'today_bookings' },
    { key: 'pendingApprovals', label: 'Pending Approvals', drilldown: 'pending_approvals', requiresFeature: 'approval-bookings' },
    { key: 'depositsCollectedMinor', label: 'Deposits Received', format: 'money', drilldown: 'deposits' },
    { key: 'refundedMinor', label: 'Refunds Issued', format: 'money', drilldown: 'refunds' },
  ],
};

function resolveDatePresetBounds(datePreset, fromDate, toDate) {
  if (fromDate || toDate) return { fromDate: fromDate || null, toDate: toDate || null };
  if (!datePreset || datePreset === 'all') return { fromDate: null, toDate: null };
  const now = new Date();
  const startOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
  const endOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));

  if (datePreset === 'today') {
    return { fromDate: startOfDay(now).toISOString(), toDate: endOfDay(now).toISOString() };
  }
  if (datePreset === '7d') {
    const from = new Date(now.getTime() - 6 * 86400000);
    return { fromDate: startOfDay(from).toISOString(), toDate: endOfDay(now).toISOString() };
  }
  if (datePreset === '30d') {
    const from = new Date(now.getTime() - 29 * 86400000);
    return { fromDate: startOfDay(from).toISOString(), toDate: endOfDay(now).toISOString() };
  }
  if (datePreset === 'month') {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
    return { fromDate: from.toISOString(), toDate: endOfDay(now).toISOString() };
  }
  return { fromDate: null, toDate: null };
}

function isoDateKey(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function isFeatureEnabled(features, key) {
  if (!key) return true;
  if (!features || typeof features !== 'object') return true;
  if (features[key] === undefined) return true;
  return Boolean(features[key]);
}

function filterAllowedBookings(bookings, filters, serviceCategoryMap) {
  const allowedSet = Array.isArray(filters.branchIds) && filters.branchIds.length > 0
    ? new Set(filters.branchIds.map(Number))
    : null;
  const fromMs = filters.fromDate ? new Date(filters.fromDate).getTime() : null;
  const toMs = filters.toDate ? new Date(filters.toDate).getTime() : null;

  return bookings.filter((b) => {
    const bBranchId = Number(b.branch_id || 0);
    if (filters.branchId && bBranchId !== Number(filters.branchId)) return false;
    if (allowedSet && !allowedSet.has(bBranchId)) return false;
    if (filters.bookingSource) {
      if (filters.bookingSource === 'manual') {
        if (!['admin_manual', 'receptionist', 'staff_created'].includes(b.booking_source)) return false;
      } else if (b.booking_source !== filters.bookingSource) {
        return false;
      }
    }
    const startMs = b.start_at ? new Date(b.start_at).getTime() : null;
    if (fromMs !== null && Number.isFinite(fromMs) && startMs !== null && startMs < fromMs) return false;
    if (toMs !== null && Number.isFinite(toMs) && startMs !== null && startMs > toMs) return false;

    const items = b.items || b._items || [];
    if (filters.serviceId && !items.some((i) => Number(i.service_id) === Number(filters.serviceId))) return false;
    if (filters.categoryId && !items.some((i) => Number(serviceCategoryMap.get(Number(i.service_id))) === Number(filters.categoryId))) {
      return false;
    }
    if (filters.staffId && !items.some((i) => Number(i.staff_id) === Number(filters.staffId))) return false;
    if (filters.resourceId) {
      const hasRes = items.some((i) =>
        Number(i.resource_id) === Number(filters.resourceId) ||
        (i.resources || []).some((r) => Number(r.resource_id) === Number(filters.resourceId))
      );
      if (!hasRes) return false;
    }
    return true;
  });
}

function summarizeBookings(bookings, activeStaff, activeResources, branchMap) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  const currencyMap = new Map();
  const statusMap = new Map();
  const branchMetricMap = new Map();
  const trendMap = new Map();
  const svcMap = new Map();
  const staffMap = new Map();
  const resMap = new Map();
  const sourceMap = new Map();
  const customerSet = new Set();

  const makeBucket = (currency) => ({
    currency,
    totalBookings: 0,
    confirmedBookings: 0,
    pendingApprovals: 0,
    completedBookings: 0,
    cancelledBookings: 0,
    noShowBookings: 0,
    recognizedRevenueMinor: 0,
    collectedPaymentMinor: 0,
    netCollectionsMinor: 0,
    depositsCollectedMinor: 0,
    refundedMinor: 0,
    taxMinor: 0,
    feeMinor: 0,
    discountMinor: 0,
    waivedFeeMinor: 0,
    outstandingDueMinor: 0,
  });

  const applyToBucket = (bucket, b) => {
    const total = Number(b.total_minor || 0);
    const paid = Number(b.paid_minor || 0);
    const refunded = Number(b.refunded_minor || 0);
    const waived = Number(b.waived_fee_minor || 0);
    const depositReq = Number(b.deposit_required_minor || b.deposit_minor || 0);
    const depositPaid = depositReq > 0 && paid > 0 ? Math.min(paid, depositReq) : 0;

    bucket.totalBookings += 1;
    if (ACTIVE_BOOKING_STATUSES.has(b.status)) bucket.confirmedBookings += 1;
    if (PENDING_STATUSES.has(b.status)) bucket.pendingApprovals += 1;
    if (b.status === 'completed') bucket.completedBookings += 1;
    if (b.status === 'cancelled') bucket.cancelledBookings += 1;
    if (b.status === 'no_show') bucket.noShowBookings += 1;
    if (RECOGNIZED_STATUSES.has(b.status)) bucket.recognizedRevenueMinor += total;
    bucket.collectedPaymentMinor += paid;
    bucket.depositsCollectedMinor += depositPaid;
    bucket.refundedMinor += refunded;
    bucket.netCollectionsMinor = Math.max(0, bucket.collectedPaymentMinor - bucket.refundedMinor);
    bucket.waivedFeeMinor += waived;
    if (!CLOSED_EXCLUDED.has(b.status)) {
      bucket.taxMinor += Number(b.tax_minor || 0);
      bucket.feeMinor += Number(b.fee_minor || 0);
      bucket.discountMinor += Number(b.discount_minor || 0);
      bucket.outstandingDueMinor += Math.max(0, total - paid - waived);
    }
  };

  // Pre-seed visible branches so HQ comparison includes zero-booking locations
  for (const [brId, br] of branchMap.entries()) {
    const key = `${brId}::${br.currency || 'USD'}`;
    branchMetricMap.set(key, {
      branchId: brId,
      branchName: br.name,
      branchCode: br.code || null,
      activeStaffCount: activeStaff.filter((s) => (s.branchIds || []).map(Number).includes(brId)).length,
      activeResourceCount: activeResources.filter((r) => Number(r.branch_id) === brId).length,
      ...makeBucket(br.currency || 'USD'),
    });
  }

  let todayBookings = 0;
  let todayArrivals = 0;
  let todayDepartures = 0;
  let activeRentals = 0;
  let overdueReturns = 0;
  let walkIns = 0;
  let unassignedCount = 0;
  let unpaidCount = 0;
  let totalBookedMinutes = 0;
  const bookedStaffToday = new Set();
  const bookedResourcesToday = new Set();

  for (const b of bookings) {
    const cur = b.currency || 'USD';
    if (!currencyMap.has(cur)) currencyMap.set(cur, makeBucket(cur));
    applyToBucket(currencyMap.get(cur), b);

    const brId = Number(b.branch_id || 0);
    const brObj = branchMap.get(brId);
    const brKey = `${brId}::${cur}`;
    if (!branchMetricMap.has(brKey)) {
      branchMetricMap.set(brKey, {
        branchId: brId || null,
        branchName: brObj?.name || (brId ? `Branch #${brId}` : 'Unassigned'),
        branchCode: brObj?.code || null,
        activeStaffCount: activeStaff.filter((s) => (s.branchIds || []).map(Number).includes(brId)).length,
        activeResourceCount: activeResources.filter((r) => Number(r.branch_id) === brId).length,
        ...makeBucket(cur),
      });
    }
    applyToBucket(branchMetricMap.get(brKey), b);

    statusMap.set(b.status, (statusMap.get(b.status) || 0) + 1);

    const custKey = (b.customer_email || b.customer_phone || b.external_customer_id || `bk_${b.id}`).toLowerCase();
    customerSet.add(custKey);

    const startKey = isoDateKey(b.start_at);
    const endKey = isoDateKey(b.end_at);
    const checkinKey = b.checkin_date ? String(b.checkin_date).slice(0, 10) : startKey;
    const checkoutKey = b.checkout_date ? String(b.checkout_date).slice(0, 10) : endKey;

    if (startKey === todayStr && !CLOSED_EXCLUDED.has(b.status)) todayBookings += 1;
    if (checkinKey === todayStr && !CLOSED_EXCLUDED.has(b.status)) todayArrivals += 1;
    if (checkoutKey === todayStr && !CLOSED_EXCLUDED.has(b.status)) todayDepartures += 1;
    if (ACTIVE_BOOKING_STATUSES.has(b.status)) activeRentals += 1;
    if (
      ['confirmed', 'checked_in', 'in_progress'].includes(b.status) &&
      b.end_at &&
      new Date(b.end_at).getTime() < nowMs
    ) {
      overdueReturns += 1;
    }
    if (b.booking_source === 'walk_in') walkIns += 1;

    const total = Number(b.total_minor || 0);
    const paid = Number(b.paid_minor || 0);
    const waived = Number(b.waived_fee_minor || 0);
    if (!CLOSED_EXCLUDED.has(b.status) && total - paid - waived > 0) unpaidCount += 1;

    const tKey = `${startKey || 'unknown'}::${cur}`;
    const tRec = trendMap.get(tKey) || { date: startKey || 'unknown', currency: cur, bookings: 0, recognizedRevenueMinor: 0, collectedPaymentMinor: 0 };
    tRec.bookings += 1;
    if (RECOGNIZED_STATUSES.has(b.status)) tRec.recognizedRevenueMinor += total;
    tRec.collectedPaymentMinor += paid;
    trendMap.set(tKey, tRec);

    const src = b.booking_source || 'customer_web';
    const srcRec = sourceMap.get(src) || { source: src, count: 0, revenue_minor: 0 };
    srcRec.count += 1;
    if (!CLOSED_EXCLUDED.has(b.status)) srcRec.revenue_minor += total;
    sourceMap.set(src, srcRec);

    const items = b.items || b._items || [];
    const needsStaff = !CLOSED_EXCLUDED.has(b.status) && b.status !== 'completed' && items.some((i) => !i.staff_id);
    if (needsStaff && activeStaff.length > 0 && items.length > 0 && items.some((i) => !i.staff_id && !i.resource_id && !(i.resources || []).length)) {
      unassignedCount += 1;
    }

    for (const it of items) {
      if (it.status === 'cancelled') continue;
      const mins = Number(it.duration_minutes || 0);
      totalBookedMinutes += mins;

      const sKey = Number(it.service_id || 0);
      const prev = svcMap.get(sKey) || {
        service_id: it.service_id,
        service_name: it.service_name_snapshot || 'Service',
        booking_count: 0,
        revenue_minor: 0,
      };
      prev.booking_count += 1;
      prev.revenue_minor += Number(it.line_total_minor || 0);
      svcMap.set(sKey, prev);

      if (it.staff_id) {
        const sid = Number(it.staff_id);
        if (startKey === todayStr && !CLOSED_EXCLUDED.has(b.status)) bookedStaffToday.add(sid);
        const stObj = activeStaff.find((s) => Number(s.id) === sid);
        const sp = staffMap.get(sid) || {
          staff_id: sid,
          staff_name: stObj?.display_name || it.staff_name_snapshot || `Staff #${sid}`,
          branchIds: stObj?.branchIds || [],
          appointment_count: 0,
          booked_minutes: 0,
          revenue_minor: 0,
        };
        sp.appointment_count += 1;
        sp.booked_minutes += mins;
        sp.revenue_minor += Number(it.line_total_minor || 0);
        staffMap.set(sid, sp);
      }

      const assignedResIds = new Set();
      if (it.resource_id) assignedResIds.add(Number(it.resource_id));
      for (const ra of it.resources || []) {
        if (ra.resource_id) assignedResIds.add(Number(ra.resource_id));
      }
      for (const rid of assignedResIds) {
        if (startKey === todayStr && !CLOSED_EXCLUDED.has(b.status)) bookedResourcesToday.add(rid);
        const rObj = activeResources.find((r) => Number(r.id) === rid);
        const rp = resMap.get(rid) || {
          resource_id: rid,
          resource_name: rObj?.name || it.resource_name_snapshot || `Resource #${rid}`,
          category: rObj?.category || 'resource',
          branch_id: rObj?.branch_id || b.branch_id,
          usage_count: 0,
          booked_minutes: 0,
        };
        rp.usage_count += 1;
        rp.booked_minutes += mins;
        resMap.set(rid, rp);
      }
    }
  }

  const currencies = [...currencyMap.keys()];
  const hasMixedCurrencies = currencies.length > 1;
  const primaryCurrency = currencies.length === 1 ? currencies[0] : currencies.length === 0 ? 'USD' : null;
  const summary = makeBucket(primaryCurrency);

  for (const b of bookings) {
    summary.totalBookings += 1;
    if (ACTIVE_BOOKING_STATUSES.has(b.status)) summary.confirmedBookings += 1;
    if (PENDING_STATUSES.has(b.status)) summary.pendingApprovals += 1;
    if (b.status === 'completed') summary.completedBookings += 1;
    if (b.status === 'cancelled') summary.cancelledBookings += 1;
    if (b.status === 'no_show') summary.noShowBookings += 1;
    if (!hasMixedCurrencies) {
      const total = Number(b.total_minor || 0);
      const paid = Number(b.paid_minor || 0);
      const refunded = Number(b.refunded_minor || 0);
      const waived = Number(b.waived_fee_minor || 0);
      const depositReq = Number(b.deposit_required_minor || b.deposit_minor || 0);
      if (RECOGNIZED_STATUSES.has(b.status)) summary.recognizedRevenueMinor += total;
      summary.collectedPaymentMinor += paid;
      summary.depositsCollectedMinor += depositReq > 0 && paid > 0 ? Math.min(paid, depositReq) : 0;
      summary.refundedMinor += refunded;
      summary.waivedFeeMinor += waived;
      if (!CLOSED_EXCLUDED.has(b.status)) {
        summary.taxMinor += Number(b.tax_minor || 0);
        summary.feeMinor += Number(b.fee_minor || 0);
        summary.discountMinor += Number(b.discount_minor || 0);
        summary.outstandingDueMinor += Math.max(0, total - paid - waived);
      }
    }
  }
  summary.netCollectionsMinor = Math.max(0, summary.collectedPaymentMinor - summary.refundedMinor);
  summary.todayBookings = todayBookings;
  summary.todayArrivals = todayArrivals;
  summary.todayDepartures = todayDepartures;
  summary.activeRentals = activeRentals;
  summary.overdueReturns = overdueReturns;
  summary.walkIns = walkIns;
  summary.unassignedCount = unassignedCount;
  summary.unpaidCount = unpaidCount;
  summary.activeCustomers = customerSet.size;
  summary.activeStaffCount = activeStaff.length;
  summary.availableStaffCount = Math.max(0, activeStaff.length - bookedStaffToday.size);
  summary.activeResourceCount = activeResources.length;
  summary.bookedResourcesToday = bookedResourcesToday.size;
  summary.resourceUtilizationPct = activeResources.length > 0
    ? Math.min(100, Math.round((bookedResourcesToday.size / activeResources.length) * 100))
    : 0;
  summary.occupancyRatePct = summary.resourceUtilizationPct;
  summary.noShowRatePct = summary.totalBookings > 0
    ? Number(((summary.noShowBookings / summary.totalBookings) * 100).toFixed(1))
    : 0;
  summary.fulfillmentRatePct = summary.totalBookings > 0
    ? Math.round(((summary.confirmedBookings + summary.completedBookings) / summary.totalBookings) * 100)
    : 0;
  summary.totalBookedMinutes = totalBookedMinutes;

  const byBranch = [...branchMetricMap.values()].filter((row, _idx, arr) => {
    const hasBooked = arr.some((x) => x.branchId === row.branchId && x.totalBookings > 0);
    return row.totalBookings > 0 || !hasBooked;
  });

  // Include zero-booking active staff & resources so drill-down matches summary counts
  const staffPerformance = activeStaff.map((s) => {
    const perf = staffMap.get(Number(s.id));
    return {
      staff_id: s.id,
      staff_name: s.display_name || s.name || `Staff #${s.id}`,
      title: s.title || null,
      branchIds: s.branchIds || [],
      isBookedToday: bookedStaffToday.has(Number(s.id)),
      appointment_count: perf?.appointment_count || 0,
      booked_minutes: perf?.booked_minutes || 0,
      revenue_minor: perf?.revenue_minor || 0,
    };
  }).sort((a, b) => b.appointment_count - a.appointment_count || a.staff_name.localeCompare(b.staff_name));

  const resourceUtilization = activeResources.map((r) => {
    const perf = resMap.get(Number(r.id));
    return {
      resource_id: r.id,
      resource_name: r.name || `Resource #${r.id}`,
      category: r.category || 'resource',
      branch_id: r.branch_id,
      capacity: Number(r.capacity || 1),
      isBookedToday: bookedResourcesToday.has(Number(r.id)),
      usage_count: perf?.usage_count || 0,
      booked_minutes: perf?.booked_minutes || 0,
    };
  }).sort((a, b) => b.usage_count - a.usage_count || a.resource_name.localeCompare(b.resource_name));

  return {
    summary,
    currencies,
    hasMixedCurrencies,
    byCurrency: [...currencyMap.values()],
    byBranch,
    statusDistribution: [...statusMap.entries()]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count),
    trends: [...trendMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    servicePopularity: [...svcMap.values()].sort((a, b) => b.booking_count - a.booking_count),
    staffPerformance,
    resourceUtilization,
    sourceBreakdown: [...sourceMap.values()].sort((a, b) => b.count - a.count),
  };
}

function buildIndustryWidgets(presetKey, features) {
  const profile = INDUSTRY_DASHBOARD_PROFILES[presetKey] || DEFAULT_DASHBOARD_PROFILE;
  return {
    eyebrow: profile.eyebrow,
    primaryKpis: profile.primaryKpis.filter((k) => isFeatureEnabled(features, k.requiresFeature)),
    secondaryKpis: profile.secondaryKpis.filter((k) => isFeatureEnabled(features, k.requiresFeature)),
  };
}

function paginate(items, page = 1, limit = 15) {
  const p = Math.max(1, Number(page) || 1);
  const lim = Math.min(100, Math.max(1, Number(limit) || 15));
  const total = items.length;
  const start = (p - 1) * lim;
  const slice = items.slice(start, start + lim);
  return {
    items: slice,
    total,
    page: p,
    limit: lim,
    hasMore: start + slice.length < total,
  };
}

export function createDashboardService({ repos }) {
  async function loadScopedContext(tenantId, rawFilters = {}, presetKey = null) {
    const bounds = resolveDatePresetBounds(rawFilters.datePreset, rawFilters.fromDate, rawFilters.toDate);
    const filters = {
      branchId: rawFilters.branchId ? Number(rawFilters.branchId) : null,
      branchIds: Array.isArray(rawFilters.branchIds) && rawFilters.branchIds.length > 0
        ? rawFilters.branchIds.map(Number).filter(Boolean)
        : null,
      categoryId: rawFilters.categoryId ? Number(rawFilters.categoryId) : null,
      serviceId: rawFilters.serviceId ? Number(rawFilters.serviceId) : null,
      staffId: rawFilters.staffId ? Number(rawFilters.staffId) : null,
      resourceId: rawFilters.resourceId ? Number(rawFilters.resourceId) : null,
      bookingSource: rawFilters.bookingSource || null,
      fromDate: bounds.fromDate,
      toDate: bounds.toDate,
      datePreset: rawFilters.datePreset || 'all',
    };

    const allowedSet = filters.branchIds ? new Set(filters.branchIds) : null;

    const [
      bookingsRes,
      branchesAll,
      staffAll,
      resourcesAll,
      servicesAll,
      blocksAll,
      paymentsAll,
      refundsAll,
      waitlistAll,
      packagesAll,
      groupSessionsAll,
      customerMembershipsAll,
      activeHoldsRaw,
    ] = await Promise.all([
      repos.booking.listBookings(tenantId, {
        branchId: filters.branchId || undefined,
        branchIds: filters.branchIds || undefined,
        bookingSource: filters.bookingSource || undefined,
        staffId: filters.staffId || undefined,
        resourceId: filters.resourceId || undefined,
        fromDate: filters.fromDate || undefined,
        toDate: filters.toDate || undefined,
        presetKey: presetKey || undefined,
        page: 1,
        limit: 500,
      }).catch(() => ({ items: [] })),
      repos.branch.listBranches(tenantId, { includeInactive: true }).catch(() => []),
      repos.staff.listStaff(tenantId, { includeInactive: false, presetKey: presetKey || undefined }).catch(() => []),
      repos.resource.listResources(tenantId, { presetKey: presetKey || undefined }).catch(() => []),
      repos.catalog.listServices(tenantId, { includeInactive: true, presetKey: presetKey || undefined }).catch(() => []),
      repos.resource.listBlocks(tenantId, { branchId: filters.branchId || null }).catch(() => []),
      repos.payments?.listAll ? repos.payments.listAll(tenantId, { branchId: filters.branchId || null, limit: 250 }).catch(() => []) : Promise.resolve([]),
      repos.payments?.listRefundRecords ? repos.payments.listRefundRecords(tenantId, { branchId: filters.branchId || null, limit: 250 }).catch(() => []) : Promise.resolve([]),
      repos.waitlist?.listEntries ? repos.waitlist.listEntries(tenantId, { branchId: filters.branchId || null }).catch(() => []) : Promise.resolve([]),
      repos.packages?.listPackages ? repos.packages.listPackages(tenantId, { includeInactive: false }).catch(() => []) : Promise.resolve([]),
      repos.groups?.listSessions ? repos.groups.listSessions(tenantId, { branchId: filters.branchId || null }).catch(() => []) : Promise.resolve([]),
      repos.memberships?.listCustomerMemberships ? repos.memberships.listCustomerMemberships(tenantId, {}).catch(() => []) : Promise.resolve([]),
      repos.booking?.listActiveHolds
        ? repos.booking.listActiveHolds({
            tenantId,
            branchId: filters.branchId || null,
            branchIds: filters.branchIds || null,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const visibleBranches = (branchesAll || []).filter((br) => {
      const id = Number(br.id);
      if (filters.branchId && id !== filters.branchId) return false;
      if (allowedSet && !allowedSet.has(id)) return false;
      return true;
    });
    const branchMap = new Map(visibleBranches.map((br) => [Number(br.id), br]));

    const servicePresetMap = buildServicePresetMap(servicesAll || []);
    const serviceCategoryMap = new Map(
      (servicesAll || []).map((s) => [Number(s.id), Number(s.category_id || 0)])
    );

    const activeStaff = (staffAll || []).filter((s) => {
      if (s.is_active === false || s.is_active === 0 || s.status === 'inactive') return false;
      const sBranches = (s.branchIds || []).map(Number);
      if (filters.branchId) return sBranches.includes(filters.branchId);
      if (allowedSet) return sBranches.some((id) => allowedSet.has(id));
      return true;
    });

    const activeResources = (resourcesAll || []).filter((r) => {
      if (r.status === 'inactive' || r.status === 'archived' || r.is_active === false) return false;
      const rBr = Number(r.branch_id || 0);
      if (filters.branchId && rBr !== filters.branchId) return false;
      if (allowedSet && !allowedSet.has(rBr)) return false;
      return true;
    });

    const presetScopedBookings = (bookingsRes?.items || []).filter((b) =>
      matchesBookingPresetScope(b, presetKey, { servicePresetMap })
    );
    const filteredBookings = filterAllowedBookings(presetScopedBookings, filters, serviceCategoryMap);
    const allowedBookingIds = new Set(filteredBookings.map((b) => Number(b.id)));
    const bookingById = new Map(filteredBookings.map((b) => [Number(b.id), b]));

    const scopedPayments = (paymentsAll || []).filter((p) => {
      if (p.booking_id && bookingById.has(Number(p.booking_id))) return true;
      const pBr = Number(p.branch_id || 0);
      if (filters.branchId && pBr && pBr !== filters.branchId) return false;
      if (allowedSet && pBr && !allowedSet.has(pBr)) return false;
      return allowedBookingIds.size === 0 ? false : allowedBookingIds.has(Number(p.booking_id));
    });

    const scopedRefunds = (refundsAll || []).filter((r) => {
      if (r.booking_id && bookingById.has(Number(r.booking_id))) return true;
      const rBr = Number(r.branch_id || 0);
      if (filters.branchId && rBr && rBr !== filters.branchId) return false;
      if (allowedSet && rBr && !allowedSet.has(rBr)) return false;
      return allowedBookingIds.size === 0 ? false : allowedBookingIds.has(Number(r.booking_id));
    });

    const scopedBlocks = (blocksAll || []).filter((bl) => {
      const blBr = Number(bl.branch_id || 0);
      if (filters.branchId && blBr && blBr !== filters.branchId) return false;
      if (allowedSet && blBr && !allowedSet.has(blBr)) return false;
      return true;
    });

    const scopedWaitlist = (waitlistAll || []).filter((w) => {
      if (w.status === 'booked' || w.status === 'cancelled' || w.status === 'expired') return false;
      const wBr = Number(w.branch_id || 0);
      if (filters.branchId && wBr && wBr !== filters.branchId) return false;
      if (allowedSet && wBr && !allowedSet.has(wBr)) return false;
      return matchesRelatedRecordPresetScope(w, presetKey, { servicePresetMap });
    });

    const scopedPackages = (packagesAll || []).filter((p) =>
      matchesRelatedRecordPresetScope(p, presetKey, { servicePresetMap })
    );

    const scopedSessions = (groupSessionsAll || []).filter((gs) => {
      if (gs.status === 'cancelled') return false;
      const gBr = Number(gs.branch_id || 0);
      if (filters.branchId && gBr && gBr !== filters.branchId) return false;
      if (allowedSet && gBr && !allowedSet.has(gBr)) return false;
      return matchesRelatedRecordPresetScope(gs, presetKey, { servicePresetMap });
    });

    const activeHolds = (activeHoldsRaw || []).filter((h) => {
      if (h.status && h.status !== 'active') return false;
      const hBr = Number(h.branch_id || 0);
      if (filters.branchId && hBr !== filters.branchId) return false;
      if (allowedSet && !allowedSet.has(hBr)) return false;
      if (!matchesRelatedRecordPresetScope(h, presetKey, { servicePresetMap })) return false;
      return mysqlUtcMs(h.expires_at) > Date.now();
    });

    const activeMemberships = (customerMembershipsAll || []).filter((m) => m.status === 'active' || !m.status);

    return {
      filters,
      branchMap,
      visibleBranches,
      bookings: filteredBookings,
      bookingById,
      activeStaff,
      activeResources,
      servicesAll: servicesAll || [],
      payments: scopedPayments,
      refunds: scopedRefunds,
      blocks: scopedBlocks,
      waitlist: scopedWaitlist,
      packages: scopedPackages,
      groupSessions: scopedSessions,
      activeMemberships,
      activeHolds,
    };
  }

  async function getOverview(tenantId, { filters = {}, presetKey = 'multi-domain', features = {} } = {}) {
    const ctx = await loadScopedContext(tenantId, filters, presetKey);
    const analytics = summarizeBookings(ctx.bookings, ctx.activeStaff, ctx.activeResources, ctx.branchMap);

    // Augment with optional module KPIs respecting feature flags
    const waitlistEnabled = isFeatureEnabled(features, 'waiting-list');
    const approvalsEnabled = isFeatureEnabled(features, 'approval-bookings');
    const groupEnabled = isFeatureEnabled(features, 'group-bookings');
    const packageEnabled = isFeatureEnabled(features, 'package-booking');

    const totalSeats = ctx.groupSessions.reduce((s, gs) => s + Number(gs.max_capacity || 0), 0);
    const bookedSeats = ctx.groupSessions.reduce((s, gs) => s + Number(gs.booked_seats || 0), 0);
    const classCapacityPct = totalSeats > 0 ? Math.min(100, Math.round((bookedSeats / totalSeats) * 100)) : 0;

    analytics.summary.waitlistCount = waitlistEnabled ? ctx.waitlist.length : 0;
    analytics.summary.activePackages = packageEnabled ? ctx.packages.length : 0;
    analytics.summary.activeMemberships = ctx.activeMemberships.length;
    analytics.summary.classCapacityPct = groupEnabled ? classCapacityPct : 0;
    analytics.summary.expiringHoldsCount = ctx.activeHolds.length;

    const todayStr = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now();

    const todaySchedule = ctx.bookings
      .filter((b) => isoDateKey(b.start_at) === todayStr && !CLOSED_EXCLUDED.has(b.status))
      .sort((a, b) => new Date(a.start_at) - new Date(b.start_at))
      .slice(0, 6);

    const upcomingBookings = ctx.bookings
      .filter((b) => b.start_at && new Date(b.start_at).getTime() >= nowMs && !CLOSED_EXCLUDED.has(b.status))
      .sort((a, b) => new Date(a.start_at) - new Date(b.start_at))
      .slice(0, 6);

    const pendingApprovals = approvalsEnabled
      ? ctx.bookings.filter((b) => PENDING_STATUSES.has(b.status)).slice(0, 5)
      : [];

    const unpaidBookings = ctx.bookings
      .filter((b) => !CLOSED_EXCLUDED.has(b.status) && Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0) > 0)
      .slice(0, 5);

    const unassignedAppointments = ctx.bookings
      .filter((b) => {
        if (CLOSED_EXCLUDED.has(b.status) || b.status === 'completed') return false;
        const items = b.items || b._items || [];
        return ctx.activeStaff.length > 0 && items.some((i) => !i.staff_id && !i.resource_id && !(i.resources || []).length);
      })
      .slice(0, 5);

    const upcomingBlocks = ctx.blocks
      .filter((bl) => !bl.end_at || new Date(bl.end_at).getTime() >= nowMs)
      .slice(0, 5);

    const recentPayments = ctx.payments
      .slice()
      .sort((a, b) => new Date(b.paid_at || b.created_at || 0) - new Date(a.paid_at || a.created_at || 0))
      .slice(0, 6);

    const recentActivity = [
      ...ctx.bookings.slice(0, 8).map((b) => ({
        id: `bkg_${b.id}`,
        type: 'booking',
        title: `${b.reference_code} · ${b.customer_first_name || 'Guest'} ${b.customer_last_name || ''}`.trim(),
        subtitle: `${b.status} · ${(b.items || []).map((i) => i.service_name_snapshot).join(', ') || 'Booking'}`,
        branchId: b.branch_id,
        branchName: ctx.branchMap.get(Number(b.branch_id))?.name || null,
        timestamp: b.updated_at || b.created_at || b.start_at,
        bookingId: b.id,
      })),
      ...ctx.payments.slice(0, 4).map((p) => ({
        id: `pay_${p.id}`,
        type: 'payment',
        title: `Payment recorded · ${p.method || 'manual'}`,
        subtitle: `Booking #${p.booking_id}`,
        branchId: p.branch_id || ctx.bookingById.get(Number(p.booking_id))?.branch_id || null,
        branchName: ctx.branchMap.get(Number(p.branch_id || ctx.bookingById.get(Number(p.booking_id))?.branch_id))?.name || null,
        amountMinor: Number(p.amount_minor || 0),
        currency: p.currency || 'USD',
        timestamp: p.paid_at || p.created_at,
        bookingId: p.booking_id,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
      .slice(0, 8);

    const actionCenter = {
      totalAttentionCount:
        (approvalsEnabled ? ctx.bookings.filter((b) => PENDING_STATUSES.has(b.status)).length : 0) +
        analytics.summary.unpaidCount +
        ctx.activeHolds.length +
        analytics.summary.unassignedCount +
        upcomingBlocks.length +
        (waitlistEnabled ? ctx.waitlist.length : 0) +
        ctx.refunds.length,
      pendingApprovals: {
        enabled: approvalsEnabled,
        count: approvalsEnabled ? ctx.bookings.filter((b) => PENDING_STATUSES.has(b.status)).length : 0,
        items: pendingApprovals,
      },
      unpaidBookings: {
        enabled: true,
        count: analytics.summary.unpaidCount,
        items: unpaidBookings,
      },
      expiringHolds: {
        enabled: true,
        count: ctx.activeHolds.length,
        items: ctx.activeHolds.slice(0, 5),
      },
      unassignedAppointments: {
        enabled: ctx.activeStaff.length > 0,
        count: analytics.summary.unassignedCount,
        items: unassignedAppointments,
      },
      maintenanceAlerts: {
        enabled: true,
        count: upcomingBlocks.length,
        items: upcomingBlocks,
      },
      waitlistRequests: {
        enabled: waitlistEnabled,
        count: waitlistEnabled ? ctx.waitlist.length : 0,
        items: waitlistEnabled ? ctx.waitlist.slice(0, 5) : [],
      },
      recentRefunds: {
        enabled: true,
        count: ctx.refunds.length,
        items: ctx.refunds.slice(0, 5),
      },
    };

    const industryWidgets = buildIndustryWidgets(presetKey, features);

    return {
      presetKey,
      filters: ctx.filters,
      industryWidgets,
      ...analytics,
      todaySchedule,
      upcomingBookings,
      recentPayments,
      recentActivity,
      actionCenter,
      generatedAt: new Date().toISOString(),
    };
  }

  async function getDrilldown(tenantId, {
    type = 'bookings',
    page = 1,
    limit = 15,
    status = null,
    date = null,
    filters = {},
    features = {},
    presetKey = null,
  } = {}) {
    if (type === 'waitlist' && !isFeatureEnabled(features, 'waiting-list')) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Waiting list feature is disabled.');
    }
    if (type === 'pending_approvals' && !isFeatureEnabled(features, 'approval-bookings')) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Approval bookings feature is disabled.');
    }
    if (type === 'group_sessions' && !isFeatureEnabled(features, 'group-bookings')) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Group bookings feature is disabled.');
    }
    if (type === 'packages' && !isFeatureEnabled(features, 'package-booking')) {
      throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Package bookings feature is disabled.');
    }

    const ctx = await loadScopedContext(tenantId, filters, presetKey);
    const todayStr = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now();
    const withBranch = (b) => ({
      ...b,
      branch_name: ctx.branchMap.get(Number(b.branch_id))?.name || null,
    });

    const baseBookingFilters = {
      status: status || '',
      bookingSource: ctx.filters.bookingSource || '',
      paymentStatus: '',
      search: '',
    };

    let title = 'Records';
    let itemKind = 'bookings';
    let viewAllTarget = { tab: 'bookings', filters: baseBookingFilters };
    let rows = [];
    let summary = {};

    const sliceByStatus = (predicate, heading, targetFilters = {}) => {
      title = heading;
      itemKind = 'bookings';
      rows = ctx.bookings.filter(predicate).map(withBranch);
      viewAllTarget = { tab: 'bookings', filters: { ...baseBookingFilters, ...targetFilters } };
    };

    switch (type) {
      case 'bookings':
        sliceByStatus(
          (b) => (!status || b.status === status) && (!date || isoDateKey(b.start_at) === date),
          status ? `Bookings · ${status.replace(/_/g, ' ')}` : date ? `Bookings on ${date}` : 'All Bookings',
          status ? { status } : {}
        );
        break;
      case 'today_bookings':
        sliceByStatus(
          (b) => isoDateKey(b.start_at) === todayStr && !CLOSED_EXCLUDED.has(b.status),
          "Today's Bookings"
        );
        break;
      case 'confirmed':
        sliceByStatus((b) => ACTIVE_BOOKING_STATUSES.has(b.status), 'Confirmed & Active Bookings', { status: 'confirmed' });
        break;
      case 'pending_approvals':
        sliceByStatus((b) => PENDING_STATUSES.has(b.status), 'Pending Approvals', { status: 'pending_approval' });
        break;
      case 'completed':
        sliceByStatus((b) => b.status === 'completed', 'Completed Bookings', { status: 'completed' });
        break;
      case 'cancelled':
        sliceByStatus((b) => b.status === 'cancelled', 'Cancelled Bookings', { status: 'cancelled' });
        break;
      case 'no_show':
        sliceByStatus((b) => b.status === 'no_show', 'No-Show Bookings', { status: 'no_show' });
        break;
      case 'arrivals_today':
        sliceByStatus(
          (b) => (b.checkin_date ? String(b.checkin_date).slice(0, 10) : isoDateKey(b.start_at)) === todayStr && !CLOSED_EXCLUDED.has(b.status),
          "Today's Arrivals / Pickups"
        );
        break;
      case 'departures_today':
        sliceByStatus(
          (b) => (b.checkout_date ? String(b.checkout_date).slice(0, 10) : isoDateKey(b.end_at)) === todayStr && !CLOSED_EXCLUDED.has(b.status),
          "Today's Departures / Returns"
        );
        break;
      case 'active_rentals':
        sliceByStatus((b) => ACTIVE_BOOKING_STATUSES.has(b.status), 'Active Rentals');
        break;
      case 'overdue_returns':
        sliceByStatus(
          (b) => ['confirmed', 'checked_in', 'in_progress'].includes(b.status) && b.end_at && new Date(b.end_at).getTime() < nowMs,
          'Overdue Returns'
        );
        break;
      case 'walk_ins':
        sliceByStatus((b) => b.booking_source === 'walk_in', 'Walk-In Queue', { bookingSource: 'walk_in' });
        break;
      case 'unassigned':
        sliceByStatus(
          (b) => !CLOSED_EXCLUDED.has(b.status) && b.status !== 'completed' && (b.items || b._items || []).some((i) => !i.staff_id && !i.resource_id && !(i.resources || []).length),
          'Unassigned Appointments'
        );
        break;
      case 'dues':
        title = 'Outstanding Balances';
        itemKind = 'dues';
        rows = ctx.bookings
          .filter((b) => !CLOSED_EXCLUDED.has(b.status) && Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0) > 0)
          .map((b) => ({
            ...withBranch(b),
            due_minor: Math.max(0, Number(b.total_minor || 0) - Number(b.paid_minor || 0) - Number(b.waived_fee_minor || 0)),
          }));
        viewAllTarget = { tab: 'dues', filters: {} };
        break;
      case 'payments':
      case 'branch_transactions':
        title = ctx.filters.branchId
          ? `Transactions · ${ctx.branchMap.get(ctx.filters.branchId)?.name || 'Branch'}`
          : date
            ? `Collected Revenue on ${date}`
            : 'Collected Payments & Transactions';
        itemKind = 'payments';
        rows = ctx.payments
          .filter((p) => !date || isoDateKey(p.paid_at || p.created_at) === date)
          .map((p) => {
            const bk = ctx.bookingById.get(Number(p.booking_id));
            return {
              ...p,
              reference_code: bk?.reference_code || `#${p.booking_id}`,
              customer_name: bk ? `${bk.customer_first_name || ''} ${bk.customer_last_name || ''}`.trim() : '—',
              branch_name: ctx.branchMap.get(Number(p.branch_id || bk?.branch_id))?.name || null,
            };
          });
        // Fall back to paid bookings if dev ledger has paid_minor without payment rows
        if (rows.length === 0) {
          const paidBookings = ctx.bookings
            .filter((b) => Number(b.paid_minor || 0) > 0 && (!date || isoDateKey(b.start_at) === date))
            .map((b) => ({
              id: `bpay_${b.id}`,
              booking_id: b.id,
              reference_code: b.reference_code,
              customer_name: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
              branch_name: ctx.branchMap.get(Number(b.branch_id))?.name || null,
              amount_minor: Number(b.paid_minor || 0),
              currency: b.currency || 'USD',
              method: b.payment_method || 'manual',
              status: b.payment_status || 'paid',
              paid_at: b.updated_at || b.start_at,
            }));
          rows = paidBookings;
        }
        viewAllTarget = { tab: 'payments', filters: {} };
        break;
      case 'deposits':
        title = 'Deposits Collected';
        itemKind = 'bookings';
        rows = ctx.bookings
          .filter((b) => Number(b.deposit_required_minor || b.deposit_minor || 0) > 0 && Number(b.paid_minor || 0) > 0)
          .map((b) => ({
            ...withBranch(b),
            deposit_collected_minor: Math.min(Number(b.paid_minor || 0), Number(b.deposit_required_minor || b.deposit_minor || 0)),
          }));
        viewAllTarget = { tab: 'payments', filters: {} };
        break;
      case 'refunds':
        title = 'Refund Records';
        itemKind = 'refunds';
        rows = ctx.refunds.map((r) => {
          const bk = ctx.bookingById.get(Number(r.booking_id));
          return {
            ...r,
            reference_code: bk?.reference_code || `#${r.booking_id}`,
            customer_name: bk ? `${bk.customer_first_name || ''} ${bk.customer_last_name || ''}`.trim() : '—',
            branch_name: ctx.branchMap.get(Number(r.branch_id || bk?.branch_id))?.name || null,
          };
        });
        if (rows.length === 0) {
          rows = ctx.bookings
            .filter((b) => Number(b.refunded_minor || 0) > 0)
            .map((b) => ({
              id: `bref_${b.id}`,
              booking_id: b.id,
              reference_code: b.reference_code,
              customer_name: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
              branch_name: ctx.branchMap.get(Number(b.branch_id))?.name || null,
              amount_minor: Number(b.refunded_minor || 0),
              currency: b.currency || 'USD',
              reason: 'Refund recorded on booking',
              created_at: b.updated_at || b.start_at,
            }));
        }
        viewAllTarget = { tab: 'payments', filters: {} };
        break;
      case 'customers': {
        title = 'Active Customers';
        itemKind = 'customers';
        const cmap = new Map();
        for (const b of ctx.bookings) {
          const key = (b.customer_email || b.customer_phone || b.external_customer_id || `bk_${b.id}`).toLowerCase();
          const cur = cmap.get(key) || {
            key,
            fullName: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim() || 'Guest',
            email: b.customer_email || '',
            phone: b.customer_phone || '',
            visits: 0,
            totalSpentMinor: 0,
            currency: b.currency || 'USD',
            lastBookingAt: b.start_at,
          };
          cur.visits += 1;
          if (!CLOSED_EXCLUDED.has(b.status)) cur.totalSpentMinor += Number(b.total_minor || 0);
          if (b.start_at && new Date(b.start_at) > new Date(cur.lastBookingAt || 0)) cur.lastBookingAt = b.start_at;
          cmap.set(key, cur);
        }
        rows = [...cmap.values()].sort((a, b) => b.visits - a.visits);
        viewAllTarget = { tab: 'customers', filters: {} };
        break;
      }
      case 'staff': {
        title = 'Professionals & Availability';
        itemKind = 'staff';
        const todayBooked = new Set();
        const statsByStaff = new Map();
        for (const b of ctx.bookings) {
          const isToday = isoDateKey(b.start_at) === todayStr && !CLOSED_EXCLUDED.has(b.status);
          for (const it of b.items || b._items || []) {
            if (!it.staff_id || it.status === 'cancelled') continue;
            const sid = Number(it.staff_id);
            if (isToday) todayBooked.add(sid);
            const cur = statsByStaff.get(sid) || { appointments: 0, minutes: 0 };
            cur.appointments += 1;
            cur.minutes += Number(it.duration_minutes || 0);
            statsByStaff.set(sid, cur);
          }
        }
        rows = ctx.activeStaff.map((s) => ({
          id: s.id,
          display_name: s.display_name || s.name,
          title: s.title || '',
          branchNames: (s.branchIds || []).map((id) => ctx.branchMap.get(Number(id))?.name || `#${id}`),
          isAvailableToday: !todayBooked.has(Number(s.id)),
          appointments: statsByStaff.get(Number(s.id))?.appointments || 0,
          bookedMinutes: statsByStaff.get(Number(s.id))?.minutes || 0,
        }));
        viewAllTarget = { tab: 'staff', filters: {} };
        break;
      }
      case 'resources': {
        title = 'Resources & Utilization';
        itemKind = 'resources';
        const resStats = new Map();
        for (const b of ctx.bookings) {
          for (const it of b.items || b._items || []) {
            if (it.status === 'cancelled') continue;
            const rids = new Set();
            if (it.resource_id) rids.add(Number(it.resource_id));
            for (const ra of it.resources || []) if (ra.resource_id) rids.add(Number(ra.resource_id));
            for (const rid of rids) {
              const cur = resStats.get(rid) || { count: 0, minutes: 0 };
              cur.count += 1;
              cur.minutes += Number(it.duration_minutes || 0);
              resStats.set(rid, cur);
            }
          }
        }
        rows = ctx.activeResources.map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category || 'resource',
          capacity: Number(r.capacity || 1),
          branch_name: ctx.branchMap.get(Number(r.branch_id))?.name || null,
          usage_count: resStats.get(Number(r.id))?.count || 0,
          booked_minutes: resStats.get(Number(r.id))?.minutes || 0,
        }));
        viewAllTarget = { tab: 'resources', filters: {} };
        break;
      }
      case 'waitlist':
        title = 'Waiting List Requests';
        itemKind = 'waitlist';
        rows = ctx.waitlist.map((w) => ({
          ...w,
          branch_name: ctx.branchMap.get(Number(w.branch_id))?.name || null,
        }));
        viewAllTarget = { tab: 'waitlist_coupons', filters: {} };
        break;
      case 'memberships':
        title = 'Active Memberships';
        itemKind = 'memberships';
        rows = ctx.activeMemberships;
        viewAllTarget = { tab: 'memberships', filters: {} };
        break;
      case 'group_sessions':
        title = 'Scheduled Classes & Sessions';
        itemKind = 'group_sessions';
        rows = ctx.groupSessions.map((gs) => ({
          ...gs,
          branch_name: ctx.branchMap.get(Number(gs.branch_id))?.name || null,
        }));
        viewAllTarget = { tab: 'classes_packages', filters: {} };
        break;
      case 'packages':
        title = 'Active Packages & Bundles';
        itemKind = 'packages';
        rows = ctx.packages;
        viewAllTarget = { tab: 'classes_packages', filters: {} };
        break;
      case 'holds':
        title = 'Active / Expiring Holds';
        itemKind = 'holds';
        rows = ctx.activeHolds.map((h) => ({
          ...h,
          branch_name: ctx.branchMap.get(Number(h.branch_id))?.name || null,
        }));
        viewAllTarget = { tab: 'calendar', filters: {} };
        break;
      case 'blocks':
        title = 'Maintenance & Availability Blocks';
        itemKind = 'blocks';
        rows = ctx.blocks.map((bl) => ({
          ...bl,
          branch_name: ctx.branchMap.get(Number(bl.branch_id))?.name || null,
        }));
        viewAllTarget = { tab: 'resources', filters: {} };
        break;
      default:
        sliceByStatus(() => true, 'Bookings');
    }

    // Compute honest summary totals (separated by currency if mixed)
    const currencies = [...new Set(rows.map((r) => r.currency).filter(Boolean))];
    const hasMixedCurrencies = currencies.length > 1;
    let totalAmountMinor = 0;
    if (!hasMixedCurrencies) {
      if (itemKind === 'dues') totalAmountMinor = rows.reduce((s, r) => s + Number(r.due_minor || 0), 0);
      else if (itemKind === 'payments' || itemKind === 'refunds') totalAmountMinor = rows.reduce((s, r) => s + Number(r.amount_minor || 0), 0);
      else if (itemKind === 'bookings') totalAmountMinor = rows.reduce((s, r) => s + Number(r.total_minor || 0), 0);
    }

    summary = {
      count: rows.length,
      currency: currencies.length === 1 ? currencies[0] : 'USD',
      hasMixedCurrencies,
      currencies,
      totalAmountMinor,
    };

    const paged = paginate(rows, page, limit);
    return {
      type,
      itemKind,
      title,
      summary,
      filters: ctx.filters,
      viewAllTarget,
      ...paged,
    };
  }

  return { getOverview, getDrilldown };
}
