import crypto from 'node:crypto';

/**
 * Isolated test-only payment adapter for automated testing and local payment flow simulation.
 * Never collect or store raw card details.
 */
export function createTestPaymentAdapter({ webhookSecret = 'test_webhook_secret' } = {}) {
  return {
    name: 'test_payment_adapter',
    isConfigured: true,
    async createPaymentIntent({ booking, amountMinor, currency, mode }) {
      const intentId = `test_pi_${booking.referenceCode}_${crypto.randomBytes(4).toString('hex')}`;
      return {
        providerName: 'test_payment_adapter',
        providerIntentId: intentId,
        status: 'pending',
        clientAction: {
          type: 'test_redirect',
          intentId,
          amountMinor,
          currency,
          mode,
        },
        amountMinor,
        currency,
      };
    },
    async verifyCallback({ body, signature }) {
      if (!signature || !body) {
        return { verified: false, reason: 'Missing signature or payload.' };
      }
      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(typeof body === 'string' ? body : JSON.stringify(body))
        .digest('hex');
      const sigBuf = Buffer.from(String(signature));
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return { verified: false, reason: 'Invalid webhook signature.' };
      }
      return {
        verified: true,
        providerIntentId: body.providerIntentId,
        status: body.status === 'succeeded' ? 'succeeded' : 'failed',
        amountMinor: Number(body.amountMinor || 0),
      };
    },
    async refund({ providerIntentId, amountMinor }) {
      return {
        providerName: 'test_payment_adapter',
        status: 'refunded',
        refundId: `test_re_${providerIntentId}_${Date.now()}`,
        amountMinor,
      };
    },
  };
}
