export type InsightsPeriod = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom' | 'all';

export type RiskLevel = 'healthy' | 'watch' | 'at_risk' | 'critical' | 'opportunity';

export type InsightsRiskFilter = 'all' | 'healthy' | 'watch' | 'at_risk' | 'critical';

export type InsightsFilters = {
  risk: InsightsRiskFilter;
  professionalId: string;
  serviceId: string;
  search: string;
  year: string;
  customStart: string;
  customEnd: string;
};

export type ChartPoint = {
  label: string;
  value: number;
  secondary?: number;
};

export type ExecutiveCharts = {
  appointmentRevenueTrend: ChartPoint[];
  customerRiskDistribution: ChartPoint[];
  professionalUtilization: ChartPoint[];
  inactivityBuckets: ChartPoint[];
  promotionOpportunities: ChartPoint[];
};

export type InsightsViewKey =
  | 'appointments'
  | 'customers'
  | 'professionals'
  | 'services'
  | 'revenue'
  | 'reviews'
  | 'inventory'
  | 'alerts'
  | 'life-events'
  | 'load-balancing'
  | 'communication'
  | 'formulas'
  | 'help';

export type InsightsSegment = string;

export type InsightsAppointment = {
  id: string;
  professional_id: string | null;
  profile_id: string | null;
  user_id: string | null;
  salon_id: string | null;
  status: string | null;
  payment_status: string | null;
  payment_method: string | null;
  total_amount: number | null;
  notes: string | null;
  services: unknown;
  walkin_contact: unknown;
  appointment_date: string;
  start_time: string | null;
  duration_minutes: number | null;
  reference_id: string | null;
  reschedule_count: number | null;
  created_at?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  group_booking_id?: string | null;
  main_id?: string | null;
  main_reference_id?: string | null;
  main_booking_type?: string | null;
  payment_intent_id?: string | null;
  payment_reference_id?: string | null;
  profiles?: {
    id?: string;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    date_of_birth?: string | null;
    profile_image_url?: string | null;
    reference_id?: string | null;
    mobile?: string | null;
    gender?: string | null;
  } | null;
  professionals?: {
    id?: string;
    name?: string | null;
    role?: string | null;
    rating?: number | null;
    image_url?: string | null;
    reference_id?: string | null;
    salon_id?: string | null;
  } | null;
};

export type InsightsProfessional = {
  id: string;
  name: string;
  role: string | null;
  rating: number | null;
  image_url: string | null;
  reference_id: string | null;
  salon_id: string | null;
  email?: string | null;
  phone?: string | null;
  /** API/MySQL may send boolean, 0/1, or null. */
  is_active: boolean | number | null;
  specializations?: Array<{
    category_id?: string;
    name?: string;
    excluded_service_ids?: string[] | string | null;
  }>;
  /** Legacy flat exclusions (if present on the professionals row). */
  excluded_service_ids?: string[] | string | null;
};

export type InsightsService = {
  id: string;
  name: string;
  duration_minutes: number | null;
  price_from: number | null;
  /** API/MySQL may send boolean, 0/1, or null. */
  is_active: boolean | number | null;
  category_id: string | null;
  reference_id: string | null;
  salon_id: string | null;
};

export type InsightsCategory = {
  id: string;
  name: string;
  salon_id: string | null;
};

export type InsightsReview = {
  id: string;
  professional_id: string | null;
  user_id: string | null;
  appointment_id: string | null;
  rating: number;
  review_text: string | null;
  reviewer_name: string | null;
  is_verified: boolean | null;
  is_hidden: boolean | null;
  created_at: string | null;
  reference_id: string | null;
  salon_id: string | null;
};

export type InsightsOffer = {
  id: string;
  title: string;
  subtitle: string | null;
  discount_percent: number | null;
  /** API/MySQL may send boolean, 0/1, or null. */
  is_active: boolean | number | null;
  starts_at: string | null;
  ends_at: string | null;
  salon_id: string | null;
  service_ids: string[];
};

export type InsightsPaymentTx = {
  appointment_id: string;
  payment_type?: string | null;
  direction?: string | null;
  amount_usd?: number | null;
};

export type InsightsSchedule = {
  professional_id: string;
  schedule: {
    is_active?: boolean;
    days?: Record<
      string,
      {
        is_off?: boolean;
        enabled?: boolean;
        start_time?: string;
        end_time?: string;
        open?: string;
        close?: string;
        breaks?: Array<{ start?: string; end?: string }>;
      }
    >;
  } | null;
};

export type InsightsSupport = {
  id: string;
  status: string | null;
  note: string | null;
  first_name: string | null;
  last_name: string | null;
  created_at: string | null;
};

export type InsightsCustomerProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  mobile: string | null;
  country_code: string | null;
  gender: string | null;
  date_of_birth: string | null;
  reference_id: string | null;
  preferred_salon_id: string | null;
  account_status: string | null;
  created_at: string | null;
  role: string | null;
};

export type InsightsDatasetMeta = {
  appointmentsTruncated: boolean;
  appointmentsReportedTotal: number | null;
  appointmentsLoaded: number;
  customersTruncated: boolean;
  customersLoaded: number;
};

export type InsightsDataset = {
  appointments: InsightsAppointment[];
  professionals: InsightsProfessional[];
  services: InsightsService[];
  categories: InsightsCategory[];
  reviews: InsightsReview[];
  offers: InsightsOffer[];
  payments: InsightsPaymentTx[];
  schedules: InsightsSchedule[];
  supportRequests: InsightsSupport[];
  profiles: InsightsCustomerProfile[];
  favoriteServiceCounts: Record<string, number>;
  favoriteProfessionalCounts: Record<string, number>;
  specializationCounts: Record<string, number>;
  meta?: InsightsDatasetMeta;
};

export type KpiCard = {
  key: InsightsViewKey;
  title: string;
  value: string;
  hint: string;
  trendLabel: string;
  trendUp: boolean | null;
  risk: RiskLevel;
  segment?: InsightsSegment;
};

export type ModuleCard = {
  key: InsightsViewKey;
  title: string;
  description: string;
  metricLabel: string;
  metricValue: string;
  risk: RiskLevel;
};

export type AppointmentInsightRow = {
  id: string;
  referenceId: string;
  /** Parent SING-/BUN- when present; otherwise same as visit APT ref. */
  parentReferenceId: string;
  bookingParentType: string | null;
  customerId: string;
  customerName: string;
  customerRisk: RiskLevel;
  professionalName: string;
  serviceName: string;
  category: string;
  salonName: string;
  date: string;
  startTime: string | null;
  year: number;
  month: number;
  week: number;
  status: string;
  amount: number;
  listPrice: number;
  offeredDiscountPct: number;
  paymentLabel: string;
  paymentState: string;
  risk: RiskLevel;
  userId: string | null;
  profileId: string | null;
  /** Days between booking created_at and appointment_date (null if unknown). */
  leadDays: number | null;
  createdAt: string | null;
};

export type CustomerInsightRow = {
  id: string;
  name: string;
  referenceId: string;
  segment: string;
  category: string;
  health: RiskLevel;
  relationship: string;
  gender: string;
  phone: string;
  email: string;
  visits: number;
  avgTicket: number;
  /** Collected / retained cash across all appointments (includes cancelled-but-paid & prepaid). */
  lifetimeValue: number;
  /** Collected / retained cash on completed visits only (service delivery LTV). */
  serviceLifetimeValue: number;
  lastVisit: string | null;
  daysSinceVisit: number | null;
  cancellationRate: number;
  dateOfBirth: string | null;
  profileId: string | null;
  userId: string | null;
  preferredProfessional: string;
  favoriteService: string;
  receivedServices: number;
  offeredDiscounts: number;
  obtainedDiscounts: number;
  valueSegment: string;
  riskScore: number;
  salonId: string | null;
};

export type ProfessionalInsightRow = {
  id: string;
  name: string;
  referenceId: string;
  salonName: string;
  role: string;
  rating: number;
  occupancy: string;
  utilization: number;
  bookedHours: number;
  availableHours: number;
  revenue: number;
  revenuePerHour: number;
  idleTimeLoss: number;
  reviews: number;
  uniqueCustomers: number;
  serviceCount: number;
  specializations: string[];
  repeatRate: number;
  trend: string;
  priorRevenue: number;
  risk: RiskLevel;
  /** Exclusive band for Professionals chips: At-risk > Overloaded > Underutilized > High > Balanced */
  band: string;
  email: string;
  phone: string;
};

export type ReviewFeedItem = {
  id: string;
  professionalId: string | null;
  rating: number;
  text: string;
  reviewerName: string;
  date: string;
  serviceName: string;
};

export type ServiceInsightRow = {
  id: string;
  name: string;
  referenceId: string;
  category: string;
  subCategory: string;
  duration: number;
  priceFrom: number;
  bookings: number;
  bookingShare: number;
  revenuePerHour: number;
  savedNotBooked: number;
  favorites: number;
  professionals: number;
  status: string;
  health: RiskLevel;
};

export type PaymentInsightRow = {
  id: string;
  appointmentRef: string;
  customerId: string;
  customerName: string;
  professionalName: string;
  date: string;
  method: string;
  status: string;
  gross: number;
  refund: number;
  net: number;
  userId: string | null;
  profileId: string | null;
};

export type ReviewInsightRow = {
  professionalId: string;
  professionalName: string;
  referenceId: string;
  rating: number;
  verifiedReviews: number;
  hiddenReviews: number;
  repeatRate: number;
  customerLoss: number;
  alert: string;
};

export type PromotionInsightRow = {
  id: string;
  title: string;
  category: string;
  status: string;
  description: string;
  discount: number;
  expected: number;
  target: number;
};

export type AlertInsightRow = {
  id: string;
  alert: string;
  type: string;
  severity: RiskLevel;
  reason: string;
  action: string;
  view: InsightsViewKey;
  entityType: 'customer' | 'professional' | 'appointment' | 'support';
  entityId: string;
  userId?: string | null;
  profileId?: string | null;
  professionalId?: string | null;
  appointmentId?: string | null;
  customerName?: string;
};

export type LifeEventRow = {
  id: string;
  customerId: string;
  customerName: string;
  event: string;
  date: string;
  detail: string;
  userId: string | null;
  profileId: string | null;
};

export type LoadBalanceRow = {
  id: string;
  professionalName: string;
  utilization: number;
  occupancy: string;
  alternativeName: string;
  alternativeUtilization: number;
  sharedServices: number;
  recommendation: string;
};

export type PulseSnapshot = {
  label: string;
  dateLabel: string;
  active: number;
  upcoming: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  missed: number;
  paid: number;
  unpaid: number;
  risk: number;
  revenue: number;
  refunds: number;
  cardRefunds: number;
  cashRefunds: number;
  lostDiscount: number;
};

export type PulseStats = {
  bookedRevenue: number;
  /** Null when All History (no equal prior) or first period with revenue (show "new"). */
  bookedRevenueChange: number | null;
  bookedRevenueChangeHint: string;
  /** Collected / retained on completed visits only in the selected window. */
  completedRevenue: number;
  completedRevenueChange: number | null;
  completedRevenueChangeHint: string;
  customersAtRisk: number;
  avgUtilization: number;
  idleTimeLoss: number;
  /** Active professionals included in utilization / idle-opportunity averages. */
  capacityProsCount: number;
  /** True when appointment history could not be fully loaded. */
  dataTruncated: boolean;
  dataCompletenessHint: string | null;
  recoverableAtRisk: number;
  cancellationRate: number;
  refundsNotCompleted: number;
  unpaidOutstanding: number;
  today: PulseSnapshot;
  week: PulseSnapshot;
  month: PulseSnapshot;
  appointmentTrend: ChartPoint[];
  /** Last 8 weeks — for Dashboard Week toggle. */
  appointmentTrendWeeks: ChartPoint[];
  revenueTrend: ChartPoint[];
  revenueTrendWeeks: ChartPoint[];
  bookingsByDow: ChartPoint[];
  paymentStatus: Array<{ status: string; visits: number; value: number }>;
  paymentMethods: Array<{ method: string; value: number }>;
  unpaidAging: Array<{ bucket: string; count: number; value: number }>;
};

export type InsightsComputed = {
  kpis: KpiCard[];
  modules: ModuleCard[];
  summary: string;
  charts: ExecutiveCharts;
  pulse: PulseStats;
  filterOptions: {
    professionals: Array<{ id: string; name: string }>;
    services: Array<{ id: string; name: string }>;
    years: string[];
  };
  counts: {
    appointments: number;
    customers: number;
    professionals: number;
    services: number;
  };
  appointments: AppointmentInsightRow[];
  /** Full visit ledger for customer drawers (not clipped by Period). */
  lifetimeAppointments: AppointmentInsightRow[];
  customers: CustomerInsightRow[];
  professionals: ProfessionalInsightRow[];
  services: ServiceInsightRow[];
  payments: PaymentInsightRow[];
  reviews: ReviewInsightRow[];
  reviewFeed: ReviewFeedItem[];
  promotions: PromotionInsightRow[];
  alerts: AlertInsightRow[];
  lifeEvents: LifeEventRow[];
  loadBalancing: LoadBalanceRow[];
};
