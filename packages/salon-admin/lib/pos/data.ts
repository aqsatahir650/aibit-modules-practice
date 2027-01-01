import type { ExistingOrder, PosClient, PosOffer, PosService, PosStaff } from './types';

/** Benefits step intentionally omitted — Payment is step 6 (index 5). */
export const POS_STEPS = ['Source', 'Client', 'Services', 'Date & Time', 'Professionals', 'Payment'] as const;
// Was: ['Source', 'Client', 'Services', 'Date & Time', 'Professionals', 'Benefits', 'Payment']

/** Demo catalog used when the branch has no live services / staff / clients. */
export const STATIC_POS_DATA = {
  branches: [
    { id: 'dha', name: 'DHA Flagship' },
    { id: 'gulberg', name: 'Gulberg Studio' },
    { id: 'lake', name: 'Lake City Lounge' },
  ],
  clients: [
    {
      id: 1,
      name: 'Ayesha Khan',
      phone: '0301 555 0192',
      email: 'ayesha@example.com',
      visits: 18,
      points: 1240,
      membership: 'active',
      notes: 'Prefers quiet appointments',
      last: '12 Aug',
      imageUrl:
        'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400&auto=format&fit=crop&q=80',
      isActive: true,
    },
    {
      id: 2,
      name: 'Sara Ahmed',
      phone: '0322 440 1180',
      email: 'sara@example.com',
      visits: 7,
      points: 360,
      membership: 'active',
      notes: 'Sensitive scalp',
      last: '28 Aug',
      imageUrl:
        'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=400&auto=format&fit=crop&q=80',
      isActive: true,
    },
    {
      id: 3,
      name: 'Mariam Ali',
      phone: '0333 770 8821',
      email: 'mariam@example.com',
      visits: 24,
      points: 1880,
      membership: 'active',
      notes: 'Prefers Maya for color',
      last: '30 Aug',
      imageUrl:
        'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=400&auto=format&fit=crop&q=80',
      isActive: true,
    },
  ] as PosClient[],
  staff: [
    {
      id: 'maya',
      name: 'Maya',
      skills: ['Hair', 'Color'],
      branch: ['dha', 'gulberg', 'lake'],
      imageUrl:
        'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'sarah',
      name: 'Sarah',
      skills: ['Hair', 'Nails'],
      branch: ['dha', 'gulberg', 'lake'],
      imageUrl:
        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'aisha',
      name: 'Aisha',
      skills: ['Skin', 'Massage'],
      branch: ['dha', 'gulberg', 'lake'],
      imageUrl:
        'https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'hina',
      name: 'Hina',
      skills: ['Nails', 'Skin'],
      branch: ['dha', 'gulberg', 'lake'],
      imageUrl:
        'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=600&auto=format&fit=crop&q=80',
    },
  ] as PosStaff[],
  services: [
    { id: 'cut', name: 'Signature Haircut', cat: 'Hair', duration: 45, price: 4500, skills: ['Hair'], isActive: true, hasPro: true },
    { id: 'blow', name: 'Blow Dry', cat: 'Hair', duration: 30, price: 2800, skills: ['Hair'], isActive: true, hasPro: true },
    { id: 'color', name: 'Root Color', cat: 'Color', duration: 90, price: 8500, skills: ['Color'], isActive: true, hasPro: true },
    { id: 'bal', name: 'Balayage', cat: 'Color', duration: 150, price: 16500, skills: ['Color'], isActive: true, hasPro: true },
    { id: 'facial', name: 'Glow Facial', cat: 'Skin', duration: 60, price: 6500, skills: ['Skin'], isActive: true, hasPro: true },
    { id: 'cleanup', name: 'Express Cleanup', cat: 'Skin', duration: 35, price: 3500, skills: ['Skin'], isActive: true, hasPro: true },
    { id: 'mani', name: 'Gel Manicure', cat: 'Nails', duration: 50, price: 4200, skills: ['Nails'], isActive: true, hasPro: true },
    { id: 'pedi', name: 'Spa Pedicure', cat: 'Nails', duration: 55, price: 4600, skills: ['Nails'], isActive: true, hasPro: true },
    { id: 'massage', name: 'Relax Massage', cat: 'Massage', duration: 60, price: 7000, skills: ['Massage'], isActive: true, hasPro: true },
  ] as PosService[],
  offers: [
    { id: 'none', name: 'No offer', desc: 'Standard pricing', type: 'none', value: 0 },
    { id: 'welcome', name: 'Welcome 10%', desc: 'New-client offer', type: 'percent', value: 10 },
    { id: 'weekday', name: 'Weekday 15%', desc: 'Eligible services', type: 'percent', value: 15 },
    { id: 'points', name: 'Use 500 points', desc: 'PKR 500 loyalty value', type: 'fixed', value: 500 },
  ] as PosOffer[],
};

export const STATIC_EXISTING_ORDERS: ExistingOrder[] = [
  {
    orderId: 'GB-48321',
    status: 'Confirmed',
    branch: 'dha',
    source: 'Phone',
    client: STATIC_POS_DATA.clients[0],
    guest: false,
    guestProfile: null,
    date: 'Today',
    dateValue: '',
    time: '09:00',
    scheduleMode: 'sequential',
    lines: [
      { serviceId: 'cut', proId: 'sarah' },
      { serviceId: 'facial', proId: 'aisha' },
    ],
    offer: 'weekday',
    voucher: 0,
    tip: 0,
    payment: 'Card',
    paymentTreatment: 'Full prepayment',
    totalAmount: 9350,
    paidAmount: 9350,
    createdAt: new Date().toISOString(),
    appointmentHoursAway: 30,
  },
  {
    orderId: 'GB-51706',
    status: 'Booked',
    branch: 'gulberg',
    source: 'WhatsApp',
    client: STATIC_POS_DATA.clients[2],
    guest: false,
    guestProfile: null,
    date: 'Tomorrow',
    dateValue: '',
    time: '14:00',
    scheduleMode: 'sequential',
    lines: [
      { serviceId: 'color', proId: 'maya' },
      { serviceId: 'mani', proId: 'hina' },
    ],
    offer: 'none',
    voucher: 500,
    tip: 0,
    payment: 'Online',
    paymentTreatment: 'Deposit',
    totalAmount: 8500,
    paidAmount: 4000,
    createdAt: new Date().toISOString(),
    appointmentHoursAway: 50,
  },
  {
    orderId: 'GB-52918',
    status: 'Checked in',
    branch: 'lake',
    source: 'Walk-in',
    client: STATIC_POS_DATA.clients[1],
    guest: false,
    guestProfile: null,
    date: 'Today',
    dateValue: '',
    time: '13:30',
    scheduleMode: 'sequential',
    lines: [{ serviceId: 'blow', proId: 'sarah' }],
    offer: 'none',
    voucher: 0,
    tip: 0,
    payment: 'Cash',
    paymentTreatment: 'Pay after service',
    totalAmount: 2500,
    paidAmount: 0,
    createdAt: new Date().toISOString(),
    appointmentHoursAway: 1,
  },
];

/** Mutable catalog — hydrated from backend or static fallback. */
export const POS_DATA = {
  branches: [...STATIC_POS_DATA.branches] as { id: string; name: string }[],
  clients: [...STATIC_POS_DATA.clients] as PosClient[],
  staff: STATIC_POS_DATA.staff.map((s) => ({ ...s, branch: [...s.branch] })),
  services: [...STATIC_POS_DATA.services] as PosService[],
  offers: [...STATIC_POS_DATA.offers] as PosOffer[],
};

/**
 * Live Existing Orders for the active salon.
 * Empty means zero open bookings — never auto-fill demo samples here.
 */
export let EXISTING_ORDERS: ExistingOrder[] = [];

export function setExistingOrders(orders: ExistingOrder[]) {
  EXISTING_ORDERS = Array.isArray(orders) ? orders.slice() : [];
}

/** Demo-only sample tickets (explicit demo shell — not a live empty branch). */
export function applyStaticExistingOrders(salonId?: string) {
  EXISTING_ORDERS = STATIC_EXISTING_ORDERS.map((o) => ({
    ...o,
    branch: salonId || o.branch,
    lines: o.lines.map((l) => ({ ...l })),
    client: { ...o.client },
  }));
}

/** True when current catalog is demo/static (non-UUID service ids). */
export function isStaticPosCatalog() {
  const first = POS_DATA.services[0]?.id || '';
  return !first || !/^[0-9a-f-]{36}$/i.test(first);
}

export function applyStaticPosCatalog(opts?: {
  salonId?: string;
  branches?: { id: string; name: string }[];
  /** Include demo Existing Orders. Default true for full demo shell. */
  withExistingOrders?: boolean;
}) {
  const salonId = opts?.salonId;
  POS_DATA.branches = opts?.branches?.length ? opts.branches : [...STATIC_POS_DATA.branches];
  POS_DATA.clients = STATIC_POS_DATA.clients.map((c) => ({ ...c }));
  POS_DATA.staff = STATIC_POS_DATA.staff.map((s) => ({
    ...s,
    branch: salonId ? [salonId, ...s.branch] : [...s.branch],
  }));
  POS_DATA.services = STATIC_POS_DATA.services.map((s) => ({ ...s }));
  POS_DATA.offers = STATIC_POS_DATA.offers.map((o) => ({ ...o }));
  if (opts?.withExistingOrders !== false) {
    applyStaticExistingOrders(salonId);
  }
}

export const CHANGE_POLICY = {
  label: 'Salon change/refund policy',
  gatewayFeePercent: 2.5,
  bands: [
    { minHours: 24, feePercent: 0, label: 'More than 24h before appointment' },
    { minHours: 6, feePercent: 20, label: '6–24h before appointment' },
    { minHours: 0, feePercent: 50, label: 'Less than 6h before appointment' },
  ],
  noShowFeePercent: 100,
};

export const SOURCES: [string, string][] = [
  ['Walk-in', 'Client is here now'],
  ['Phone', 'Booking by phone'],
  ['WhatsApp', 'Booking from chat'],
  // Website/App bookings are already created online — not a POS intake source.
  // ['Website / App', 'Online-origin booking'],
  ['Other', 'Referral or other source'],
];

/** Manage / reschedule / cancel existing bookings in Appointments — not in POS. */
export const POS_MANAGE_EXISTING_HINT =
  'To change, reschedule, or cancel an existing booking, open Appointments.';

export const TIME_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '12:30',
  '13:00',
  '13:30',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
];

export const HELD_KEY = 'gb_held_orders';
export const BRANCH_KEY = 'gb_branch';
export const LEDGER_KEY = 'gb_adjustment_ledger';
export const CREDIT_KEY = 'gb_customer_credit';
export const DEPOSIT_KEY = 'gb_future_deposits';
export const LAST_BOOKING_KEY = 'gb_last_booking';
/** Open (in-progress) POS draft, keyed per salon: gb_pos_open_draft:<salonId> */
export const POS_OPEN_DRAFT_PREFIX = 'gb_pos_open_draft:';

export function posOpenDraftKey(salonId: string) {
  return `${POS_OPEN_DRAFT_PREFIX}${salonId || 'none'}`;
}

/** Held tickets are stored globally but scoped to a salon via `order.branch`. */
export function heldOrderBelongsToSalon(
  order: { branch?: string | null },
  salonId: string
): boolean {
  return Boolean(salonId) && order.branch === salonId;
}

let moneyFmt: ((n: number) => string) | null = null;
export function setPosMoneyFormatter(fn: (n: number) => string) {
  moneyFmt = fn;
}
export function formatPosMoney(n: number) {
  if (moneyFmt) return moneyFmt(n);
  return 'PKR ' + Math.round(Number(n) || 0).toLocaleString();
}
