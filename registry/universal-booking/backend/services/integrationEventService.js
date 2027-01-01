/**
 * Durable event emitter & adapter dispatcher for optional future modules
 * (Inventory, Accounting, CRM, Marketing, HR/Payroll, Support).
 *
 * Integrations are strictly optional: missing subscribers never fail booking mutations.
 */
export function createIntegrationEventService({
  repos,
  subscribers = [],
  resolveTenantFeatures = null,
}) {
  const handlers = new Map(); // eventName | '*' -> Set<fn>

  for (const sub of subscribers) {
    if (sub && typeof sub.handle === 'function') {
      const events = Array.isArray(sub.events) ? sub.events : ['*'];
      for (const evt of events) registerHandler(evt, sub.handle);
    }
  }

  function registerHandler(eventName, fn) {
    if (typeof fn !== 'function') return () => {};
    const key = String(eventName || '*');
    if (!handlers.has(key)) handlers.set(key, new Set());
    handlers.get(key).add(fn);
    return () => handlers.get(key)?.delete(fn);
  }

  async function emit({
    tenantId = 'default',
    branchId = null,
    eventName,
    entityType = 'booking',
    entityId,
    idempotencyKey = null,
    payload = {},
  }) {
    const key = idempotencyKey || `${eventName}:${entityType}:${entityId}:${Date.now()}`;
    let stored = null;
    if (repos?.integrationEvents?.enqueue) {
      stored = await repos.integrationEvents.enqueue({
        tenant_id: tenantId,
        branch_id: branchId,
        event_name: eventName,
        entity_type: entityType,
        entity_id: String(entityId),
        idempotency_key: key,
        payload_json: payload,
      });
    }
    // Attempt immediate best-effort dispatch to registered in-process optional module adapters
    if (stored?.status === 'delivered') return stored;
    const targets = [
      ...(handlers.get(eventName) || []),
      ...(handlers.get('*') || []),
    ];
    if (targets.length && stored?.id) {
      try {
        for (const fn of targets) {
          await fn({ tenantId, branchId, eventName, entityType, entityId, idempotencyKey: key, payload });
        }
        await repos.integrationEvents.markDelivered(stored.id);
      } catch (err) {
        await repos.integrationEvents.markFailed(stored.id, err.message);
      }
    }
    return stored;
  }

  async function dispatchPending(batchSize = 25) {
    if (!repos?.integrationEvents?.listPending) return { processed: 0, delivered: 0, failed: 0, skippedDisabled: 0 };
    const pending = await repos.integrationEvents.listPending(batchSize);
    const stats = { processed: 0, delivered: 0, failed: 0, skippedDisabled: 0 };
    for (const evt of pending) {
      if (resolveTenantFeatures) {
        const tenantFeatures = await resolveTenantFeatures(evt.tenant_id);
        if (tenantFeatures && tenantFeatures['integration-events'] === false) {
          stats.skippedDisabled += 1;
          continue;
        }
      }
      const targets = [
        ...(handlers.get(evt.event_name) || []),
        ...(handlers.get('*') || []),
      ];
      if (!targets.length) continue;
      stats.processed += 1;
      try {
        for (const fn of targets) {
          await fn({
            tenantId: evt.tenant_id,
            branchId: evt.branch_id,
            eventName: evt.event_name,
            entityType: evt.entity_type,
            entityId: evt.entity_id,
            idempotencyKey: evt.idempotency_key,
            payload: evt.payload_json,
          });
        }
        await repos.integrationEvents.markDelivered(evt.id);
        stats.delivered += 1;
      } catch (err) {
        await repos.integrationEvents.markFailed(evt.id, err.message);
        stats.failed += 1;
      }
    }
    return stats;
  }

  return { registerHandler, emit, dispatchPending };
}
