/**
 * Real-time Server-Sent Events (SSE) hub for authorized booking and notification updates.
 * Enforces strict tenant, user, and branch scoping on every emitted event and supports
 * Last-Event-ID replay from a bounded ring buffer for reconnect recovery.
 */
export function createRealtimeEventBus({ bufferSize = 250, heartbeatMs = 25000 } = {}) {
  let seq = 0;
  const clients = new Set();
  const buffer = [];

  function matchesSubscription(client, evt) {
    if (String(client.tenantId) !== String(evt.tenantId || 'default')) return false;
    if (client.scope === 'admin') {
      if (client.branchIds && client.branchIds.length > 0 && evt.branchId) {
        return client.branchIds.map(Number).includes(Number(evt.branchId));
      }
      return true;
    }
    if (client.scope === 'staff') {
      if (evt.staffExternalId && client.userId && String(evt.staffExternalId) === String(client.userId)) return true;
      if (evt.branchId && client.branchIds && client.branchIds.length > 0 && client.branchIds.map(Number).includes(Number(evt.branchId))) {
        return evt.audience === 'staff' || evt.audience === 'branch';
      }
      return false;
    }
    // Customer scope: strictly scoped to own customer ID
    return Boolean(client.customerId && evt.customerId && String(client.customerId) === String(evt.customerId));
  }

  function formatSseMessage(evt) {
    return `id: ${evt.id}\nevent: ${evt.event}\ndata: ${JSON.stringify(evt.data)}\n\n`;
  }

  function publish({
    tenantId = 'default',
    event = 'booking.updated',
    data = {},
    branchId = null,
    customerId = null,
    staffExternalId = null,
    audience = 'customer',
  }) {
    seq += 1;
    const evt = {
      id: seq,
      tenantId: String(tenantId || 'default'),
      branchId: branchId != null ? Number(branchId) : null,
      customerId: customerId != null ? String(customerId) : null,
      staffExternalId: staffExternalId != null ? String(staffExternalId) : null,
      audience,
      event,
      data: { ...data, timestamp: new Date().toISOString() },
    };

    buffer.push(evt);
    if (buffer.length > bufferSize) buffer.shift();

    const frame = formatSseMessage(evt);
    for (const client of clients) {
      if (!matchesSubscription(client, evt)) continue;
      try {
        client.res.write(frame);
      } catch {
        clients.delete(client);
      }
    }
    return evt;
  }

  function subscribe(req, res, { tenantId, scope, userId, customerId, branchIds = null }) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const client = {
      res,
      tenantId: String(tenantId || 'default'),
      scope, // 'customer' | 'staff' | 'admin'
      userId: userId ? String(userId) : null,
      customerId: customerId ? String(customerId) : null,
      branchIds: Array.isArray(branchIds) && branchIds.length ? branchIds.map(Number) : null,
    };
    clients.add(client);

    res.write(`event: connected\ndata: ${JSON.stringify({ scope, latestEventId: seq })}\n\n`);

    // Replay missed events if client reconnected with Last-Event-ID
    const lastId = Number(req.headers['last-event-id'] || req.query?.lastEventId || 0);
    if (lastId > 0) {
      for (const evt of buffer) {
        if (evt.id > lastId && matchesSubscription(client, evt)) {
          res.write(formatSseMessage(evt));
        }
      }
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        clearInterval(heartbeat);
        clients.delete(client);
      }
    }, heartbeatMs);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    const cleanup = () => {
      clearInterval(heartbeat);
      clients.delete(client);
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
    return cleanup;
  }

  function getStats() {
    return { activeConnections: clients.size, bufferedEvents: buffer.length, latestEventId: seq };
  }

  return { publish, subscribe, getStats };
}
