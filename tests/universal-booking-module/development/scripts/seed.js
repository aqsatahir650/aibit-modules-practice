import './loadEnv.js';
import mysql from 'mysql2/promise';
import { createMysqlRepositories } from '../server/src/modules/booking/repositories/index.js';
import { localDateTimeToUtc, addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';
import { isExecutedAsMain } from './isMain.js';

export async function seedDatabase(repos, tenantId = 'default') {
  const existingBranches = await repos.branch.listBranches(tenantId);
  if (existingBranches.length > 0) {
    return { skipped: true, reason: 'Database already seeded.' };
  }

  // 1. Default policy
  const defaultPolicyId = await repos.core.savePolicy(tenantId, {
    name: 'Standard Flexible Policy',
    auto_confirm: true,
    min_notice_minutes: 30,
    max_advance_days: 90,
    slot_interval_minutes: 15,
    hold_ttl_seconds: 600,
    allow_reschedule: true,
    reschedule_deadline_hours: 12,
    max_reschedules: 3,
    allow_cancellation: true,
    cancellation_deadline_hours: 24,
    late_cancellation_fee_bps: 2500,
    restore_package_credit_on_cancel: true,
    allow_simultaneous_multi_service: false,
    deposit_bps: 0,
    tax_bps: 800,
    reminder_intervals_json: [24, 1],
    is_default: true,
  });

  // 2. Branches
  const standardHours = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    day_of_week: dow,
    open_time: dow === 0 ? '10:00:00' : '08:00:00',
    close_time: dow === 0 ? '17:00:00' : '20:00:00',
    is_closed: false,
    is_overnight: false,
  }));

  const downtownId = await repos.branch.saveBranch(tenantId, {
    code: 'DOWNTOWN',
    name: 'Midtown Flagship Center',
    timezone: 'America/New_York',
    currency: 'USD',
    address_line1: '420 Lexington Ave, Suite 400',
    city: 'New York',
    state: 'NY',
    postal_code: '10170',
    country: 'US',
    phone: '+1-212-555-0140',
    email: 'midtown@example.invalid',
    is_default: true,
    is_active: true,
    operatingHours: standardHours,
  });

  const westsideId = await repos.branch.saveBranch(tenantId, {
    code: 'WESTSIDE',
    name: 'Westside Studio & Clinic',
    timezone: 'America/New_York',
    currency: 'USD',
    address_line1: '88 Hudson Street',
    city: 'New York',
    state: 'NY',
    postal_code: '10013',
    country: 'US',
    phone: '+1-212-555-0192',
    email: 'westside@example.invalid',
    is_default: false,
    is_active: true,
    operatingHours: standardHours,
  });

  // 3. Categories
  const catConsultId = await repos.catalog.saveCategory(tenantId, {
    slug: 'consultations',
    name: 'Advisory & Clinical',
    description: 'One-on-one consultations, assessments, and virtual advisory sessions.',
    sort_order: 1,
  });
  const catWellnessId = await repos.catalog.saveCategory(tenantId, {
    slug: 'wellness-suites',
    name: 'Wellness & Recovery',
    description: 'Private suite treatments, restorative therapy, and recovery sessions.',
    sort_order: 2,
  });
  const catClassesId = await repos.catalog.saveCategory(tenantId, {
    slug: 'group-training',
    name: 'Group Classes & Workshops',
    description: 'Instructor-led small group movement and studio sessions.',
    sort_order: 3,
  });
  const catStaysId = await repos.catalog.saveCategory(tenantId, {
    slug: 'overnight-suites',
    name: 'Suites & Space Rentals',
    description: 'Overnight suite reservations and full-day facility rentals.',
    sort_order: 4,
  });

  // 4. Resources
  const suiteAId = await repos.resource.saveResource(tenantId, {
    branch_id: downtownId,
    category: 'suite',
    code: 'SUITE-A',
    name: 'Wellness Suite A',
    sharing_mode: 'exclusive',
    capacity: 1,
    status: 'active',
  });
  const consultRoomId = await repos.resource.saveResource(tenantId, {
    branch_id: downtownId,
    category: 'room',
    code: 'CONSULT-1',
    name: 'Private Advisory Room 1',
    sharing_mode: 'exclusive',
    capacity: 1,
    status: 'active',
  });
  const studioHallId = await repos.resource.saveResource(tenantId, {
    branch_id: westsideId,
    category: 'studio',
    code: 'PAVILION-1',
    name: 'Movement Pavilion',
    sharing_mode: 'capacity',
    capacity: 12,
    status: 'active',
  });
  const guestSuiteId = await repos.resource.saveResource(tenantId, {
    branch_id: westsideId,
    category: 'accommodation',
    code: 'LOFT-204',
    name: 'Recovery Loft Suite 204',
    sharing_mode: 'exclusive',
    capacity: 1,
    status: 'active',
  });

  // 5. Services
  const svcConsultId = await repos.catalog.saveService(tenantId, {
    category_id: catConsultId,
    code: 'EXEC-CONSULT',
    name: 'Individual Consultation Session',
    description: 'Comprehensive in-person or virtual evaluation with tailored action plan.',
    image_url: '/assets/booking/consultation-studio.jpg',
    booking_mode: 'staff',
    delivery_type: 'hybrid',
    pricing_type: 'fixed',
    price_minor: 14000,
    currency: 'USD',
    duration_minutes: 60,
    prep_minutes: 5,
    cleanup_minutes: 10,
    buffer_before_minutes: 0,
    buffer_after_minutes: 5,
    min_capacity: 1,
    max_capacity: 1,
    requires_staff: true,
    requires_resource: false,
    policy_id: defaultPolicyId,
    addons: [
      { name: 'Extended 15-Min Follow-up Review', price_minor: 3500, extra_duration_minutes: 15 },
      { name: 'Printed Assessment Dossier', price_minor: 1500, extra_duration_minutes: 0 },
    ],
  });

  const svcSuiteId = await repos.catalog.saveService(tenantId, {
    category_id: catWellnessId,
    code: 'RESTORATIVE-THERAPY',
    name: 'Restorative Suite Session',
    description: 'Private suite session with dedicated specialist and exclusive room allocation.',
    image_url: '/assets/booking/wellness-suite.jpg',
    booking_mode: 'resource',
    delivery_type: 'physical',
    pricing_type: 'fixed',
    price_minor: 16500,
    currency: 'USD',
    duration_minutes: 75,
    prep_minutes: 10,
    cleanup_minutes: 15,
    requires_staff: true,
    requires_resource: true,
    policy_id: defaultPolicyId,
    addons: [
      { name: 'Aromatherapy & Thermal Compress', price_minor: 2500, extra_duration_minutes: 15 },
    ],
  });
  await repos.resource.linkServiceResources(svcSuiteId, [{ resource_id: suiteAId, is_required: true, quantity_required: 1 }]);

  const svcVirtualId = await repos.catalog.saveService(tenantId, {
    category_id: catConsultId,
    code: 'ONLINE-ADVISORY',
    name: 'Online Video Consultation',
    description: 'Remote 30-minute video session with instant meeting link generation.',
    image_url: '/assets/booking/consultation-studio.jpg',
    booking_mode: 'consultation',
    delivery_type: 'online',
    pricing_type: 'fixed',
    price_minor: 8500,
    currency: 'USD',
    duration_minutes: 30,
    cleanup_minutes: 5,
    requires_staff: true,
    requires_resource: false,
    policy_id: defaultPolicyId,
  });

  const svcGroupId = await repos.catalog.saveService(tenantId, {
    category_id: catClassesId,
    code: 'REFORMER-CLASS',
    name: 'Small-Group Reformer & Mobility Class',
    description: 'Instructor-led 50-minute studio class capped at 10 participants.',
    image_url: '/assets/booking/movement-pavilion.jpg',
    booking_mode: 'group',
    delivery_type: 'physical',
    pricing_type: 'per_person',
    price_minor: 4200,
    currency: 'USD',
    duration_minutes: 50,
    min_capacity: 1,
    max_capacity: 10,
    requires_staff: true,
    requires_resource: true,
  });
  await repos.resource.linkServiceResources(svcGroupId, [{ resource_id: studioHallId, is_required: true, quantity_required: 1 }]);

  const svcOvernightId = await repos.catalog.saveService(tenantId, {
    category_id: catStaysId,
    code: 'RECOVERY-LOFT',
    name: 'Overnight Recovery Loft Reservation',
    description: 'Check-in / check-out overnight suite booking billed per night.',
    image_url: '/assets/booking/wellness-suite.jpg',
    booking_mode: 'overnight',
    delivery_type: 'physical',
    pricing_type: 'per_night',
    price_minor: 28000,
    currency: 'USD',
    duration_minutes: 1440,
    requires_staff: false,
    requires_resource: true,
  });
  await repos.resource.linkServiceResources(svcOvernightId, [{ resource_id: guestSuiteId, is_required: true, quantity_required: 1 }]);

  // 6. Staff
  const allShiftsDowntown = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    branch_id: downtownId,
    day_of_week: dow,
    start_time: '08:00:00',
    end_time: '19:00:00',
  }));
  const allShiftsWestside = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    branch_id: westsideId,
    day_of_week: dow,
    start_time: '09:00:00',
    end_time: '18:00:00',
  }));

  const staff1Id = await repos.staff.saveStaff(tenantId, {
    external_user_id: 'staff_user_01',
    display_name: 'Dr. Marcus Chen',
    title: 'Lead Specialist & Consultant',
    email: 'dr.marcus@example.invalid',
    avatar_url: '/assets/booking/staff-specialist.jpg',
    skills_json: ['Advisory', 'Restorative Therapy', 'Virtual Care'],
    branchIds: [downtownId],
    services: [
      { service_id: svcConsultId },
      { service_id: svcSuiteId },
      { service_id: svcVirtualId },
    ],
    shifts: allShiftsDowntown,
    breaks: [{ day_of_week: null, start_time: '13:00:00', end_time: '13:45:00', label: 'Midday Break' }],
  });

  const staff2Id = await repos.staff.saveStaff(tenantId, {
    external_user_id: 'staff_user_02',
    display_name: 'Amara Okafor',
    title: 'Movement Director & Senior Practitioner',
    email: 'amara@example.invalid',
    avatar_url: '/assets/booking/staff-specialist.jpg',
    skills_json: ['Group Training', 'Mobility', 'Advisory'],
    branchIds: [westsideId],
    services: [
      { service_id: svcConsultId, custom_price_minor: 15500 },
      { service_id: svcGroupId },
      { service_id: svcVirtualId },
    ],
    shifts: allShiftsWestside,
    breaks: [{ day_of_week: null, start_time: '12:30:00', end_time: '13:15:00', label: 'Lunch Break' }],
  });

  // 7. Group Sessions for next 5 days
  const todayStr = new Date().toISOString().slice(0, 10);
  for (let d = 1; d <= 5; d += 1) {
    const day = addDaysToDateStr(todayStr, d);
    await repos.groups.saveSession(tenantId, {
      branch_id: westsideId,
      service_id: svcGroupId,
      staff_id: staff2Id,
      resource_id: studioHallId,
      title: `Morning Reformer Flow (${day})`,
      start_at: localDateTimeToUtc(day, '09:30:00', 'America/New_York'),
      end_at: localDateTimeToUtc(day, '10:20:00', 'America/New_York'),
      max_capacity: 10,
      min_attendance: 2,
      price_minor: 4200,
    });
  }

  // 8. Packages & Coupons
  const pkgId = await repos.packages.savePackage(tenantId, {
    code: 'WELLNESS-5',
    name: '5-Session Specialist & Suite Pack',
    description: 'Redeemable across advisory consultations and restorative suite sessions.',
    total_credits: 5,
    price_minor: 59000,
    currency: 'USD',
    validity_days: 180,
    serviceIds: [svcConsultId, svcSuiteId, svcVirtualId],
  });

  await repos.packages.purchaseCustomerPackage(tenantId, {
    packageId: pkgId,
    externalCustomerId: 'cust_demo_01',
    totalCredits: 5,
    expiresAt: new Date(Date.now() + 180 * 86400000),
  });

  await repos.discounts.saveCoupon(tenantId, {
    code: 'WELCOME15',
    description: '15% off first booking',
    discount_type: 'percentage',
    discount_value: 15,
    min_subtotal_minor: 5000,
    max_discount_minor: 5000,
    is_active: true,
  });

  // 9. Sample upcoming booking for demo customer
  const tomorrow = addDaysToDateStr(todayStr, 1);
  const startUtc = localDateTimeToUtc(tomorrow, '10:00:00', 'America/New_York');
  const endUtc = new Date(startUtc.getTime() + 60 * 60000);
  await repos.booking.createBooking({
    tenant_id: tenantId,
    branch_id: downtownId,
    reference_code: 'BK-DEMO-1001',
    external_customer_id: 'cust_demo_01',
    is_guest: false,
    booking_source: 'web',
    status: 'confirmed',
    payment_status: 'pay_at_location',
    customer_first_name: 'Elena',
    customer_last_name: 'Vance',
    customer_email: 'elena.vance@example.invalid',
    customer_phone: '+1-212-555-0188',
    timezone: 'America/New_York',
    start_at: startUtc,
    end_at: endUtc,
    participant_count: 1,
    currency: 'USD',
    subtotal_minor: 14000,
    discount_minor: 0,
    tax_minor: 1120,
    total_minor: 15120,
    deposit_due_minor: 3024,
    paid_minor: 0,
    policy_snapshot_json: { allow_cancellation: true, allow_reschedule: true, cancellation_deadline_hours: 24, reschedule_deadline_hours: 12 },
    preset_key: 'consultation-professional',
    pricing_snapshot_json: { subtotalMinor: 14000, taxMinor: 1120, totalMinor: 15120, presetKey: 'consultation-professional' },
    created_by: 'cust_demo_01',
  }, [
    {
      service_id: svcConsultId,
      staff_id: staff1Id,
      service_name_snapshot: 'Individual Consultation Session',
      booking_mode_snapshot: 'staff',
      delivery_type_snapshot: 'hybrid',
      duration_minutes: 60,
      prep_minutes: 5,
      cleanup_minutes: 10,
      buffer_before_minutes: 0,
      buffer_after_minutes: 5,
      start_at: startUtc,
      end_at: endUtc,
      occupied_start_at: new Date(startUtc.getTime() - 5 * 60000),
      occupied_end_at: new Date(endUtc.getTime() + 15 * 60000),
      quantity: 1,
      unit_price_minor: 14000,
      addons_total_minor: 0,
      line_total_minor: 14000,
      currency: 'USD',
      status: 'confirmed',
      resources: [],
    },
  ]);

  return {
    skipped: false,
    branches: [downtownId, westsideId],
    services: [svcConsultId, svcSuiteId, svcVirtualId, svcGroupId, svcOvernightId],
    staff: [staff1Id, staff2Id],
    resources: [suiteAId, consultRoomId, studioHallId, guestSuiteId],
  };
}

if (isExecutedAsMain(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to auto-seed in production environment.');
    process.exit(1);
  }
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'universal_booking',
    timezone: 'Z',
  });
  const repos = createMysqlRepositories({
    pool,
    tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
  });
  seedDatabase(repos)
    .then((res) => {
      console.log('Seed result:', res);
      return pool.end();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
