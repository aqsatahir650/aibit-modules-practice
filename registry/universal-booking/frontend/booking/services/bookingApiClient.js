const inflightGets = new Map();

function authCacheKey(headers = {}) {
  return [
    headers['x-dev-auth-role'] || '',
    headers.Authorization || headers.authorization || '',
    headers['x-booking-guest-token'] || '',
    headers['x-booking-cart-session'] || '',
  ].join('|');
}

export function createBookingApiClient({ apiBaseUrl = '/api/v1/booking', getHeaders = () => ({}) } = {}) {
  async function executeRequest(path, { method = 'GET', body = null, headers = {} } = {}) {
    const res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...getHeaders(),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      if (!res.ok) throw new Error(text || `Request failed (${res.status})`);
      if (contentType.includes('text/html')) {
        throw new Error('Authentication required.');
      }
      return text;
    }
    const json = await res.json();
    if (!res.ok || json.success === false) {
      const err = new Error(json?.error?.message || `Request failed (${res.status})`);
      err.code = json?.error?.code;
      err.status = res.status;
      throw err;
    }
    return json.data;
  }

  async function request(path, options = {}) {
    const method = options.method || 'GET';
    if (method !== 'GET') {
      return executeRequest(path, options);
    }
    const mergedHeaders = { ...getHeaders(), ...(options.headers || {}) };
    const key = `${apiBaseUrl}|${path}|${authCacheKey(mergedHeaders)}`;
    const existing = inflightGets.get(key);
    if (existing) return existing;
    const pending = executeRequest(path, options).finally(() => {
      if (inflightGets.get(key) === pending) inflightGets.delete(key);
    });
    inflightGets.set(key, pending);
    return pending;
  }

  return {
    request,
    getPublicConfig: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.branchId) qs.set('branchId', params.branchId);
      if (params.presetKey) qs.set('presetKey', params.presetKey);
      const q = qs.toString();
      return request(`/config${q ? `?${q}` : ''}`);
    },
    listPresets: () => request('/presets'),
    getBranches: () => request('/branches'),
    getCatalog: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.branchId) qs.set('branchId', params.branchId);
      if (params.categoryId) qs.set('categoryId', params.categoryId);
      const q = qs.toString();
      return request(`/catalog${q ? `?${q}` : ''}`);
    },
    getStaff: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.branchId) qs.set('branchId', params.branchId);
      if (params.serviceId) qs.set('serviceId', params.serviceId);
      const q = qs.toString();
      return request(`/staff${q ? `?${q}` : ''}`);
    },
    getResources: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.branchId) qs.set('branchId', params.branchId);
      if (params.serviceId) qs.set('serviceId', params.serviceId);
      const q = qs.toString();
      return request(`/resources${q ? `?${q}` : ''}`);
    },
    getAvailableSlots: (params) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      return request(`/availability/slots?${qs.toString()}`);
    },
    getTogetherSchedules: (payload) => request('/availability/together', { method: 'POST', body: payload }),
    getAvailabilityCalendar: (params) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') {
          qs.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
        }
      });
      return request(`/availability/calendar?${qs.toString()}`);
    },
    discoverAvailability: (params) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      return request(`/availability/discover?${qs.toString()}`);
    },
    checkOvernight: (params) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      return request(`/availability/overnight?${qs.toString()}`);
    },
    searchOvernightRooms: (params) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      return request(`/availability/overnight/search?${qs.toString()}`);
    },
    calculateQuote: (payload) => request('/pricing/quote', { method: 'POST', body: payload }),
    createHold: (payload) => request('/holds', { method: 'POST', body: payload }),
    replaceHold: (payload) => request('/holds/replace', { method: 'POST', body: payload }),
    releaseHold: (holdToken) => request(`/holds/${encodeURIComponent(holdToken)}`, { method: 'DELETE' }),
    createBooking: (payload, idempotencyKey) =>
      request('/bookings', {
        method: 'POST',
        body: payload,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      }),
    getBooking: (id, guestToken = null) =>
      request(`/bookings/${id}`, {
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    downloadBookingIcs: (id, guestToken = null) =>
      request(`/bookings/${id}/ics`, {
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    listMyBookings: (params = {}) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      const q = qs.toString();
      return request(`/bookings/my${q ? `?${q}` : ''}`);
    },
    listMyNotifications: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.unreadOnly) qs.set('unreadOnly', 'true');
      const q = qs.toString();
      return request(`/notifications/my${q ? `?${q}` : ''}`);
    },
    markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
    rescheduleBooking: (id, payload, guestToken = null) =>
      request(`/bookings/${id}/reschedule`, {
        method: 'POST',
        body: payload,
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    cancelBooking: (id, payload, guestToken = null) =>
      request(`/bookings/${id}/cancel`, {
        method: 'POST',
        body: payload,
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    verifyGuest: (payload) => request('/bookings/guest-verify', { method: 'POST', body: payload }),
    createRecurringSeries: (payload) => request('/recurring', { method: 'POST', body: payload }),
    listMySeries: () => request('/recurring/my'),
    cancelSeries: (ruleId, payload) => request(`/recurring/${ruleId}/cancel`, { method: 'POST', body: payload }),
    listPackages: () => request('/packages'),
    listMyPackages: () => request('/packages/my'),
    purchasePackage: (packageId) => request('/packages/purchase', { method: 'POST', body: { packageId } }),
    listGroupSessions: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.branchId) qs.set('branchId', params.branchId);
      if (params.serviceId) qs.set('serviceId', params.serviceId);
      const q = qs.toString();
      return request(`/groups/sessions${q ? `?${q}` : ''}`);
    },
    joinWaitlist: (payload) => request('/waitlist', { method: 'POST', body: payload }),
    listWaitlist: () => request('/waitlist/my'),
    listMyWaitlist: () => request('/waitlist/my'),
    diagnoseAvailability: (params = {}) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      return request(`/availability/diagnose?${qs.toString()}`);
    },
    getCart: (sessionKey = null, branchId = null) => {
      const qs = new URLSearchParams();
      if (branchId) qs.set('branchId', String(branchId));
      return request(`/cart${qs.toString() ? `?${qs.toString()}` : ''}`, {
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      });
    },
    addCartItem: (item, sessionKey = null, branchId = null) =>
      request('/cart/items', {
        method: 'POST',
        body: { ...item, branchId },
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      }),
    updateCartItem: (itemId, patch, sessionKey = null, options = {}) =>
      request(`/cart/items/${itemId}`, {
        method: 'PATCH',
        body: {
          ...patch,
          ...(options.branchId ? { branchId: options.branchId } : {}),
          ...(options.excludeHoldToken ? { excludeHoldToken: options.excludeHoldToken } : {}),
          ...(options.strictValidate !== undefined ? { strictValidate: options.strictValidate } : {}),
        },
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      }),
    removeCartItem: (itemId, sessionKey = null) =>
      request(`/cart/items/${itemId}`, {
        method: 'DELETE',
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      }),
    clearCart: (sessionKey = null) =>
      request('/cart', {
        method: 'DELETE',
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      }),
    mergeCart: (guestSessionKey) =>
      request('/cart/merge', {
        method: 'POST',
        body: { guestSessionKey },
        headers: guestSessionKey ? { 'x-booking-cart-session': guestSessionKey } : {},
      }),
    revalidateCart: (sessionKey = null, options = {}) =>
      request('/cart/revalidate', {
        method: 'POST',
        body: {
          ...(options.branchId ? { branchId: options.branchId } : {}),
          ...(options.couponCode ? { couponCode: options.couponCode } : {}),
          ...(options.excludeHoldToken ? { excludeHoldToken: options.excludeHoldToken } : {}),
        },
        headers: sessionKey ? { 'x-booking-cart-session': sessionKey } : {},
      }),
    getCancellationPreview: (bookingId, guestToken = null) =>
      request(`/bookings/${bookingId}/cancel-preview`, {
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    getBookingInvoice: (bookingId, guestToken = null) =>
      request(`/bookings/${bookingId}/invoice`, {
        headers: guestToken ? { 'x-booking-guest-token': guestToken } : {},
      }),
    listMemberships: () => request('/memberships'),
    listMyMemberships: () => request('/memberships/my'),
    listMyFavorites: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.targetType) qs.set('targetType', String(params.targetType));
      const q = qs.toString();
      return request(`/favorites/my${q ? `?${q}` : ''}`);
    },
    addFavorite: (targetType, targetId) =>
      request('/favorites', { method: 'POST', body: { targetType, targetId } }),
    removeFavorite: (targetType, targetId) =>
      request(`/favorites/${encodeURIComponent(targetType)}/${encodeURIComponent(String(targetId))}`, {
        method: 'DELETE',
      }),
    listReviews: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.serviceId) qs.set('serviceId', String(params.serviceId));
      if (params.staffId) qs.set('staffId', String(params.staffId));
      const q = qs.toString();
      return request(`/reviews${q ? `?${q}` : ''}`);
    },
    listMyReviews: () => request('/reviews/my'),
    submitReview: (payload) => request('/reviews', { method: 'POST', body: payload }),
    getEventsStreamUrl: () => `${apiBaseUrl}/events/stream`,
  };
}
