import { sha256Hex } from '../utils/tokens.js';

export function createCalendarSyncService({ repos, calendarProvider }) {
  async function syncBooking(booking) {
    if (!calendarProvider || !calendarProvider.isConfigured) {
      return { skipped: true, reason: 'Google Calendar credentials not configured.' };
    }
    const connections = await repos.calendar.listConnections(booking.tenant_id);
    const activeConns = connections.filter((c) => c.status === 'connected');
    if (!activeConns.length) return { skipped: true, reason: 'No active calendar connections.' };

    const synced = [];
    for (const item of booking.items || []) {
      const matchingConns = activeConns.filter(
        (c) =>
          (!c.staff_id || Number(c.staff_id) === Number(item.staff_id)) &&
          (!c.branch_id || Number(c.branch_id) === Number(booking.branch_id))
      );
      for (const conn of matchingConns) {
        const payload = {
          calendarId: conn.external_calendar_id,
          summary: `${item.service_name_snapshot} (${booking.reference_code})`,
          description: `Customer: ${booking.customer_first_name} ${booking.customer_last_name || ''}\nStatus: ${booking.status}`,
          startAt: item.start_at,
          endAt: item.end_at,
          timeZone: booking.timezone,
        };
        const syncHash = sha256Hex(JSON.stringify(payload));
        const existingMap = await repos.calendar.getMapping(item.id, conn.id);

        try {
          if (existingMap && existingMap.sync_hash === syncHash && existingMap.sync_status === 'synced') {
            continue;
          }
          if (existingMap && existingMap.external_event_id && existingMap.sync_status !== 'deleted') {
            await calendarProvider.updateEvent({ externalEventId: existingMap.external_event_id, ...payload });
            await repos.calendar.upsertMapping({
              booking_item_id: item.id,
              connection_id: conn.id,
              external_event_id: existingMap.external_event_id,
              sync_hash: syncHash,
              sync_status: 'synced',
            });
            synced.push(existingMap.external_event_id);
          } else {
            const res = await calendarProvider.createEvent(payload);
            if (!res.skipped && res.externalEventId) {
              await repos.calendar.upsertMapping({
                booking_item_id: item.id,
                connection_id: conn.id,
                external_event_id: res.externalEventId,
                sync_hash: syncHash,
                sync_status: 'synced',
              });
              synced.push(res.externalEventId);
            }
          }
        } catch (err) {
          await repos.calendar.upsertMapping({
            booking_item_id: item.id,
            connection_id: conn.id,
            external_event_id: existingMap?.external_event_id || 'pending',
            sync_hash: syncHash,
            sync_status: 'error',
            last_error: err.message,
          });
        }
      }
    }
    return { skipped: false, synced };
  }

  async function deleteBookingEvents(booking) {
    if (!calendarProvider || !calendarProvider.isConfigured) {
      return { skipped: true };
    }
    const connections = await repos.calendar.listConnections(booking.tenant_id);
    for (const item of booking.items || []) {
      for (const conn of connections) {
        const existingMap = await repos.calendar.getMapping(item.id, conn.id);
        if (existingMap && existingMap.external_event_id && existingMap.sync_status !== 'deleted') {
          try {
            await calendarProvider.deleteEvent({
              calendarId: conn.external_calendar_id,
              externalEventId: existingMap.external_event_id,
            });
            await repos.calendar.upsertMapping({
              booking_item_id: item.id,
              connection_id: conn.id,
              external_event_id: existingMap.external_event_id,
              sync_hash: existingMap.sync_hash,
              sync_status: 'deleted',
            });
          } catch (err) {
            await repos.calendar.upsertMapping({
              booking_item_id: item.id,
              connection_id: conn.id,
              external_event_id: existingMap.external_event_id,
              sync_hash: existingMap.sync_hash,
              sync_status: 'error',
              last_error: err.message,
            });
          }
        }
      }
    }
    return { skipped: false };
  }

  return { syncBooking, deleteBookingEvents };
}
