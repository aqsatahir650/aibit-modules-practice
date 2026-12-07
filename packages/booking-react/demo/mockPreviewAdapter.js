import defaultConfig from '../../../config/default.config.json';
import defaultTheme from '../../../config/default.theme.json';

/**
 * Isolated Development-Only Preview Mock Adapter.
 * Strictly separated from MySQL repositories and never used as a silent fallback
 * when Live API mode is selected. Disabled automatically in production builds unless
 * explicitly enabled for static preview evaluation.
 */
export function createPreviewMockAdapter(initialConfig = defaultConfig, initialTheme = defaultTheme) {
  const state = {
    config: JSON.parse(JSON.stringify(initialConfig)),
    theme: JSON.parse(JSON.stringify(initialTheme)),
    categories: [
      { id: 1, name: 'Advisory & Strategy', slug: 'advisory-strategy', sort_order: 1, is_active: 1 },
      { id: 2, name: 'Technical & Design', slug: 'technical-design', sort_order: 2, is_active: 1 },
      { id: 3, name: 'Facility & Rooms', slug: 'facility-rooms', sort_order: 3, is_active: 1 },
    ],
    services: [
      {
        id: 1, category_id: 1, category_name: 'Advisory & Strategy',
        name: 'Initial Discovery Consultation',
        description: 'One-on-one 45-minute scoping and requirements review.',
        duration_minutes: 45, min_duration_minutes: 30, max_duration_minutes: 60,
        price_minor_units: 500000, currency: 'PKR',
        buffer_before_minutes: 0, buffer_after_minutes: 15, capacity: 1,
        booking_mode: 'appointment', is_active: 1, resource_ids: [1, 2, 3],
      },
      {
        id: 2, category_id: 1, category_name: 'Advisory & Strategy',
        name: 'Executive Strategy Session',
        description: 'Comprehensive 60-minute roadmap and operational planning session.',
        duration_minutes: 60, min_duration_minutes: 60, max_duration_minutes: 120,
        price_minor_units: 1200000, currency: 'PKR',
        buffer_before_minutes: 5, buffer_after_minutes: 15, capacity: 1,
        booking_mode: 'appointment', is_active: 1, resource_ids: [1, 3],
      },
      {
        id: 3, category_id: 2, category_name: 'Technical & Design',
        name: 'System Architecture Review',
        description: 'Deep-dive 90-minute technical review with actionable findings.',
        duration_minutes: 90, min_duration_minutes: 60, max_duration_minutes: 120,
        price_minor_units: 1800000, currency: 'PKR',
        buffer_before_minutes: 10, buffer_after_minutes: 15, capacity: 1,
        booking_mode: 'fixed_duration', is_active: 1, resource_ids: [2],
      },
      {
        id: 4, category_id: 3, category_name: 'Facility & Rooms',
        name: 'Boardroom A Reservation',
        description: 'Equipped 10-person conference room with AV display.',
        duration_minutes: 60, min_duration_minutes: 30, max_duration_minutes: 240,
        price_minor_units: 400000, currency: 'PKR',
        buffer_before_minutes: 0, buffer_after_minutes: 15, capacity: 1,
        booking_mode: 'appointment', is_active: 1, resource_ids: [4],
      },
    ],
    resourceTypes: [
      { id: 1, code: 'consultant', label: 'Consultant' },
      { id: 2, code: 'specialist', label: 'Specialist' },
      { id: 3, code: 'room', label: 'Meeting Room' },
    ],
    resources: [
      {
        id: 1, resource_type_id: 1, resource_type_label: 'Consultant', location_id: 1, location_name: 'Main Studio',
        name: 'Ayesha Siddiqui', email: 'ayesha.siddiqui@example.com',
        description: 'Principal Strategy Consultant specializing in SaaS operations.',
        capacity: 1, is_active: 1, service_ids: [1, 2],
      },
      {
        id: 2, resource_type_id: 2, resource_type_label: 'Specialist', location_id: 2, location_name: 'Remote / Online',
        name: 'Bilal Ahmed', email: 'bilal.ahmed@example.com',
        description: 'Lead Solutions Architect covering distributed systems and APIs.',
        capacity: 1, is_active: 1, service_ids: [1, 3],
      },
      {
        id: 3, resource_type_id: 1, resource_type_label: 'Consultant', location_id: 1, location_name: 'Main Studio',
        name: 'Sana Tariq', email: 'sana.tariq@example.com',
        description: 'Client Advisory Specialist for onboarding and process optimization.',
        capacity: 1, is_active: 1, service_ids: [1, 2],
      },
      {
        id: 4, resource_type_id: 3, resource_type_label: 'Meeting Room', location_id: 1, location_name: 'Main Studio',
        name: 'Boardroom A', email: '',
        description: 'Quiet glass-walled meeting room on Floor 3.',
        capacity: 1, is_active: 1, service_ids: [4],
      },
    ],
    windows: [
      { id: 1, resource_id: null, day_of_week: 1, start_time: '09:00:00', end_time: '17:00:00', is_available: 1 },
      { id: 2, resource_id: null, day_of_week: 2, start_time: '09:00:00', end_time: '17:00:00', is_available: 1 },
      { id: 3, resource_id: null, day_of_week: 3, start_time: '09:00:00', end_time: '17:00:00', is_available: 1 },
      { id: 4, resource_id: null, day_of_week: 4, start_time: '09:00:00', end_time: '17:00:00', is_available: 1 },
      { id: 5, resource_id: null, day_of_week: 5, start_time: '09:00:00', end_time: '17:00:00', is_available: 1 },
      { id: 6, resource_id: 1, day_of_week: 6, start_time: '10:00:00', end_time: '14:00:00', is_available: 1 },
    ],
    breaks: [
      { id: 1, resource_id: null, day_of_week: 1, start_time: '13:00:00', end_time: '14:00:00', label: 'Midday Break' },
      { id: 2, resource_id: null, day_of_week: 2, start_time: '13:00:00', end_time: '14:00:00', label: 'Midday Break' },
      { id: 3, resource_id: null, day_of_week: 3, start_time: '13:00:00', end_time: '14:00:00', label: 'Midday Break' },
      { id: 4, resource_id: null, day_of_week: 4, start_time: '13:00:00', end_time: '14:00:00', label: 'Midday Break' },
      { id: 5, resource_id: null, day_of_week: 5, start_time: '13:00:00', end_time: '14:00:00', label: 'Midday Break' },
    ],
    holidays: [],
    customFields: [
      {
        id: 1, field_key: 'sessionMode', field_type: 'radio', label: 'Preferred Format',
        help_text: 'Choose how you would like to attend.', field_group: 'Preferences',
        service_id: null, is_required: 1, is_visible: 1, sort_order: 1,
        default_value: 'online', options_json: ['online', 'in-person'], validation_json: null,
      },
      {
        id: 2, field_key: 'bookingNotes', field_type: 'textarea', label: 'Reason & Goals',
        placeholder: 'Briefly describe what you want to cover',
        help_text: 'Helps the team prepare in advance.', field_group: 'Context',
        service_id: null, is_required: 1, is_visible: 1, sort_order: 2,
        default_value: '', options_json: null, validation_json: { minLength: 5, maxLength: 500 },
      },
      {
        id: 3, field_key: 'companyName', field_type: 'text', label: 'Organization / Company',
        placeholder: 'e.g. Northstar Labs', field_group: 'Context',
        service_id: null, is_required: 0, is_visible: 1, sort_order: 3,
        default_value: '', options_json: null, validation_json: { maxLength: 120 },
      },
    ],
    customers: [
      { id: 1, full_name: 'Hassan Raza', email: 'hassan.raza@example.com', phone: '+92-300-5550101', notes: 'Returning advisory client' },
      { id: 2, full_name: 'Zainab Malik', email: 'zainab.malik@example.com', phone: '+92-321-5550199', notes: 'Prefers afternoon slots' },
    ],
    bookings: [],
    statusHistory: {},
    rescheduleHistory: {},
    auditLogs: [],
    nextId: 10,
  };

  // Seed initial realistic bookings relative to current date
  const now = new Date();
  const makeIso = (dayOffset, hour, min = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, min, 0, 0);
    return d.toISOString();
  };
  state.bookings = [
    {
      id: 1, booking_reference: 'BK-2026-1001', service_id: 1, service_name: 'Initial Discovery Consultation',
      resource_id: 1, resource_name: 'Ayesha Siddiqui', customer_id: 1, customer_name: 'Hassan Raza',
      customer_email: 'hassan.raza@example.com', customer_phone: '+92-300-5550101', location_name: 'Main Studio',
      start_at: makeIso(0, 10, 0), end_at: makeIso(0, 10, 45), duration_minutes: 45,
      buffer_before_minutes: 0, buffer_after_minutes: 15, price_minor_units: 500000, currency: 'PKR',
      status: 'confirmed', notes: 'Initial scope call', ownership_token: 'preview-token-1001',
      custom_fields: [{ field_key: 'sessionMode', field_label_snapshot: 'Preferred Format', value_text: 'online' }],
    },
    {
      id: 2, booking_reference: 'BK-2026-1002', service_id: 2, service_name: 'Executive Strategy Session',
      resource_id: 3, resource_name: 'Sana Tariq', customer_id: 2, customer_name: 'Zainab Malik',
      customer_email: 'zainab.malik@example.com', customer_phone: '+92-321-5550199', location_name: 'Main Studio',
      start_at: makeIso(1, 14, 0), end_at: makeIso(1, 15, 0), duration_minutes: 60,
      buffer_before_minutes: 5, buffer_after_minutes: 15, price_minor_units: 1200000, currency: 'PKR',
      status: 'confirmed', notes: 'Quarterly roadmap session', ownership_token: 'preview-token-1002',
      custom_fields: [{ field_key: 'sessionMode', field_label_snapshot: 'Preferred Format', value_text: 'in-person' }],
    },
    {
      id: 3, booking_reference: 'BK-2026-1003', service_id: 3, service_name: 'System Architecture Review',
      resource_id: 2, resource_name: 'Bilal Ahmed', customer_id: 1, customer_name: 'Hassan Raza',
      customer_email: 'hassan.raza@example.com', customer_phone: '+92-300-5550101', location_name: 'Remote / Online',
      start_at: makeIso(-2, 11, 0), end_at: makeIso(-2, 12, 30), duration_minutes: 90,
      buffer_before_minutes: 10, buffer_after_minutes: 15, price_minor_units: 1800000, currency: 'PKR',
      status: 'completed', notes: 'Completed review', ownership_token: 'preview-token-1003',
      custom_fields: [],
    },
    {
      id: 4, booking_reference: 'BK-2026-1004', service_id: 4, service_name: 'Boardroom A Reservation',
      resource_id: 4, resource_name: 'Boardroom A', customer_id: 2, customer_name: 'Zainab Malik',
      customer_email: 'zainab.malik@example.com', customer_phone: '+92-321-5550199', location_name: 'Main Studio',
      start_at: makeIso(2, 15, 0), end_at: makeIso(2, 16, 0), duration_minutes: 60,
      buffer_before_minutes: 0, buffer_after_minutes: 15, price_minor_units: 400000, currency: 'PKR',
      status: 'pending', notes: 'Awaiting confirmation', ownership_token: 'preview-token-1004',
      custom_fields: [],
    },
  ];
  state.statusHistory = {
    1: [{ id: 1, previous_status: null, new_status: 'confirmed', reason: 'Booking created', actor_id: 'preview', created_at: makeIso(-1, 9) }],
    2: [{ id: 2, previous_status: null, new_status: 'confirmed', reason: 'Booking created', actor_id: 'preview', created_at: makeIso(-1, 11) }],
    3: [
      { id: 3, previous_status: null, new_status: 'confirmed', reason: 'Booking created', actor_id: 'preview', created_at: makeIso(-3, 9) },
      { id: 4, previous_status: 'confirmed', new_status: 'completed', reason: 'Session finished', actor_id: 'admin', created_at: makeIso(-2, 13) },
    ],
    4: [{ id: 5, previous_status: null, new_status: 'pending', reason: 'Booking created', actor_id: 'preview', created_at: makeIso(0, 8) }],
  };

  const toMin = (t) => {
    const [h, m] = String(t).slice(0, 5).split(':').map(Number);
    return h * 60 + m;
  };
  const minToStr = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

  function computeSlots({ serviceId, resourceId, date, excludeBookingId }) {
    const svc = state.services.find((s) => s.id === Number(serviceId) && s.is_active);
    if (!svc) return [];
    const eligibleResources = state.resources.filter(
      (r) => r.is_active && svc.resource_ids.includes(r.id) && (!resourceId || r.id === Number(resourceId))
    );
    const dObj = new Date(`${date}T12:00:00`);
    const dow = dObj.getDay();
    const duration = Number(svc.duration_minutes || 60);
    const interval = Number(state.config.booking?.slotIntervalMinutes || 30);
    const bufBefore = state.config.features?.bookingBuffer !== false ? Number(svc.buffer_before_minutes ?? state.config.booking?.bufferBeforeMinutes ?? 0) : 0;
    const bufAfter = state.config.features?.bookingBuffer !== false ? Number(svc.buffer_after_minutes ?? state.config.booking?.bufferAfterMinutes ?? 0) : 0;
    const todayStr = new Date().toISOString().slice(0, 10);
    if (!state.config.booking?.allowPastBooking && date < todayStr) return [];
    if (!state.config.booking?.allowSameDayBooking && date === todayStr) return [];

    const slots = [];
    for (const res of eligibleResources) {
      const fullHoliday = state.holidays.some(
        (h) => h.block_date === date && (!h.resource_id || h.resource_id === res.id) && !h.start_time
      );
      if (fullHoliday) continue;

      const resWins = state.windows.filter((w) => w.resource_id === res.id && w.day_of_week === dow && w.is_available);
      const bizWins = state.windows.filter((w) => !w.resource_id && w.day_of_week === dow && w.is_available);
      const activeWins = resWins.length > 0 ? resWins : bizWins;

      const dayBreaks = state.breaks.filter((b) => (!b.resource_id || b.resource_id === res.id) && b.day_of_week === dow);
      const partialHolidays = state.holidays.filter(
        (h) => h.block_date === date && (!h.resource_id || h.resource_id === res.id) && h.start_time && h.end_time
      );

      for (const win of activeWins) {
        for (let m = toMin(win.start_time); m + duration <= toMin(win.end_time); m += interval) {
          const endM = m + duration;
          if (dayBreaks.some((b) => m < toMin(b.end_time) && endM > toMin(b.start_time))) continue;
          if (partialHolidays.some((h) => m < toMin(h.end_time) && endM > toMin(h.start_time))) continue;

          const startAt = new Date(`${date}T${minToStr(m)}:00`);
          const endAt = new Date(startAt.getTime() + duration * 60000);
          if (startAt.getTime() < Date.now() + Number(state.config.booking?.minimumAdvanceMinutes || 0) * 60000) continue;

          const effS = startAt.getTime() - bufBefore * 60000;
          const effE = endAt.getTime() + bufAfter * 60000;
          const conflicts = state.bookings.filter((b) => {
            if (excludeBookingId && b.id === Number(excludeBookingId)) return false;
            if (b.resource_id !== res.id || !['confirmed', 'pending'].includes(b.status)) return false;
            const bS = new Date(b.start_at).getTime() - (b.buffer_before_minutes || 0) * 60000;
            const bE = new Date(b.end_at).getTime() + (b.buffer_after_minutes || 0) * 60000;
            return effS < bE && effE > bS;
          });

          if (conflicts.length < (res.capacity || 1)) {
            slots.push({
              resourceId: res.id,
              resourceName: res.name,
              startTime: minToStr(m),
              endTime: minToStr(endM),
              startAtUtc: startAt.toISOString(),
              endAtUtc: endAt.toISOString(),
              remainingCapacity: (res.capacity || 1) - conflicts.length,
            });
          }
        }
      }
    }
    return slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }

  function ok(data) {
    return Promise.resolve({ data: { success: true, data } });
  }

  function assertFeature(id) {
    if (!state.config.features?.[id]) {
      const err = new Error(`Feature "${id}" is disabled in current configuration.`);
      err.status = 403;
      err.code = 'FEATURE_DISABLED';
      throw err;
    }
  }

  return {
    isPreviewMock: true,
    async get(url, config = {}) {
      const params = config.params || {};
      const cleanUrl = url.split('?')[0];

      if (cleanUrl === '/health') return ok({ status: 'preview-sandbox' });
      if (cleanUrl === '/config') return ok(state.config);
      if (cleanUrl === '/settings') return ok(state.config);
      if (cleanUrl === '/theme') return ok(state.theme);
      if (cleanUrl === '/services/categories') return ok(state.categories);
      if (cleanUrl === '/services') {
        const list = params.includeInactive === 'true' ? state.services : state.services.filter((s) => s.is_active);
        return ok(list);
      }
      if (cleanUrl === '/resources/types') return ok(state.resourceTypes);
      if (cleanUrl === '/resources') {
        let list = params.includeInactive === 'true' ? state.resources : state.resources.filter((r) => r.is_active);
        if (params.serviceId) list = list.filter((r) => r.service_ids.includes(Number(params.serviceId)));
        return ok(list);
      }
      if (cleanUrl === '/customers') {
        let list = state.customers.map((c) => {
          const cBookings = state.bookings.filter((b) => b.customer_id === c.id);
          return {
            ...c,
            total_bookings: cBookings.length,
            last_booking_at: cBookings[0]?.start_at || null,
          };
        });
        if (params.search) {
          const q = String(params.search).toLowerCase();
          list = list.filter((c) => c.full_name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));
        }
        return ok({ items: list, total: list.length, page: 1, pageSize: 20 });
      }
      if (cleanUrl === '/availability') return ok({ windows: state.windows, breaks: state.breaks });
      if (cleanUrl === '/availability/slots') {
        const slots = computeSlots(params);
        return ok({ date: params.date, timezone: state.config.regional?.timezone || 'UTC', slots });
      }
      if (cleanUrl === '/holidays') return ok(state.holidays);
      if (cleanUrl === '/custom-fields') {
        let list = state.customFields.filter((f) => !f.is_archived);
        if (params.serviceId) list = list.filter((f) => !f.service_id || f.service_id === Number(params.serviceId));
        return ok(list);
      }
      if (cleanUrl === '/bookings/export') {
        assertFeature('csvExport');
        const cols = ['booking_reference', 'status', 'service_name', 'resource_name', 'customer_name', 'customer_email', 'start_at'];
        const sanitize = (v) => {
          let s = v == null ? '' : String(v);
          if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const rows = [cols.join(','), ...state.bookings.map((b) => cols.map((c) => sanitize(b[c])).join(','))];
        return Promise.resolve({ data: rows.join('\r\n') });
      }
      if (cleanUrl === '/bookings') {
        let list = [...state.bookings];
        if (params.reference && params.token) {
          list = list.filter((b) => b.booking_reference === String(params.reference).trim().toUpperCase());
        } else if (params.customerEmail) {
          list = list.filter((b) => b.customer_email.toLowerCase() === String(params.customerEmail).toLowerCase());
        }
        if (params.status) list = list.filter((b) => b.status === params.status);
        if (params.serviceId) list = list.filter((b) => b.service_id === Number(params.serviceId));
        if (params.resourceId) list = list.filter((b) => b.resource_id === Number(params.resourceId));
        if (params.scope === 'upcoming') list = list.filter((b) => new Date(b.start_at) >= new Date() && ['confirmed', 'pending'].includes(b.status));
        if (params.scope === 'previous') list = list.filter((b) => new Date(b.start_at) < new Date());
        if (params.search) {
          const q = String(params.search).toLowerCase();
          list = list.filter((b) => b.booking_reference.toLowerCase().includes(q) || b.customer_name.toLowerCase().includes(q) || b.customer_email.toLowerCase().includes(q));
        }
        list.sort((a, b) => new Date(b.start_at) - new Date(a.start_at));
        const page = Math.max(1, Number(params.page || 1));
        const pageSize = Math.max(1, Number(params.pageSize || 10));
        const sliced = list.slice((page - 1) * pageSize, page * pageSize);
        return ok({ items: sliced, total: list.length, page, pageSize });
      }
      if (cleanUrl.match(/^\/bookings\/\d+\/history$/)) {
        const id = Number(cleanUrl.split('/')[2]);
        return ok({ statusHistory: state.statusHistory[id] || [], rescheduleHistory: state.rescheduleHistory[id] || [] });
      }
      if (cleanUrl.match(/^\/bookings\/[^/]+$/)) {
        const key = cleanUrl.split('/')[2];
        const found = state.bookings.find((b) => String(b.id) === key || b.booking_reference === key.toUpperCase());
        if (!found) throw new Error('Booking not found.');
        return ok(found);
      }
      if (cleanUrl === '/dashboard/stats') {
        const total = state.bookings.length;
        const cancelled = state.bookings.filter((b) => b.status === 'cancelled').length;
        const today = new Date().toISOString().slice(0, 10);
        const popMap = new Map();
        for (const b of state.bookings) {
          const cur = popMap.get(b.service_id) || { id: b.service_id, name: b.service_name, booking_count: 0, revenue_minor_units: 0 };
          cur.booking_count += 1;
          cur.revenue_minor_units += Number(b.price_minor_units || 0);
          popMap.set(b.service_id, cur);
        }
        return ok({
          totalBookings: total,
          todaysBookings: state.bookings.filter((b) => b.start_at.slice(0, 10) === today).length,
          upcomingBookings: state.bookings.filter((b) => new Date(b.start_at) >= new Date() && ['confirmed', 'pending'].includes(b.status)).length,
          pendingBookings: state.bookings.filter((b) => b.status === 'pending').length,
          confirmedBookings: state.bookings.filter((b) => b.status === 'confirmed').length,
          cancelledBookings: cancelled,
          completedBookings: state.bookings.filter((b) => b.status === 'completed').length,
          noShowBookings: state.bookings.filter((b) => b.status === 'no_show').length,
          cancellationRate: total ? Number(((cancelled / total) * 100).toFixed(1)) : 0,
          totalRevenueMinorUnits: state.bookings.filter((b) => ['confirmed', 'completed'].includes(b.status)).reduce((acc, b) => acc + Number(b.price_minor_units || 0), 0),
          popularServices: [...popMap.values()],
        });
      }
      if (cleanUrl === '/dashboard/trends') {
        const map = new Map();
        for (let i = -6; i <= 6; i++) {
          const d = new Date();
          d.setDate(d.getDate() + i);
          const key = d.toISOString().slice(0, 10);
          map.set(key, { date: key, total: 0, confirmed: 0, cancelled: 0, completed: 0 });
        }
        for (const b of state.bookings) {
          const key = b.start_at.slice(0, 10);
          if (!map.has(key)) map.set(key, { date: key, total: 0, confirmed: 0, cancelled: 0, completed: 0 });
          const item = map.get(key);
          item.total += 1;
          if (b.status === 'confirmed') item.confirmed += 1;
          if (b.status === 'cancelled') item.cancelled += 1;
          if (b.status === 'completed') item.completed += 1;
        }
        return ok([...map.values()].sort((a, b) => a.date.localeCompare(b.date)));
      }
      if (cleanUrl === '/dashboard/resource-utilization') {
        return ok(
          state.resources.map((r) => {
            const rBookings = state.bookings.filter((b) => b.resource_id === r.id);
            return {
              id: r.id, name: r.name, capacity: r.capacity,
              total_bookings: rBookings.length,
              booked_minutes: rBookings.filter((b) => ['confirmed', 'completed'].includes(b.status)).reduce((s, b) => s + Number(b.duration_minutes || 0), 0),
            };
          })
        );
      }
      if (cleanUrl === '/audit-logs') {
        return ok({ items: state.auditLogs, total: state.auditLogs.length, page: 1, pageSize: 25 });
      }
      return ok([]);
    },

    async post(url, body = {}) {
      if (url === '/bookings') {
        const slots = computeSlots({ serviceId: body.service_id, resourceId: body.resource_id, date: body.date });
        const matched = slots.find((s) => s.startTime === body.time && (!body.resource_id || s.resourceId === Number(body.resource_id)));
        if (!matched) {
          const err = new Error('The selected time slot is no longer available.');
          err.status = 409;
          throw err;
        }
        const svc = state.services.find((s) => s.id === Number(body.service_id));
        const res = state.resources.find((r) => r.id === matched.resourceId);
        let cust = state.customers.find((c) => c.email.toLowerCase() === String(body.customer?.email || '').toLowerCase());
        if (!cust) {
          cust = { id: state.nextId++, full_name: body.customer?.full_name, email: body.customer?.email, phone: body.customer?.phone || '' };
          state.customers.push(cust);
        }
        const status = state.config.features?.adminApproval || state.config.booking?.confirmationMode === 'manual' ? 'pending' : 'confirmed';
        const ref = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const tok = `tok_${Math.random().toString(36).slice(2, 10)}`;
        const cfSnapshots = state.customFields
          .filter((f) => !f.is_archived && body.custom_fields?.[f.field_key] !== undefined && body.custom_fields?.[f.field_key] !== '')
          .map((f) => ({ field_key: f.field_key, field_label_snapshot: f.label, value_text: String(body.custom_fields[f.field_key]) }));

        const created = {
          id: state.nextId++, booking_reference: ref, service_id: svc.id, service_name: svc.name,
          resource_id: res.id, resource_name: res.name, customer_id: cust.id, customer_name: cust.full_name,
          customer_email: cust.email, customer_phone: cust.phone, location_name: res.location_name,
          start_at: matched.startAtUtc, end_at: matched.endAtUtc, duration_minutes: svc.duration_minutes,
          buffer_before_minutes: svc.buffer_before_minutes || 0, buffer_after_minutes: svc.buffer_after_minutes || 0,
          price_minor_units: svc.price_minor_units, currency: svc.currency, status,
          notes: body.notes || '', ownership_token: tok, custom_fields: cfSnapshots,
        };
        state.bookings.unshift(created);
        state.statusHistory[created.id] = [{ id: state.nextId++, previous_status: null, new_status: status, reason: 'Booking created', actor_id: 'user', created_at: new Date().toISOString() }];
        state.auditLogs.unshift({ id: state.nextId++, action_type: 'booking.created', entity_type: 'booking', entity_id: created.id, new_value: { reference: ref, status }, actor_id: 'user', actor_role: 'customer', created_at: new Date().toISOString() });
        return ok(created);
      }
      if (url.match(/^\/bookings\/\d+\/cancel$/)) {
        assertFeature('cancelBooking');
        const id = Number(url.split('/')[2]);
        const b = state.bookings.find((x) => x.id === id);
        if (!b) throw new Error('Booking not found.');
        const prev = b.status;
        b.status = 'cancelled';
        b.cancellation_reason = body.reason || 'Cancelled';
        state.statusHistory[id] = [...(state.statusHistory[id] || []), { id: state.nextId++, previous_status: prev, new_status: 'cancelled', reason: b.cancellation_reason, actor_id: 'user', created_at: new Date().toISOString() }];
        state.auditLogs.unshift({ id: state.nextId++, action_type: 'booking.cancelled', entity_type: 'booking', entity_id: id, previous_value: { status: prev }, new_value: { status: 'cancelled' }, actor_id: 'user', actor_role: 'user', created_at: new Date().toISOString() });
        return ok(b);
      }
      if (url.match(/^\/bookings\/\d+\/reschedule$/)) {
        assertFeature('rescheduleBooking');
        const id = Number(url.split('/')[2]);
        const b = state.bookings.find((x) => x.id === id);
        if (!b) throw new Error('Booking not found.');
        const slots = computeSlots({ serviceId: b.service_id, resourceId: body.resource_id || b.resource_id, date: body.date, excludeBookingId: b.id });
        const matched = slots.find((s) => s.startTime === body.time);
        if (!matched) {
          const err = new Error('Selected reschedule slot is unavailable.');
          err.status = 409;
          throw err;
        }
        const prevStart = b.start_at;
        b.start_at = matched.startAtUtc;
        b.end_at = matched.endAtUtc;
        b.resource_id = matched.resourceId;
        b.resource_name = matched.resourceName;
        state.rescheduleHistory[id] = [...(state.rescheduleHistory[id] || []), { id: state.nextId++, previous_start_at: prevStart, new_start_at: b.start_at, reason: body.reason || '', created_at: new Date().toISOString() }];
        state.auditLogs.unshift({ id: state.nextId++, action_type: 'booking.rescheduled', entity_type: 'booking', entity_id: id, previous_value: { start_at: prevStart }, new_value: { start_at: b.start_at }, actor_id: 'user', actor_role: 'user', created_at: new Date().toISOString() });
        return ok(b);
      }
      if (url.match(/^\/bookings\/\d+\/(approve|reject)$/)) {
        assertFeature('adminApproval');
        const parts = url.split('/');
        const id = Number(parts[2]);
        const action = parts[3];
        const b = state.bookings.find((x) => x.id === id);
        if (!b) throw new Error('Booking not found.');
        const prev = b.status;
        b.status = action === 'approve' ? 'confirmed' : 'rejected';
        state.statusHistory[id] = [...(state.statusHistory[id] || []), { id: state.nextId++, previous_status: prev, new_status: b.status, reason: body.reason || action, actor_id: 'admin', created_at: new Date().toISOString() }];
        return ok(b);
      }
      if (url === '/services') {
        const cat = state.categories.find((c) => c.id === Number(body.category_id));
        const item = { id: state.nextId++, ...body, category_name: cat?.name || '', is_active: body.is_active === false ? 0 : 1, resource_ids: body.resource_ids || [1] };
        state.services.push(item);
        return ok(item);
      }
      if (url === '/resources') {
        const rt = state.resourceTypes.find((t) => t.id === Number(body.resource_type_id));
        const item = { id: state.nextId++, ...body, resource_type_label: rt?.label || 'Resource', location_name: 'Main Studio', is_active: 1, service_ids: body.service_ids || [] };
        state.resources.push(item);
        return ok(item);
      }
      if (url === '/availability') {
        const item = { id: state.nextId++, ...body, start_time: `${body.start_time}:00`, end_time: `${body.end_time}:00`, is_available: 1 };
        state.windows.push(item);
        return ok(item);
      }
      if (url === '/availability/breaks') {
        const item = { id: state.nextId++, ...body, start_time: `${body.start_time}:00`, end_time: `${body.end_time}:00` };
        state.breaks.push(item);
        return ok(item);
      }
      if (url === '/holidays') {
        const affectedBookings = state.bookings.filter((b) => b.start_at.slice(0, 10) === body.block_date && ['confirmed', 'pending'].includes(b.status));
        const item = { id: state.nextId++, ...body, resource_name: state.resources.find((r) => r.id === Number(body.resource_id))?.name || null };
        state.holidays.push(item);
        return ok({ holiday: item, affectedBookings });
      }
      if (url === '/custom-fields') {
        const item = { id: state.nextId++, ...body, is_archived: 0, is_visible: 1 };
        state.customFields.push(item);
        return ok(item);
      }
      if (url === '/theme/reset') {
        state.theme = JSON.parse(JSON.stringify(defaultTheme));
        return ok(state.theme);
      }
      return ok({});
    },

    async put(url, body = {}) {
      if (url === '/settings') {
        state.config = {
          ...state.config,
          ...body,
          booking: { ...state.config.booking, ...(body.booking || {}) },
          regional: { ...state.config.regional, ...(body.regional || {}) },
          ui: { ...state.config.ui, ...(body.ui || {}) },
          labels: { ...state.config.labels, ...(body.labels || {}) },
        };
        return ok(state.config);
      }
      if (url === '/theme') {
        state.theme = {
          ...state.theme,
          ...body,
          colors: { ...state.theme.colors, ...(body.colors || {}) },
          typography: { ...state.theme.typography, ...(body.typography || {}) },
          radius: { ...state.theme.radius, ...(body.radius || {}) },
          layout: { ...state.theme.layout, ...(body.layout || {}) },
          branding: { ...state.theme.branding, ...(body.branding || {}) },
        };
        return ok(state.theme);
      }
      if (url.startsWith('/services/')) {
        const id = Number(url.split('/')[2]);
        const idx = state.services.findIndex((s) => s.id === id);
        if (idx >= 0) state.services[idx] = { ...state.services[idx], ...body };
        return ok(state.services[idx]);
      }
      if (url.startsWith('/resources/')) {
        const id = Number(url.split('/')[2]);
        const idx = state.resources.findIndex((r) => r.id === id);
        if (idx >= 0) state.resources[idx] = { ...state.resources[idx], ...body };
        return ok(state.resources[idx]);
      }
      if (url.startsWith('/custom-fields/')) {
        const id = Number(url.split('/')[2]);
        const idx = state.customFields.findIndex((f) => f.id === id);
        if (idx >= 0) state.customFields[idx] = { ...state.customFields[idx], ...body };
        return ok(state.customFields[idx]);
      }
      return ok(body);
    },

    async patch(url, body = {}) {
      if (url.match(/^\/bookings\/\d+\/status$/)) {
        const id = Number(url.split('/')[2]);
        const b = state.bookings.find((x) => x.id === id);
        if (!b) throw new Error('Booking not found.');
        const prev = b.status;
        b.status = body.status;
        state.statusHistory[id] = [...(state.statusHistory[id] || []), { id: state.nextId++, previous_status: prev, new_status: b.status, reason: body.reason || 'Updated', actor_id: 'admin', created_at: new Date().toISOString() }];
        return ok(b);
      }
      return ok(body);
    },

    async delete(url) {
      if (url.startsWith('/services/')) {
        const id = Number(url.split('/')[2]);
        const s = state.services.find((x) => x.id === id);
        if (s) s.is_active = 0;
        return ok({ id, deactivated: true });
      }
      if (url.startsWith('/resources/')) {
        const id = Number(url.split('/')[2]);
        const r = state.resources.find((x) => x.id === id);
        if (r) r.is_active = 0;
        return ok({ id, deactivated: true });
      }
      if (url.startsWith('/availability/breaks/')) {
        const id = Number(url.split('/')[3]);
        state.breaks = state.breaks.filter((b) => b.id !== id);
        return ok({ deleted: true });
      }
      if (url.startsWith('/holidays/')) {
        const id = Number(url.split('/')[2]);
        state.holidays = state.holidays.filter((h) => h.id !== id);
        return ok({ deleted: true });
      }
      if (url.startsWith('/custom-fields/')) {
        const id = Number(url.split('/')[2]);
        state.customFields = state.customFields.filter((f) => f.id !== id);
        return ok({ deleted: true });
      }
      return ok({ deleted: true });
    },
  };
}
