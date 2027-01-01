/**
 * Reusable Payment Module Integration Interface.
 *
 * Keeps external gateway implementations (Stripe, PayPal, etc.) completely separate.
 * Missing live credentials never block permitted Pay at Location bookings, and this
 * adapter never falsely marks an online card payment or electronic refund as processed
 * when no real Payment Module is connected.
 */
export function createNoopPaymentProvider({ demoSimulation = false } = {}) {
  return {
    name: demoSimulation ? 'demo_simulator' : 'none',
    isConfigured: false,
    isLiveConfigured: false,
    isDemoSimulation: Boolean(demoSimulation),
    supportedMethods: ['card_online', 'pay_at_location'],

    async createPaymentSession({
      bookingReference,
      amountMinor,
      currency,
      paymentMethod = 'card_online',
      returnUrl = null,
      cancelUrl = null,
      idempotencyKey = null,
    }) {
      if (paymentMethod === 'pay_at_location') {
        return {
          providerName: 'pay_at_location',
          sessionReference: `loc_${bookingReference}_${Date.now()}`,
          bookingReference,
          amountMinor: Number(amountMinor || 0),
          currency: currency || 'USD',
          status: 'pay_at_location',
          requiresRedirect: false,
          redirectUrl: null,
          returnUrl,
          cancelUrl,
          idempotencyKey,
          liveProcessed: false,
        };
      }
      return {
        providerName: demoSimulation ? 'demo_simulator' : 'unconfigured',
        sessionReference: `pay_pending_${bookingReference}_${Date.now()}`,
        bookingReference,
        amountMinor: Number(amountMinor || 0),
        currency: currency || 'USD',
        status: 'unconfigured',
        requiresRedirect: false,
        redirectUrl: null,
        returnUrl,
        cancelUrl,
        idempotencyKey,
        liveProcessed: false,
        message: demoSimulation
          ? 'Demo payment simulation only — no real charge was made.'
          : 'Live online card payments are not yet connected to the Payment Module.',
      };
    },

    async getPaymentSessionStatus(sessionReference) {
      return {
        sessionReference,
        status: 'unconfigured',
        liveProcessed: false,
        reason: 'No live Payment Module connected.',
      };
    },

    // Backwards-compatible alias for existing callers
    async createPaymentIntent({ booking, amountMinor, currency, mode }) {
      const session = await this.createPaymentSession({
        bookingReference: booking?.referenceCode || booking?.reference_code || 'BK',
        amountMinor,
        currency,
        paymentMethod: mode === 'pay_at_location' ? 'pay_at_location' : 'card_online',
      });
      return {
        providerName: session.providerName,
        providerIntentId: session.sessionReference,
        status: session.status === 'unconfigured' ? 'pending' : session.status,
        clientAction: null,
        amountMinor: session.amountMinor,
        currency: session.currency,
        liveProcessed: false,
        message: session.message || null,
      };
    },

    async verifyCallback() {
      return {
        verified: false,
        liveProcessed: false,
        reason: 'No external Payment Module configured.',
      };
    },

    async refund({ amountMinor = 0, currency = 'USD', reason = '' } = {}) {
      return {
        providerName: 'none',
        status: 'pending_manual_refund',
        refundId: `manual_ref_${Date.now()}`,
        amountMinor: Number(amountMinor || 0),
        currency,
        reason,
        electronicRefundProcessed: false,
        message: 'Electronic payment gateway is not connected. Record manual refund completion once settled externally.',
      };
    },
  };
}
