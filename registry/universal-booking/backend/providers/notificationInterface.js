/**
 * Optional Notification Provider Interface.
 * Handles email, in_app, and web_push delivery without requiring SMTP or push credentials.
 */
export function createNoopNotificationProvider() {
  return {
    name: 'outbox_only',
    isConfigured: false,
    async send({ channel, recipient, subject, body, eventKey }) {
      return {
        delivered: true,
        channel,
        recipient,
        eventKey,
        subject,
        providerMessageId: `outbox_${Date.now()}`,
        note: 'Recorded in persistent notification outbox (no external SMTP/push configured).',
      };
    },
  };
}
