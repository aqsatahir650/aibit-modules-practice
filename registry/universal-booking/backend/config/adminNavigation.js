/**
 * Centralized, metadata-driven Admin Navigation & Industry Experience registry.
 * Covers all 16 built-in industry presets plus dynamic derivation for custom presets.
 * Zero separate hardcoded sidebar components are required.
 */

export const ADMIN_SCREEN_CATALOG = {
  dashboard: {
    id: 'dashboard',
    screen: 'dashboard',
    defaultLabel: 'Dashboard',
    defaultIcon: 'LayoutDashboard',
    defaultGroup: 'overview',
    requiredPermissions: ['booking:admin', 'booking:front_desk', 'booking:reports'],
  },
  readiness: {
    id: 'readiness',
    screen: 'readiness',
    defaultLabel: 'Setup Checklist',
    defaultIcon: 'CheckCircle2',
    defaultGroup: 'overview',
    requiredPermissions: ['booking:admin'],
  },
  pos: {
    id: 'pos',
    screen: 'pos',
    defaultLabel: 'POS Desk',
    defaultIcon: 'Calculator',
    defaultGroup: 'operations',
    requiredFeature: 'walk-in-booking',
    requiredBookingModel: 'walkIn',
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  calendar: {
    id: 'calendar',
    screen: 'calendar',
    defaultLabel: 'Calendar',
    defaultIcon: 'CalendarDays',
    defaultGroup: 'operations',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  bookings: {
    id: 'bookings',
    screen: 'bookings',
    defaultLabel: 'Bookings',
    defaultIcon: 'ClipboardList',
    defaultGroup: 'operations',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  dues: {
    id: 'dues',
    screen: 'dues',
    defaultLabel: 'Outstanding Dues',
    defaultIcon: 'AlertCircle',
    defaultGroup: 'finance',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  customers: {
    id: 'customers',
    screen: 'customers',
    defaultLabel: 'Customers',
    defaultIcon: 'Users',
    defaultGroup: 'customers',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  catalog: {
    id: 'catalog',
    screen: 'catalog',
    defaultLabel: 'Services & Categories',
    defaultIcon: 'Layers',
    defaultGroup: 'inventory',
    requiredFeature: 'service-management',
    requiredPermissions: ['booking:admin'],
  },
  staff: {
    id: 'staff',
    screen: 'staff',
    defaultLabel: 'Staff & Schedules',
    defaultIcon: 'UserCog',
    defaultGroup: 'inventory',
    requiredFeature: 'staff-scheduling',
    requiredBookingModel: 'staffBased',
    requiredPermissions: ['booking:admin'],
  },
  branches: {
    id: 'branches',
    screen: 'branches',
    defaultLabel: 'Locations & Holidays',
    defaultIcon: 'Building2',
    defaultGroup: 'inventory',
    requiredFeature: 'multi-branch',
    requiredPermissions: ['branches:manage'],
  },
  resources: {
    id: 'resources',
    screen: 'resources',
    defaultLabel: 'Resources',
    defaultIcon: 'Boxes',
    defaultGroup: 'inventory',
    requiredFeature: 'resource-management',
    requiredBookingModel: 'resourceBased',
    requiredPermissions: ['booking:admin'],
  },
  classes_packages: {
    id: 'classes_packages',
    screen: 'classes_packages',
    defaultLabel: 'Classes & Packages',
    defaultIcon: 'Package',
    defaultGroup: 'offerings',
    requiredAnyFeature: ['group-bookings', 'package-booking', 'event-ticketing'],
    requiredPermissions: ['booking:admin'],
  },
  memberships: {
    id: 'memberships',
    screen: 'memberships',
    defaultLabel: 'Memberships',
    defaultIcon: 'Award',
    defaultGroup: 'offerings',
    requiredCapability: 'supportsMemberships',
    requiredPermissions: ['booking:admin'],
  },
  waitlist_coupons: {
    id: 'waitlist_coupons',
    screen: 'waitlist_coupons',
    defaultLabel: 'Waitlist & Coupons',
    defaultIcon: 'Tag',
    defaultGroup: 'customers',
    requiredAnyFeature: ['waiting-list', 'booking-discounts'],
    requiredPermissions: ['booking:admin', 'booking:front_desk'],
  },
  pricing_rules: {
    id: 'pricing_rules',
    screen: 'pricing_rules',
    defaultLabel: 'Dynamic Pricing',
    defaultIcon: 'TrendingUp',
    defaultGroup: 'finance',
    requiredFeature: 'booking-discounts',
    requiredPermissions: ['booking:admin'],
  },
  reviews: {
    id: 'reviews',
    screen: 'reviews',
    defaultLabel: 'Reviews',
    defaultIcon: 'Star',
    defaultGroup: 'customers',
    requiredFeature: 'booking-reviews',
    requiredPermissions: ['booking:admin'],
  },
  payments: {
    id: 'payments',
    screen: 'payments',
    defaultLabel: 'Payments & Refunds',
    defaultIcon: 'CreditCard',
    defaultGroup: 'finance',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin'],
  },
  ledger: {
    id: 'ledger',
    screen: 'ledger',
    defaultLabel: 'Financial Ledger',
    defaultIcon: 'BookOpen',
    defaultGroup: 'finance',
    requiredFeature: 'appointment-booking',
    requiredPermissions: ['booking:admin'],
  },
  presets: {
    id: 'presets',
    screen: 'presets',
    defaultLabel: 'Presets & Templates',
    defaultIcon: 'Layers3',
    defaultGroup: 'system',
    requiredFeature: 'industry-presets',
    requiredPermissions: ['rbac:manage'],
  },
  themes: {
    id: 'themes',
    screen: 'themes',
    defaultLabel: 'Branding & Theme',
    defaultIcon: 'Paintbrush',
    defaultGroup: 'system',
    requiredPermissions: ['policies:manage'],
  },
  settings: {
    id: 'settings',
    screen: 'settings',
    defaultLabel: 'Policies & Settings',
    defaultIcon: 'Settings',
    defaultGroup: 'system',
    requiredFeature: 'booking-admin',
    requiredPermissions: ['policies:manage'],
  },
  reports: {
    id: 'reports',
    screen: 'reports',
    defaultLabel: 'Reports & Export',
    defaultIcon: 'BarChart3',
    defaultGroup: 'system',
    requiredFeature: 'booking-reports',
    requiredPermissions: ['reports:view', 'booking:reports'],
  },
};

const GROUP_LABELS_DEFAULT = {
  overview: 'Overview',
  operations: 'Operations',
  inventory: 'Setup & Inventory',
  offerings: 'Plans & Bundles',
  customers: 'Customers & Growth',
  finance: 'Finance & Billing',
  system: 'System',
};

/**
 * Industry-authentic navigation profiles for all 16 built-in presets.
 * Controls sidebar group names, item labels, icons, ordering, dashboard KPIs,
 * default calendar views, booking table columns, and screen-level context.
 */
export const PRESET_ADMIN_PROFILES = {
  'hotel-accommodation': {
    dashboardTitle: 'Hotel Front Desk & Occupancy Overview',
    dashboardSubtitle: 'Live stays, room occupancy, check-ins, check-outs, and property billing.',
    defaultCalendarView: 'by_resource',
    bookingColumns: ['reference', 'customer', 'item', 'dates', 'occupancy', 'status', 'total'],
    primaryActions: [
      { label: 'New Walk-In Stay', tab: 'bookings' },
      { label: 'Room Grid', tab: 'calendar' },
      { label: 'Room Inventory', tab: 'resources' },
    ],
    kpis: [
      { key: 'totalBookings', label: 'Total Reservations' },
      { key: 'arrivalsToday', label: 'Check-Ins Today' },
      { key: 'activeUnits', label: 'Rooms / Suites Inventory' },
      { key: 'recognizedRevenue', label: 'Room Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Front Desk' },
      { id: 'reservations', label: 'Reservations' },
      { id: 'property', label: 'Property & Rooms' },
      { id: 'guests', label: 'Guests & Reviews' },
      { id: 'finance', label: 'Folio & Rates' },
      { id: 'system', label: 'Configuration' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Occupancy Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'reservations', label: 'Room Availability Grid', icon: 'CalendarDays' },
      { id: 'bookings', group: 'reservations', label: 'Stays & Check-In / Out', icon: 'BedDouble' },
      { id: 'pos', group: 'reservations', label: 'Front Desk Check-In', icon: 'KeyRound' },
      { id: 'catalog', group: 'property', label: 'Room Types & Rate Plans', icon: 'Layers' },
      { id: 'resources', group: 'property', label: 'Room Inventory', icon: 'DoorOpen' },
      { id: 'branches', group: 'property', label: 'Properties & Seasons', icon: 'Building2' },
      { id: 'customers', group: 'guests', label: 'Guest Directory', icon: 'Users' },
      { id: 'reviews', group: 'guests', label: 'Guest Reviews', icon: 'Star' },
      { id: 'waitlist_coupons', group: 'guests', label: 'Waitlist & Promo Codes', icon: 'Tag' },
      { id: 'pricing_rules', group: 'finance', label: 'Seasonal & Rate Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Unpaid Folios', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Deposits', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Folio Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Accommodation Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Occupancy Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Room Types & Rate Plans',
      catalogSubtitle: 'Configure room categories, nightly base rates, occupancy capacities, and rate plan add-ons.',
      resourcesTitle: 'Room Inventory & Status',
      resourcesSubtitle: 'Manage physical rooms, suites, villas, capacities, and out-of-service maintenance blocks.',
      bookingsTitle: 'Reservations, Check-Ins & Check-Outs',
      bookingsSubtitle: 'Track guest stays, arrivals, departures, occupancy details, and folio payment status.',
      calendarTitle: 'Room Availability & Stay Grid',
      calendarSubtitle: 'Inspect room occupancy across dates and block rooms for housekeeping or maintenance.',
      customersTitle: 'Guest Directory',
      showCheckInOut: true,
      showOccupancy: true,
    },
  },

  'salon-spa': {
    dashboardTitle: 'Salon & Spa Operations Overview',
    dashboardSubtitle: 'Appointments, stylists, treatment suites, packages, memberships, and POS sales.',
    defaultCalendarView: 'by_staff',
    bookingColumns: ['reference', 'customer', 'item', 'provider', 'status', 'total'],
    primaryActions: [
      { label: 'POS Checkout', tab: 'pos' },
      { label: 'New Appointment', tab: 'bookings' },
      { label: 'Stylist Calendar', tab: 'calendar' },
    ],
    kpis: [
      { key: 'totalBookings', label: 'Total Appointments' },
      { key: 'confirmedBookings', label: 'Confirmed Bookings' },
      { key: 'activeStaff', label: 'Active Stylists' },
      { key: 'recognizedRevenue', label: 'Service Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Overview' },
      { id: 'appointments', label: 'Appointments & Desk' },
      { id: 'salon', label: 'Salon Setup' },
      { id: 'growth', label: 'Packages & Clients' },
      { id: 'finance', label: 'Billing & Ledger' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Salon Overview', icon: 'LayoutDashboard' },
      { id: 'pos', group: 'appointments', label: 'POS Desk', icon: 'Calculator' },
      { id: 'calendar', group: 'appointments', label: 'Stylist Calendar', icon: 'CalendarDays' },
      { id: 'bookings', group: 'appointments', label: 'Appointments', icon: 'ClipboardList' },
      { id: 'catalog', group: 'salon', label: 'Treatments & Categories', icon: 'Scissors' },
      { id: 'staff', group: 'salon', label: 'Professionals & Shifts', icon: 'UserCog' },
      { id: 'resources', group: 'salon', label: 'Chairs & Spa Suites', icon: 'Boxes' },
      { id: 'branches', group: 'salon', label: 'Salon Branches', icon: 'Building2' },
      { id: 'classes_packages', group: 'growth', label: 'Packages & Bundles', icon: 'Package' },
      { id: 'memberships', group: 'growth', label: 'Memberships', icon: 'Award' },
      { id: 'customers', group: 'growth', label: 'Client Profiles', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'growth', label: 'Waitlist & Coupons', icon: 'Tag' },
      { id: 'reviews', group: 'growth', label: 'Client Reviews', icon: 'Star' },
      { id: 'dues', group: 'finance', label: 'Outstanding Dues', icon: 'AlertCircle' },
      { id: 'pricing_rules', group: 'finance', label: 'Dynamic Pricing', icon: 'TrendingUp' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Policies & Settings', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Salon Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Treatments, Services & Categories',
      resourcesTitle: 'Styling Chairs & Treatment Suites',
      bookingsTitle: 'Salon Appointments & Walk-Ins',
      calendarTitle: 'Stylist Schedule Calendar',
      staffTitle: 'Stylists & Shift Schedules',
      customersTitle: 'Client Directory',
    },
  },

  'car-wash-detailing': {
    dashboardTitle: 'Car Wash & Bay Operations',
    dashboardSubtitle: 'Live wash queue, active bays, walk-in tickets, vehicle tiers, and mobile crews.',
    defaultCalendarView: 'by_resource',
    bookingColumns: ['queue', 'reference', 'customer', 'item', 'bay', 'status', 'total'],
    primaryActions: [
      { label: 'Add Walk-In Ticket', tab: 'bookings' },
      { label: 'Bay Schedule', tab: 'calendar' },
      { label: 'Wash Bays', tab: 'resources' },
    ],
    kpis: [
      { key: 'queueCount', label: 'Cars in Queue' },
      { key: 'walkInCount', label: 'Walk-In Tickets' },
      { key: 'activeUnits', label: 'Wash Bays & Vans' },
      { key: 'recognizedRevenue', label: 'Wash Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Station Live' },
      { id: 'queue', label: 'Queue & Tickets' },
      { id: 'station', label: 'Bays & Crew' },
      { id: 'customers', label: 'Customers & Plans' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Station Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'queue', label: 'Wash Queue & Walk-Ins', icon: 'ListOrdered' },
      { id: 'pos', group: 'queue', label: 'Express Walk-In Desk', icon: 'Calculator' },
      { id: 'calendar', group: 'queue', label: 'Bay Time Schedule', icon: 'CalendarDays' },
      { id: 'catalog', group: 'station', label: 'Wash Services & Vehicle Tiers', icon: 'Car' },
      { id: 'resources', group: 'station', label: 'Service Bays & Mobile Vans', icon: 'Warehouse' },
      { id: 'staff', group: 'station', label: 'Wash Crew & Shifts', icon: 'UserCog' },
      { id: 'branches', group: 'station', label: 'Wash Stations', icon: 'Building2' },
      { id: 'classes_packages', group: 'customers', label: 'Wash Passes & Bundles', icon: 'Package' },
      { id: 'memberships', group: 'customers', label: 'Unlimited Wash Plans', icon: 'Award' },
      { id: 'customers', group: 'customers', label: 'Vehicle Owners', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'customers', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'customers', label: 'Customer Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Peak & Tier Pricing', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Unpaid Tickets', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Station Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Bay Utilization Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Wash Packages & Vehicle-Type Tiers',
      resourcesTitle: 'Service Bays, Lanes & Mobile Vans',
      bookingsTitle: 'Wash Queue, Appointments & Walk-Ins',
      calendarTitle: 'Wash Bay Schedule',
      staffTitle: 'Detailers & Wash Crew',
      customersTitle: 'Vehicle Owners Directory',
      showQueue: true,
    },
  },

  'gym-fitness': {
    dashboardTitle: 'Gym & Fitness Club Overview',
    dashboardSubtitle: 'Classes, trainers, session capacity, attendance, memberships, and waitlists.',
    defaultCalendarView: 'week',
    bookingColumns: ['reference', 'customer', 'item', 'provider', 'status', 'total'],
    primaryActions: [
      { label: 'Class Capacity', tab: 'classes_packages' },
      { label: 'Class Calendar', tab: 'calendar' },
      { label: 'Memberships', tab: 'memberships' },
    ],
    kpis: [
      { key: 'totalBookings', label: 'Total Reservations' },
      { key: 'activeClasses', label: 'Active Class Sessions' },
      { key: 'activeStaff', label: 'Trainers & Coaches' },
      { key: 'recognizedRevenue', label: 'Club Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Club Overview' },
      { id: 'classes', label: 'Classes & Training' },
      { id: 'club', label: 'Studios & Trainers' },
      { id: 'members', label: 'Members & Plans' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Club Dashboard', icon: 'LayoutDashboard' },
      { id: 'classes_packages', group: 'classes', label: 'Classes, Capacity & Attendance', icon: 'Dumbbell' },
      { id: 'calendar', group: 'classes', label: 'Class & Studio Schedule', icon: 'CalendarDays' },
      { id: 'bookings', group: 'classes', label: 'Reservations & Check-Ins', icon: 'ClipboardList' },
      { id: 'pos', group: 'classes', label: 'Front Desk Check-In', icon: 'Calculator' },
      { id: 'catalog', group: 'club', label: 'Class Types & Personal Training', icon: 'Layers' },
      { id: 'staff', group: 'club', label: 'Trainers & Coaches', icon: 'UserCog' },
      { id: 'resources', group: 'club', label: 'Studios & Training Zones', icon: 'Boxes' },
      { id: 'branches', group: 'club', label: 'Club Locations', icon: 'Building2' },
      { id: 'memberships', group: 'members', label: 'Gym Memberships', icon: 'Award' },
      { id: 'waitlist_coupons', group: 'members', label: 'Waitlists & Promo Codes', icon: 'Tag' },
      { id: 'customers', group: 'members', label: 'Member Directory', icon: 'Users' },
      { id: 'reviews', group: 'members', label: 'Member Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Peak / Off-Peak Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Outstanding Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Club Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Attendance & Revenue', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Class Programs & Training Sessions',
      resourcesTitle: 'Studios, Zones & Courts',
      bookingsTitle: 'Member Reservations & Check-Ins',
      calendarTitle: 'Class & Trainer Schedule',
      staffTitle: 'Trainers & Coaches',
      customersTitle: 'Member Directory',
      classesTitle: 'Scheduled Classes, Capacity & Attendance',
    },
  },

  'car-vehicle-rental': {
    dashboardTitle: 'Fleet & Vehicle Rental Overview',
    dashboardSubtitle: 'Active rentals, pickup/return schedules, fleet inventory, deposits, and maintenance.',
    defaultCalendarView: 'by_resource',
    bookingColumns: ['reference', 'customer', 'item', 'dates', 'status', 'total'],
    primaryActions: [
      { label: 'New Rental', tab: 'bookings' },
      { label: 'Fleet Availability', tab: 'calendar' },
      { label: 'Manage Fleet', tab: 'resources' },
    ],
    kpis: [
      { key: 'totalBookings', label: 'Total Rentals' },
      { key: 'arrivalsToday', label: 'Pickups Today' },
      { key: 'activeUnits', label: 'Fleet Vehicles' },
      { key: 'recognizedRevenue', label: 'Rental Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Fleet Overview' },
      { id: 'rentals', label: 'Rentals & Handover' },
      { id: 'fleet', label: 'Fleet & Depots' },
      { id: 'drivers', label: 'Renters' },
      { id: 'finance', label: 'Deposits & Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Fleet Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'rentals', label: 'Active Rentals & Pickups', icon: 'Car' },
      { id: 'calendar', group: 'rentals', label: 'Pickup & Return Calendar', icon: 'CalendarDays' },
      { id: 'pos', group: 'rentals', label: 'Counter Rental Desk', icon: 'KeyRound' },
      { id: 'resources', group: 'fleet', label: 'Fleet Inventory & Maintenance', icon: 'Truck' },
      { id: 'catalog', group: 'fleet', label: 'Vehicle Categories & Rates', icon: 'Layers' },
      { id: 'branches', group: 'fleet', label: 'Pickup & Return Depots', icon: 'Building2' },
      { id: 'customers', group: 'drivers', label: 'Renter Directory', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'drivers', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'drivers', label: 'Renter Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Seasonal Rate Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Pending Deposits & Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Deposits, Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Rental Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Rental & Deposit Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Fleet Utilization Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Vehicle Categories & Daily Rates',
      resourcesTitle: 'Fleet Vehicles & Maintenance Blocks',
      bookingsTitle: 'Active Rentals, Pickups & Returns',
      calendarTitle: 'Pickup & Return Schedule',
      customersTitle: 'Renter Directory',
      showCheckInOut: true,
    },
  },

  'hospital-clinic': {
    dashboardTitle: 'Clinic & Patient Scheduling Overview',
    dashboardSubtitle: 'Patient visits, approval queue, practitioners, consultation rooms, and visit billing.',
    defaultCalendarView: 'by_staff',
    bookingColumns: ['reference', 'customer', 'item', 'provider', 'status', 'total'],
    primaryActions: [
      { label: 'Register Visit', tab: 'bookings' },
      { label: 'Doctor Schedule', tab: 'calendar' },
      { label: 'Practitioners', tab: 'staff' },
    ],
    kpis: [
      { key: 'totalBookings', label: 'Patient Visits' },
      { key: 'pendingApprovals', label: 'Pending Approvals' },
      { key: 'activeStaff', label: 'Practitioners' },
      { key: 'recognizedRevenue', label: 'Visit Billing' },
    ],
    groups: [
      { id: 'overview', label: 'Clinic Desk' },
      { id: 'visits', label: 'Patient Visits' },
      { id: 'clinical', label: 'Doctors & Rooms' },
      { id: 'patients', label: 'Patients' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Clinic Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'visits', label: 'Patient Visits & Approvals', icon: 'ClipboardList' },
      { id: 'calendar', group: 'visits', label: 'Doctor Schedule', icon: 'CalendarDays' },
      { id: 'pos', group: 'visits', label: 'Reception Walk-In Desk', icon: 'Stethoscope' },
      { id: 'catalog', group: 'clinical', label: 'Consultations & Departments', icon: 'Layers' },
      { id: 'staff', group: 'clinical', label: 'Doctors & Specialists', icon: 'UserCog' },
      { id: 'resources', group: 'clinical', label: 'Consultation Rooms', icon: 'DoorOpen' },
      { id: 'branches', group: 'clinical', label: 'Clinic Locations', icon: 'Building2' },
      { id: 'customers', group: 'patients', label: 'Patient Records', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'patients', label: 'Waitlist Queue', icon: 'Tag' },
      { id: 'dues', group: 'finance', label: 'Unpaid Balances', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Billing Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Clinic Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Clinic Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: {
      catalogTitle: 'Consultation Types & Departments',
      resourcesTitle: 'Consultation & Exam Rooms',
      bookingsTitle: 'Patient Visits & Approval Queue',
      calendarTitle: 'Practitioner Appointment Schedule',
      staffTitle: 'Doctors, Specialists & Shifts',
      customersTitle: 'Patient Directory',
    },
  },

  'dental-clinic': {
    dashboardTitle: 'Dental Practice Overview',
    dashboardSubtitle: 'Dental procedures, chairs, hygienists, recurring checkups, and treatment billing.',
    defaultCalendarView: 'by_staff',
    kpis: [
      { key: 'totalBookings', label: 'Appointments' },
      { key: 'confirmedBookings', label: 'Confirmed Visits' },
      { key: 'activeUnits', label: 'Dental Chairs' },
      { key: 'recognizedRevenue', label: 'Practice Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Practice' },
      { id: 'schedule', label: 'Appointments' },
      { id: 'setup', label: 'Dentists & Chairs' },
      { id: 'patients', label: 'Patients' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Practice Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'schedule', label: 'Chair & Dentist Grid', icon: 'CalendarDays' },
      { id: 'bookings', group: 'schedule', label: 'Dental Appointments', icon: 'ClipboardList' },
      { id: 'pos', group: 'schedule', label: 'Front Desk Check-In', icon: 'Stethoscope' },
      { id: 'catalog', group: 'setup', label: 'Procedures & Categories', icon: 'Layers' },
      { id: 'staff', group: 'setup', label: 'Dentists & Hygienists', icon: 'UserCog' },
      { id: 'resources', group: 'setup', label: 'Dental Chairs & X-Ray', icon: 'Boxes' },
      { id: 'branches', group: 'setup', label: 'Dental Clinics', icon: 'Building2' },
      { id: 'classes_packages', group: 'patients', label: 'Care Packages', icon: 'Package' },
      { id: 'customers', group: 'patients', label: 'Patient Directory', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'patients', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'patients', label: 'Patient Reviews', icon: 'Star' },
      { id: 'dues', group: 'finance', label: 'Outstanding Balances', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Practice Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Practice Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'consultation-professional': {
    dashboardTitle: 'Advisory & Consultation Overview',
    dashboardSubtitle: 'Client sessions, advisors, online video consultations, packages, and billing.',
    defaultCalendarView: 'by_staff',
    kpis: [
      { key: 'totalBookings', label: 'Booked Sessions' },
      { key: 'confirmedBookings', label: 'Confirmed Sessions' },
      { key: 'activeStaff', label: 'Advisors' },
      { key: 'recognizedRevenue', label: 'Advisory Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Overview' },
      { id: 'sessions', label: 'Sessions' },
      { id: 'practice', label: 'Practice Setup' },
      { id: 'clients', label: 'Clients' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Advisory Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'sessions', label: 'Advisor Calendar', icon: 'CalendarDays' },
      { id: 'bookings', group: 'sessions', label: 'Client Sessions', icon: 'ClipboardList' },
      { id: 'catalog', group: 'practice', label: 'Consultation Services', icon: 'Layers' },
      { id: 'staff', group: 'practice', label: 'Advisors & Availability', icon: 'UserCog' },
      { id: 'resources', group: 'practice', label: 'Meeting Rooms', icon: 'DoorOpen' },
      { id: 'branches', group: 'practice', label: 'Offices', icon: 'Building2' },
      { id: 'classes_packages', group: 'clients', label: 'Retainer Packages', icon: 'Package' },
      { id: 'customers', group: 'clients', label: 'Client Directory', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'clients', label: 'Waitlist & Codes', icon: 'Tag' },
      { id: 'reviews', group: 'clients', label: 'Client Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Rate Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Outstanding Invoices', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Policies & Settings', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Advisory Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'auto-workshop': {
    dashboardTitle: 'Auto Workshop & Service Bay Overview',
    dashboardSubtitle: 'Work orders, service bays, technicians, vehicle approvals, and repair billing.',
    defaultCalendarView: 'by_resource',
    kpis: [
      { key: 'totalBookings', label: 'Work Orders' },
      { key: 'pendingApprovals', label: 'Pending Approvals' },
      { key: 'activeUnits', label: 'Service Bays & Lifts' },
      { key: 'recognizedRevenue', label: 'Workshop Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Workshop' },
      { id: 'orders', label: 'Work Orders' },
      { id: 'bays', label: 'Bays & Crew' },
      { id: 'customers', label: 'Vehicle Owners' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Workshop Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'orders', label: 'Work Orders & Approvals', icon: 'Wrench' },
      { id: 'pos', group: 'orders', label: 'Walk-In Intake Desk', icon: 'Calculator' },
      { id: 'calendar', group: 'orders', label: 'Bay Schedule', icon: 'CalendarDays' },
      { id: 'catalog', group: 'bays', label: 'Repair Services & Tiers', icon: 'Layers' },
      { id: 'resources', group: 'bays', label: 'Service Bays & Lifts', icon: 'Warehouse' },
      { id: 'staff', group: 'bays', label: 'Technicians & Shifts', icon: 'UserCog' },
      { id: 'branches', group: 'bays', label: 'Workshop Locations', icon: 'Building2' },
      { id: 'customers', group: 'customers', label: 'Customers & Vehicles', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'customers', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'customers', label: 'Customer Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Labor & Rate Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Unpaid Work Orders', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Workshop Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Workshop Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Workshop Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'equipment-rental': {
    dashboardTitle: 'Equipment Rental & Inventory Overview',
    dashboardSubtitle: 'Active gear rentals, units & kits, pickup/return windows, and maintenance holds.',
    defaultCalendarView: 'by_resource',
    kpis: [
      { key: 'totalBookings', label: 'Total Rentals' },
      { key: 'arrivalsToday', label: 'Pickups Today' },
      { key: 'activeUnits', label: 'Rental Units & Kits' },
      { key: 'recognizedRevenue', label: 'Rental Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Depot' },
      { id: 'rentals', label: 'Rentals' },
      { id: 'inventory', label: 'Gear & Depots' },
      { id: 'customers', label: 'Renters' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Depot Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'rentals', label: 'Active Rentals & Returns', icon: 'ClipboardList' },
      { id: 'calendar', group: 'rentals', label: 'Gear Availability Grid', icon: 'CalendarDays' },
      { id: 'pos', group: 'rentals', label: 'Counter Dispatch', icon: 'Calculator' },
      { id: 'resources', group: 'inventory', label: 'Equipment Units & Stock', icon: 'Boxes' },
      { id: 'catalog', group: 'inventory', label: 'Items, Kits & Daily Rates', icon: 'Layers' },
      { id: 'branches', group: 'inventory', label: 'Rental Depots', icon: 'Building2' },
      { id: 'classes_packages', group: 'inventory', label: 'Rental Bundles', icon: 'Package' },
      { id: 'customers', group: 'customers', label: 'Renter Directory', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'customers', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'customers', label: 'Customer Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Duration & Peak Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Deposits & Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Deposits', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Rental Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Rental Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Utilization Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
    screenHints: { showCheckInOut: true },
  },

  'restaurant-reservations': {
    dashboardTitle: 'Restaurant & Dining Floor Overview',
    dashboardSubtitle: 'Table reservations, party sizes, walk-in waitlist, floor tables, and peak turns.',
    defaultCalendarView: 'by_resource',
    kpis: [
      { key: 'totalBookings', label: 'Table Reservations' },
      { key: 'queueCount', label: 'Walk-In / Waiting' },
      { key: 'activeUnits', label: 'Dining Tables' },
      { key: 'recognizedRevenue', label: 'Reservation Deposits' },
    ],
    groups: [
      { id: 'overview', label: 'Host Stand' },
      { id: 'seating', label: 'Seating & Queue' },
      { id: 'floor', label: 'Tables & Dining' },
      { id: 'guests', label: 'Guests' },
      { id: 'finance', label: 'Deposits & Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Floor Overview', icon: 'LayoutDashboard' },
      { id: 'bookings', group: 'seating', label: 'Reservations & Walk-Ins', icon: 'UtensilsCrossed' },
      { id: 'calendar', group: 'seating', label: 'Table Timeline', icon: 'CalendarDays' },
      { id: 'pos', group: 'seating', label: 'Host Walk-In Desk', icon: 'Calculator' },
      { id: 'waitlist_coupons', group: 'seating', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'resources', group: 'floor', label: 'Tables & Booths', icon: 'Boxes' },
      { id: 'catalog', group: 'floor', label: 'Dining Options & Menus', icon: 'Layers' },
      { id: 'branches', group: 'floor', label: 'Restaurant Locations', icon: 'Building2' },
      { id: 'customers', group: 'guests', label: 'Guest Directory', icon: 'Users' },
      { id: 'reviews', group: 'guests', label: 'Guest Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Peak Time Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'No-Show & Deposit Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Deposits & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Dining Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Cover & Turn Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'meeting-rooms-coworking': {
    dashboardTitle: 'Workspace & Meeting Room Overview',
    dashboardSubtitle: 'Room bookings, hot desks, recurring team syncs, member plans, and hub utilization.',
    defaultCalendarView: 'by_resource',
    kpis: [
      { key: 'totalBookings', label: 'Reservations' },
      { key: 'confirmedBookings', label: 'Confirmed Bookings' },
      { key: 'activeUnits', label: 'Rooms & Desks' },
      { key: 'recognizedRevenue', label: 'Workspace Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Hub Overview' },
      { id: 'bookings', label: 'Reservations' },
      { id: 'spaces', label: 'Spaces & Hubs' },
      { id: 'members', label: 'Members & Plans' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Hub Dashboard', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'bookings', label: 'Room & Desk Grid', icon: 'CalendarDays' },
      { id: 'bookings', group: 'bookings', label: 'Space Reservations', icon: 'ClipboardList' },
      { id: 'pos', group: 'bookings', label: 'Walk-In Day Pass', icon: 'Calculator' },
      { id: 'resources', group: 'spaces', label: 'Rooms, Desks & Booths', icon: 'DoorOpen' },
      { id: 'catalog', group: 'spaces', label: 'Workspace Types & Rates', icon: 'Layers' },
      { id: 'branches', group: 'spaces', label: 'Coworking Hubs', icon: 'Building2' },
      { id: 'classes_packages', group: 'members', label: 'Credit Packs & Events', icon: 'Package' },
      { id: 'memberships', group: 'members', label: 'Hub Memberships', icon: 'Award' },
      { id: 'customers', group: 'members', label: 'Member Directory', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'members', label: 'Waitlist & Codes', icon: 'Tag' },
      { id: 'reviews', group: 'members', label: 'Member Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Hourly & Peak Pricing', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Outstanding Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Hub Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Space Utilization', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'sports-facilities': {
    dashboardTitle: 'Sports Complex & Court Overview',
    dashboardSubtitle: 'Court reservations, coaches, open play sessions, peak pricing, and utilization.',
    defaultCalendarView: 'by_resource',
    kpis: [
      { key: 'totalBookings', label: 'Court Bookings' },
      { key: 'activeUnits', label: 'Courts & Fields' },
      { key: 'activeStaff', label: 'Coaches' },
      { key: 'recognizedRevenue', label: 'Facility Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Complex' },
      { id: 'bookings', label: 'Court Schedule' },
      { id: 'facilities', label: 'Courts & Coaches' },
      { id: 'players', label: 'Members & Passes' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Complex Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'bookings', label: 'Court Availability Grid', icon: 'CalendarDays' },
      { id: 'bookings', group: 'bookings', label: 'Bookings & Check-Ins', icon: 'ClipboardList' },
      { id: 'pos', group: 'bookings', label: 'Front Desk Booking', icon: 'Calculator' },
      { id: 'classes_packages', group: 'bookings', label: 'Open Play & Passes', icon: 'Trophy' },
      { id: 'resources', group: 'facilities', label: 'Courts, Fields & Lanes', icon: 'Boxes' },
      { id: 'catalog', group: 'facilities', label: 'Activities & Rates', icon: 'Layers' },
      { id: 'staff', group: 'facilities', label: 'Coaches & Shifts', icon: 'UserCog' },
      { id: 'branches', group: 'facilities', label: 'Complex Locations', icon: 'Building2' },
      { id: 'memberships', group: 'players', label: 'Memberships', icon: 'Award' },
      { id: 'customers', group: 'players', label: 'Players & Teams', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'players', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'players', label: 'Player Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Peak Court Pricing', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Outstanding Dues', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Financial Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Facility Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Court Utilization', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'events-workshops': {
    dashboardTitle: 'Events, Workshops & Ticketing Overview',
    dashboardSubtitle: 'Ticket sales, seat capacity, attendee check-in, venue halls, and waitlists.',
    defaultCalendarView: 'agenda',
    kpis: [
      { key: 'totalBookings', label: 'Tickets Issued' },
      { key: 'activeClasses', label: 'Scheduled Events' },
      { key: 'activeUnits', label: 'Venue Halls' },
      { key: 'recognizedRevenue', label: 'Ticket Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Events' },
      { id: 'ticketing', label: 'Tickets & Check-In' },
      { id: 'venues', label: 'Venues & Programs' },
      { id: 'attendees', label: 'Attendees' },
      { id: 'finance', label: 'Box Office' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Events Overview', icon: 'LayoutDashboard' },
      { id: 'classes_packages', group: 'ticketing', label: 'Events, Seats & Attendance', icon: 'Ticket' },
      { id: 'bookings', group: 'ticketing', label: 'Ticket Orders & Check-In', icon: 'ClipboardList' },
      { id: 'calendar', group: 'ticketing', label: 'Event Calendar', icon: 'CalendarDays' },
      { id: 'pos', group: 'ticketing', label: 'Box Office Walk-In', icon: 'Calculator' },
      { id: 'catalog', group: 'venues', label: 'Ticket Types & Workshops', icon: 'Layers' },
      { id: 'resources', group: 'venues', label: 'Venue Halls & Stages', icon: 'DoorOpen' },
      { id: 'branches', group: 'venues', label: 'Venues', icon: 'Building2' },
      { id: 'customers', group: 'attendees', label: 'Attendee List', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'attendees', label: 'Waitlist & Promo Codes', icon: 'Tag' },
      { id: 'reviews', group: 'attendees', label: 'Attendee Feedback', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Early-Bird & Tier Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Unpaid Orders', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Box Office Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Event Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Ticket & Revenue Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'home-services': {
    dashboardTitle: 'Field Service & Dispatch Overview',
    dashboardSubtitle: 'Scheduled dispatches, technicians, service vans, travel zones, and job billing.',
    defaultCalendarView: 'by_staff',
    kpis: [
      { key: 'totalBookings', label: 'Total Dispatches' },
      { key: 'confirmedBookings', label: 'Scheduled Jobs' },
      { key: 'activeStaff', label: 'Technicians' },
      { key: 'recognizedRevenue', label: 'Service Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Dispatch' },
      { id: 'jobs', label: 'Jobs & Schedule' },
      { id: 'crew', label: 'Crew & Zones' },
      { id: 'customers', label: 'Homeowners' },
      { id: 'finance', label: 'Billing' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Dispatch Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'jobs', label: 'Technician Dispatch Grid', icon: 'CalendarDays' },
      { id: 'bookings', group: 'jobs', label: 'Dispatch Jobs', icon: 'Truck' },
      { id: 'catalog', group: 'crew', label: 'Services & Pricing', icon: 'Layers' },
      { id: 'staff', group: 'crew', label: 'Field Technicians', icon: 'UserCog' },
      { id: 'resources', group: 'crew', label: 'Service Vans & Kits', icon: 'Boxes' },
      { id: 'branches', group: 'crew', label: 'Service Zones', icon: 'MapPin' },
      { id: 'classes_packages', group: 'customers', label: 'Maintenance Plans', icon: 'Package' },
      { id: 'customers', group: 'customers', label: 'Customer Addresses', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'customers', label: 'Waitlist & Promos', icon: 'Tag' },
      { id: 'reviews', group: 'customers', label: 'Customer Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Travel & Peak Pricing', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Unpaid Jobs', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Service Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Dispatch Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Dispatch Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },

  'educational-appointments': {
    dashboardTitle: 'Education & Tutoring Overview',
    dashboardSubtitle: 'Lessons, instructors, classrooms, recurring study plans, and online tutoring.',
    defaultCalendarView: 'by_staff',
    kpis: [
      { key: 'totalBookings', label: 'Scheduled Lessons' },
      { key: 'activeClasses', label: 'Group Sessions' },
      { key: 'activeStaff', label: 'Instructors' },
      { key: 'recognizedRevenue', label: 'Tuition Revenue' },
    ],
    groups: [
      { id: 'overview', label: 'Campus' },
      { id: 'sessions', label: 'Lessons & Schedule' },
      { id: 'academics', label: 'Courses & Faculty' },
      { id: 'students', label: 'Students' },
      { id: 'finance', label: 'Tuition' },
      { id: 'system', label: 'System' },
    ],
    items: [
      { id: 'dashboard', group: 'overview', label: 'Campus Overview', icon: 'LayoutDashboard' },
      { id: 'calendar', group: 'sessions', label: 'Instructor Schedule', icon: 'CalendarDays' },
      { id: 'bookings', group: 'sessions', label: 'Lesson Bookings', icon: 'ClipboardList' },
      { id: 'classes_packages', group: 'sessions', label: 'Group Classes & Packs', icon: 'GraduationCap' },
      { id: 'catalog', group: 'academics', label: 'Subjects & Lessons', icon: 'Layers' },
      { id: 'staff', group: 'academics', label: 'Instructors & Tutors', icon: 'UserCog' },
      { id: 'resources', group: 'academics', label: 'Classrooms & Labs', icon: 'DoorOpen' },
      { id: 'branches', group: 'academics', label: 'Campuses', icon: 'Building2' },
      { id: 'customers', group: 'students', label: 'Students & Parents', icon: 'Users' },
      { id: 'waitlist_coupons', group: 'students', label: 'Waitlist & Scholarships', icon: 'Tag' },
      { id: 'reviews', group: 'students', label: 'Student Reviews', icon: 'Star' },
      { id: 'pricing_rules', group: 'finance', label: 'Rate Rules', icon: 'TrendingUp' },
      { id: 'dues', group: 'finance', label: 'Outstanding Tuition', icon: 'AlertCircle' },
      { id: 'payments', group: 'finance', label: 'Payments & Refunds', icon: 'CreditCard' },
      { id: 'ledger', group: 'finance', label: 'Tuition Ledger', icon: 'BookOpen' },
      { id: 'settings', group: 'system', label: 'Academic Policies', icon: 'Settings' },
      { id: 'reports', group: 'system', label: 'Enrollment Reports', icon: 'BarChart3' },
      { id: 'presets', group: 'system', label: 'Presets & Branding', icon: 'Palette' },
    ],
  },
};

function hasAnyPermission(userPermissions = [], userRoles = [], requiredPermissions = []) {
  if (!requiredPermissions || requiredPermissions.length === 0) return true;
  if (userRoles.some((r) => r === 'admin' || r === 'super_admin')) return true;
  if (userPermissions.includes('*')) return true;
  return requiredPermissions.some((perm) => userPermissions.includes(perm));
}

function buildFallbackProfile(preset = {}) {
  const t = preset?.terminology || {};
  const bookingPlural = t.bookingPlural || 'Bookings';
  const servicePlural = t.servicePlural || 'Services';
  const staffPlural = t.staffPlural || 'Staff';
  const resourcePlural = t.resourcePlural || 'Resources';
  const branchPlural = t.branchPlural || 'Locations';
  const bm = preset?.bookingModels || {};

  return {
    dashboardTitle: preset?.name ? `${preset.name} Overview` : 'Booking Operations Overview',
    dashboardSubtitle: preset?.description || 'Live metrics computed directly from database bookings and payments.',
    defaultCalendarView: bm.resourceBased && !bm.staffBased ? 'by_resource' : bm.staffBased ? 'by_staff' : 'week',
    bookingColumns: bm.overnight
      ? ['reference', 'customer', 'item', 'dates', 'status', 'total']
      : ['reference', 'customer', 'item', 'provider', 'status', 'total'],
    primaryActions: [
      { label: `New ${t.bookingSingular || 'Booking'}`, tab: 'bookings' },
      { label: 'Calendar', tab: 'calendar' },
    ],
    kpis: [
      { key: 'totalBookings', label: `Total ${bookingPlural}` },
      { key: 'confirmedBookings', label: `Confirmed ${bookingPlural}` },
      { key: bm.resourceBased && !bm.staffBased ? 'activeUnits' : 'activeStaff', label: bm.resourceBased && !bm.staffBased ? resourcePlural : staffPlural },
      { key: 'recognizedRevenue', label: 'Recognized Revenue' },
    ],
    groups: Object.entries(GROUP_LABELS_DEFAULT).map(([id, label]) => ({ id, label })),
    items: Object.keys(ADMIN_SCREEN_CATALOG).map((id) => {
      const def = ADMIN_SCREEN_CATALOG[id];
      let label = def.defaultLabel;
      if (id === 'bookings') label = bookingPlural;
      if (id === 'catalog') label = servicePlural;
      if (id === 'staff') label = `${staffPlural} & Shifts`;
      if (id === 'resources') label = resourcePlural;
      if (id === 'branches') label = branchPlural;
      return { id, group: def.defaultGroup, label, icon: def.defaultIcon };
    }),
    screenHints: {
      catalogTitle: servicePlural,
      resourcesTitle: resourcePlural,
      bookingsTitle: bookingPlural,
      staffTitle: `${staffPlural} & Schedules`,
      showCheckInOut: Boolean(bm.overnight),
    },
  };
}

const PRESET_ROLE_PREFIX = {
  'salon-spa': 'Salon',
  'hotel-accommodation': 'Hotel',
  'car-wash-detailing': 'Car Wash',
  'car-vehicle-rental': 'Vehicle Rental',
  'restaurant-reservations': 'Restaurant',
  'hospital-clinic': 'Clinic',
  'dental-clinic': 'Dental',
  'gym-fitness': 'Gym',
  'auto-workshop': 'Workshop',
  'equipment-rental': 'Equipment',
  'meeting-rooms-coworking': 'Workspace',
  'sports-facilities': 'Sports',
  'events-workshops': 'Events',
  'home-services': 'Home Services',
  'educational-appointments': 'Education',
  'consultation-professional': 'Advisory',
};

const PRESET_ADMIN_UNIT_FALLBACK = {
  'salon-spa': 'Branch',
  'hotel-accommodation': 'Property',
  'car-wash-detailing': 'Station',
  'car-vehicle-rental': 'Depot',
  'restaurant-reservations': 'Location',
  'hospital-clinic': 'Branch',
  'dental-clinic': 'Branch',
  'gym-fitness': 'Club',
  'auto-workshop': 'Branch',
  'equipment-rental': 'Depot',
  'meeting-rooms-coworking': 'Hub',
  'sports-facilities': 'Complex',
  'events-workshops': 'Venue',
  'home-services': 'Service Zone',
  'educational-appointments': 'Campus',
  'consultation-professional': 'Office',
};

/**
 * Computes an industry-appropriate admin role label centrally across all presets.
 * Uses the exact same RBAC role keys without duplicating authorization logic.
 */
export function resolveAdminRoleLabel({
  presetKey = 'salon-spa',
  preset = null,
  terminology = null,
  isSuperAdmin = false,
  userRoles = [],
} = {}) {
  const roles = Array.isArray(userRoles) ? userRoles.map(String) : [];
  if (isSuperAdmin || roles.includes('super_admin')) {
    return 'Super Admin · HQ';
  }
  const branchSingular =
    String(terminology?.branchSingular || preset?.terminology?.branchSingular || '').trim() ||
    PRESET_ADMIN_UNIT_FALLBACK[presetKey] ||
    'Branch';
  const prefix = PRESET_ROLE_PREFIX[presetKey] || '';
  if (roles.includes('branch_admin') || roles.includes('branch_manager')) {
    const unit = branchSingular.toLowerCase().includes(prefix.toLowerCase()) && prefix
      ? branchSingular
      : prefix
      ? `${prefix} ${branchSingular}`
      : branchSingular;
    return `${unit} Admin`.replace(/\s+/g, ' ').trim();
  }
  if (roles.includes('admin')) {
    return prefix ? `${prefix} Admin` : 'Admin';
  }
  if (roles.includes('receptionist')) {
    return prefix ? `${prefix} Front Desk` : 'Front Desk';
  }
  if (roles.includes('moderator')) {
    return 'Moderator';
  }
  if (roles.includes('staff')) {
    return 'Staff';
  }
  return 'Guest';
}

/**
 * Generates filtered, grouped, role- & feature-aware admin navigation metadata
 * for any of the 16 built-in presets or any custom preset.
 */
export function buildAdminNavigation({
  presetKey = 'salon-spa',
  preset = null,
  terminology = null,
  features = {},
  bookingModels = null,
  capabilities = {},
  integrations = {},
  userRoles = ['admin'],
  userPermissions = ['*'],
  isSuperAdmin = null,
  branchCount = 1,
  singleLocationMode = false,
} = {}) {
  const profile =
    preset?.adminProfile ||
    PRESET_ADMIN_PROFILES[presetKey] ||
    buildFallbackProfile(preset || { presetKey });

  const bm = bookingModels || preset?.bookingModels || {};
  const isFeatureOn = (flag) => features[flag] !== false && Boolean(features[flag]);
  const effectiveIsSuperAdmin =
    isSuperAdmin !== null
      ? Boolean(isSuperAdmin)
      : userRoles.some((r) => r === 'super_admin' || r === 'admin');

  const visibleItems = [];
  const profileItems = [...(profile.items || [])];
  if (!profileItems.some((it) => it.id === 'readiness')) {
    profileItems.push({ id: 'readiness', group: profile.groups?.[0]?.id || 'overview', label: 'Setup Checklist', icon: 'CheckCircle2' });
  }
  if (!profileItems.some((it) => it.id === 'themes')) {
    const sysGroup = (profile.groups || []).find((g) => g.id === 'system')?.id || 'system';
    profileItems.push({ id: 'themes', group: sysGroup, label: 'Branding & Theme', icon: 'Paintbrush' });
  }
  for (const itemCfg of profileItems) {
    const def = ADMIN_SCREEN_CATALOG[itemCfg.id];
    if (!def) continue;

    // 1. Permission gate
    if (!hasAnyPermission(userPermissions, userRoles, def.requiredPermissions)) continue;

    // 2. Feature flag gates
    if (def.requiredFeature && features[def.requiredFeature] !== undefined && !isFeatureOn(def.requiredFeature)) {
      continue;
    }
    if (Array.isArray(def.requiredAnyFeature) && !def.requiredAnyFeature.some((f) => isFeatureOn(f))) {
      continue;
    }

    // 3. Booking model gate (avoid showing irrelevant screens like Staff for Hotels or Walk-In Desk when disabled)
    if (def.requiredBookingModel && bm[def.requiredBookingModel] === false) {
      continue;
    }

    // 4. Capability gate (e.g., Memberships only when enabled/applicable)
    if (def.requiredCapability && capabilities[def.requiredCapability] === false) {
      continue;
    }

    // 5. Branch / Single-location gate for non-admin branch managers
    if (itemCfg.id === 'branches' && singleLocationMode && branchCount <= 1 && !effectiveIsSuperAdmin) {
      continue;
    }

    visibleItems.push({
      id: def.id,
      screen: def.screen,
      group: itemCfg.group || def.defaultGroup,
      label: itemCfg.label || def.defaultLabel,
      icon: itemCfg.icon || def.defaultIcon,
      requiresElectronicPayment: false, // Booking & manual ledger always work without Stripe
    });
  }

  // Build ordered non-empty groups
  const groupDefs = profile.groups || Object.entries(GROUP_LABELS_DEFAULT).map(([id, label]) => ({ id, label }));
  const groups = groupDefs
    .map((g) => ({
      id: g.id,
      label: g.label,
      items: visibleItems.filter((it) => it.group === g.id),
    }))
    .filter((g) => g.items.length > 0);

  const presetLabel = preset?.name || PRESET_ROLE_PREFIX[presetKey] || 'Admin Console';
  const roleLabel = resolveAdminRoleLabel({
    presetKey,
    preset,
    terminology: terminology || preset?.terminology || null,
    isSuperAdmin: effectiveIsSuperAdmin,
    userRoles,
  });

  return {
    presetKey,
    presetLabel,
    roleLabel,
    isSuperAdmin: effectiveIsSuperAdmin,
    permissions: Array.isArray(userPermissions) ? userPermissions : [],
    groups,
    items: visibleItems,
    allowedTabIds: visibleItems.map((it) => it.id),
    dashboard: {
      title: profile.dashboardTitle || 'Booking Operations Overview',
      subtitle: profile.dashboardSubtitle || '',
      kpis: profile.kpis || [],
      bookingColumns: profile.bookingColumns || ['reference', 'customer', 'item', 'status', 'total'],
      primaryActions: (profile.primaryActions || []).filter((a) => visibleItems.some((it) => it.id === a.tab)),
    },
    calendar: {
      defaultView: profile.defaultCalendarView || 'week',
    },
    screenHints: profile.screenHints || {},
    integrations: {
      paymentConfigured: Boolean(integrations.paymentConfigured),
      paymentProvider: integrations.paymentProvider || 'none',
      googleCalendarConfigured: Boolean(integrations.googleCalendarConfigured),
    },
  };
}

