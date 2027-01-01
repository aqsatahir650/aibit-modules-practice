export function createReminderWorker({
  repos,
  notificationOutboxService,
  integrationEventService = null,
  features = null,
  resolveTenantFeatures = null,
  batchSize = 25,
}) {
  let inFlight = false;
  let stopped = false;

  const isGloballyEnabled = (key) => !features || features[key] !== false;

  async function runOnce() {
    if (inFlight || stopped) {
      return { skipped: true, reason: stopped ? 'worker_stopped' : 'previous_tick_in_flight' };
    }
    inFlight = true;
    try {
      const expiredHolds = await repos.booking.expireStaleHolds(new Date());
      const outboxStats =
        notificationOutboxService && (resolveTenantFeatures || isGloballyEnabled('booking-reminders'))
          ? await notificationOutboxService.processDueOutbox(batchSize)
          : { processed: 0, sent: 0, failed: 0, skipped: !notificationOutboxService || !isGloballyEnabled('booking-reminders') };
      const integrationStats =
        integrationEventService && (resolveTenantFeatures || isGloballyEnabled('integration-events'))
          ? await integrationEventService.dispatchPending(batchSize)
          : { processed: 0, delivered: 0, failed: 0, skipped: !integrationEventService || !isGloballyEnabled('integration-events') };
      return {
        expiredHolds,
        outbox: outboxStats,
        integrationEvents: integrationStats,
        ranAt: new Date().toISOString(),
      };
    } finally {
      inFlight = false;
    }
  }

  function start(intervalMs = 15000) {
    stopped = false;
    const timer = setInterval(() => {
      runOnce().catch(() => {});
    }, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }

  return { runOnce, start };
}
