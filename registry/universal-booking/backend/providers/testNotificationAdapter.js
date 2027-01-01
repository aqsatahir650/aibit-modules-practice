/**
 * Isolated test-only notification adapter that records delivered notifications in memory for assertions
 * and can simulate transient failures to test retry/deduplication behavior.
 */
export function createTestNotificationAdapter({ failFirstAttempts = 0 } = {}) {
  const sent = [];
  const attemptCounts = new Map();

  return {
    name: 'test_notification_adapter',
    isConfigured: true,
    sent,
    async send(message) {
      const key = message.dedupeKey || `${message.eventKey}:${message.recipient}`;
      const count = (attemptCounts.get(key) || 0) + 1;
      attemptCounts.set(key, count);
      if (count <= failFirstAttempts) {
        throw new Error(`Simulated transient delivery error on attempt ${count}`);
      }
      sent.push({ ...message, deliveredAt: new Date().toISOString() });
      return {
        delivered: true,
        providerMessageId: `test_msg_${sent.length}`,
      };
    },
  };
}
