/**
 * Optional Google Calendar Provider Adapter.
 * Missing credentials gracefully skip external sync without affecting bookings.
 */
export function createGoogleCalendarAdapter(config = {}) {
  const clientId = config.clientId || process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = config.clientSecret || process.env.GOOGLE_CLIENT_SECRET || '';
  const refreshToken = config.refreshToken || process.env.GOOGLE_REFRESH_TOKEN || '';
  const isConfigured = Boolean(clientId && clientSecret && refreshToken);

  return {
    name: 'google',
    isConfigured,
    async createEvent({ calendarId, summary, description, startAt, endAt, timeZone }) {
      if (!isConfigured) {
        return { skipped: true, reason: 'Google Calendar credentials not configured.' };
      }
      const token = await fetchAccessToken({ clientId, clientSecret, refreshToken });
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || 'primary')}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary,
            description,
            start: { dateTime: new Date(startAt).toISOString(), timeZone: timeZone || 'UTC' },
            end: { dateTime: new Date(endAt).toISOString(), timeZone: timeZone || 'UTC' },
          }),
        }
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Google Calendar createEvent failed (${res.status}): ${text}`);
      }
      const data = await res.json();
      return { skipped: false, externalEventId: data.id };
    },
    async updateEvent({ calendarId, externalEventId, summary, description, startAt, endAt, timeZone }) {
      if (!isConfigured) {
        return { skipped: true, reason: 'Google Calendar credentials not configured.' };
      }
      const token = await fetchAccessToken({ clientId, clientSecret, refreshToken });
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || 'primary')}/events/${encodeURIComponent(externalEventId)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary,
            description,
            start: { dateTime: new Date(startAt).toISOString(), timeZone: timeZone || 'UTC' },
            end: { dateTime: new Date(endAt).toISOString(), timeZone: timeZone || 'UTC' },
          }),
        }
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Google Calendar updateEvent failed (${res.status}): ${text}`);
      }
      return { skipped: false, externalEventId };
    },
    async deleteEvent({ calendarId, externalEventId }) {
      if (!isConfigured) {
        return { skipped: true, reason: 'Google Calendar credentials not configured.' };
      }
      const token = await fetchAccessToken({ clientId, clientSecret, refreshToken });
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId || 'primary')}/events/${encodeURIComponent(externalEventId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok && res.status !== 404 && res.status !== 410) {
        const text = await res.text();
        throw new Error(`Google Calendar deleteEvent failed (${res.status}): ${text}`);
      }
      return { skipped: false, deleted: true };
    },
    async fetchBusyIntervals({ calendarId, timeMin, timeMax }) {
      if (!isConfigured) {
        return { skipped: true, busy: [] };
      }
      const token = await fetchAccessToken({ clientId, clientSecret, refreshToken });
      const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          timeMin: new Date(timeMin).toISOString(),
          timeMax: new Date(timeMax).toISOString(),
          items: [{ id: calendarId || 'primary' }],
        }),
      });
      if (!res.ok) {
        throw new Error(`Google Calendar freeBusy failed (${res.status})`);
      }
      const data = await res.json();
      const busy = data.calendars?.[calendarId || 'primary']?.busy || [];
      return { skipped: false, busy };
    },
  };
}

async function fetchAccessToken({ clientId, clientSecret, refreshToken }) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed (${res.status})`);
  }
  const data = await res.json();
  return data.access_token;
}

export function createMockGoogleCalendarAdapter() {
  const events = new Map();
  let seq = 1;
  return {
    name: 'google_mock',
    isConfigured: true,
    events,
    async createEvent({ calendarId, summary, description, startAt, endAt, timeZone }) {
      const id = `gcal_evt_${seq++}`;
      events.set(id, { id, calendarId, summary, description, startAt, endAt, timeZone });
      return { skipped: false, externalEventId: id };
    },
    async updateEvent({ calendarId, externalEventId, summary, description, startAt, endAt, timeZone }) {
      if (!events.has(externalEventId)) {
        throw new Error(`External event ${externalEventId} not found`);
      }
      events.set(externalEventId, { id: externalEventId, calendarId, summary, description, startAt, endAt, timeZone });
      return { skipped: false, externalEventId };
    },
    async deleteEvent({ externalEventId }) {
      events.delete(externalEventId);
      return { skipped: false, deleted: true };
    },
    async fetchBusyIntervals() {
      return { skipped: false, busy: [] };
    },
  };
}
