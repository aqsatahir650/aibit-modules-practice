export function createStaffApiClient(bookingApi) {
  return {
    getSchedule: (params = {}) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
      });
      const q = qs.toString();
      return bookingApi.request(`/staff-portal/schedule${q ? `?${q}` : ''}`);
    },
    updateStatus: (bookingId, status, reason = '') =>
      bookingApi.request(`/staff-portal/bookings/${bookingId}/status`, {
        method: 'POST',
        body: { status, reason },
      }),
    saveItemNotes: (bookingId, itemId, notes) =>
      bookingApi.request(`/staff-portal/bookings/${bookingId}/items/${itemId}/notes`, {
        method: 'POST',
        body: { notes },
      }),
    updateItemStatus: (bookingId, itemId, payload) =>
      bookingApi.request(`/staff-portal/bookings/${bookingId}/items/${itemId}/status`, {
        method: 'POST',
        body: payload,
      }),
    requestTimeOff: (payload) =>
      bookingApi.request('/staff-portal/time-off', {
        method: 'POST',
        body: payload,
      }),
    getSummary: () => bookingApi.request('/staff-portal/summary'),
  };
}
