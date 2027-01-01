export function createNotificationOutboxService({
  repos,
  notificationProvider,
  settings,
  resolveTenantFeatures = null,
}) {
  const DEFAULT_TEMPLATES = {
    'booking.created': {
      subject: 'Booking received ({{referenceCode}})',
      body: 'Hello {{customerName}}, we received your booking {{referenceCode}} scheduled for {{startAt}}.',
    },
    'booking.confirmed': {
      subject: 'Booking confirmed ({{referenceCode}})',
      body: 'Hello {{customerName}}, your booking {{referenceCode}} is confirmed for {{startAt}}.',
    },
    'booking.rejected': {
      subject: 'Booking update ({{referenceCode}})',
      body: 'Hello {{customerName}}, your booking {{referenceCode}} could not be approved.',
    },
    'booking.rescheduled': {
      subject: 'Booking rescheduled ({{referenceCode}})',
      body: 'Hello {{customerName}}, your booking {{referenceCode}} has moved to {{startAt}}.',
    },
    'booking.cancelled': {
      subject: 'Booking cancelled ({{referenceCode}})',
      body: 'Hello {{customerName}}, your booking {{referenceCode}} has been cancelled.',
    },
    'booking.reminder': {
      subject: 'Upcoming appointment reminder ({{referenceCode}})',
      body: 'Reminder: your appointment {{referenceCode}} begins at {{startAt}}.',
    },
    'booking.completed': {
      subject: 'Thank you for visiting ({{referenceCode}})',
      body: 'Hello {{customerName}}, your appointment {{referenceCode}} is marked completed.',
    },
    'booking.no_show': {
      subject: 'Missed appointment notice ({{referenceCode}})',
      body: 'Hello {{customerName}}, your appointment {{referenceCode}} was recorded as a no-show.',
    },
    'waitlist.available': {
      subject: 'Spot available on waitlist',
      body: 'A slot opened for {{desiredDate}}. Claim window expires at {{claimExpiresAt}}.',
    },
  };

  function renderTemplate(str, vars) {
    return String(str).replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
  }

  async function enqueueBookingLifecycleEvent(eventKey, booking, scheduledFor = new Date()) {
    const dedupeKey = `${eventKey}:${booking.id}:${new Date(booking.updated_at || Date.now()).getTime()}`;
    await repos.notifications.enqueueOutbox({
      tenant_id: booking.tenant_id,
      booking_id: booking.id,
      event_key: eventKey,
      channel: 'email',
      recipient: booking.customer_email,
      dedupe_key: dedupeKey,
      scheduled_for: scheduledFor,
      payload_json: {
        referenceCode: booking.reference_code,
        customerName: `${booking.customer_first_name} ${booking.customer_last_name || ''}`.trim(),
        startAt: new Date(booking.start_at).toISOString(),
      },
    });
  }

  async function scheduleUpcomingReminders(booking) {
    const intervals = booking.policy_snapshot_json?.reminder_intervals_json || settings.reminderIntervalsHours || [24, 1];
    const startMs = new Date(booking.start_at).getTime();
    for (const hours of intervals) {
      const sendAt = new Date(startMs - Number(hours) * 3600000);
      if (sendAt.getTime() > Date.now()) {
        await repos.notifications.enqueueOutbox({
          tenant_id: booking.tenant_id,
          booking_id: booking.id,
          event_key: 'booking.reminder',
          channel: 'email',
          recipient: booking.customer_email,
          dedupe_key: `reminder:${booking.id}:${hours}h:${startMs}`,
          scheduled_for: sendAt,
          payload_json: {
            referenceCode: booking.reference_code,
            customerName: `${booking.customer_first_name} ${booking.customer_last_name || ''}`.trim(),
            startAt: new Date(booking.start_at).toISOString(),
            hoursBefore: hours,
          },
        });
      }
    }
  }

  async function enqueueDirect({ tenantId, eventKey, channel = 'email', recipient, dedupeKey, payload }) {
    await repos.notifications.enqueueOutbox({
      tenant_id: tenantId,
      booking_id: null,
      event_key: eventKey,
      channel,
      recipient,
      dedupe_key: dedupeKey,
      scheduled_for: new Date(),
      payload_json: payload,
    });
  }

  async function processDueOutbox(batchSize = 25) {
    const due = await repos.notifications.fetchDueOutbox(batchSize);
    const results = { processed: 0, sent: 0, failed: 0, skippedDisabled: 0 };
    for (const job of due) {
      if (resolveTenantFeatures) {
        const tenantFeatures = await resolveTenantFeatures(job.tenant_id);
        if (tenantFeatures && tenantFeatures['booking-reminders'] === false) {
          results.skippedDisabled += 1;
          continue;
        }
      }
      results.processed += 1;
      try {
        const customTemplates = await repos.notifications.listTemplates(job.tenant_id);
        const tpl =
          customTemplates.find((t) => t.event_key === job.event_key && t.channel === job.channel && t.is_active) ||
          DEFAULT_TEMPLATES[job.event_key] || { subject: job.event_key, body_template: JSON.stringify(job.payload_json) };

        const subject = renderTemplate(tpl.subject, job.payload_json || {});
        const body = renderTemplate(tpl.body_template || tpl.body, job.payload_json || {});

        await notificationProvider.send({
          channel: job.channel,
          recipient: job.recipient,
          eventKey: job.event_key,
          dedupeKey: job.dedupe_key,
          subject,
          body,
          payload: job.payload_json,
        });

        await repos.notifications.markOutboxSent(job.id);
        results.sent += 1;
      } catch (err) {
        await repos.notifications.markOutboxFailed(job.id, {
          attempts: Number(job.attempts || 0),
          maxAttempts: Number(job.max_attempts || 5),
          error: err.message,
        });
        results.failed += 1;
      }
    }
    return results;
  }

  return {
    enqueueBookingLifecycleEvent,
    scheduleUpcomingReminders,
    enqueueDirect,
    processDueOutbox,
  };
}
