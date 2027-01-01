import crypto from 'node:crypto';

/**
 * Optional Stripe Payment Provider Adapter.
 * Uses dynamic import('stripe') so host projects that do not install Stripe can still run offline / pay-at-location.
 * Secret credentials live strictly in backend environment variables (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET).
 */
export function createStripePaymentAdapter(config = {}) {
  const secretKey = config.secretKey || process.env.STRIPE_SECRET_KEY || process.env.PAYMENT_API_KEY || '';
  const webhookSecret = config.webhookSecret || process.env.STRIPE_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET || '';
  const isConfigured = Boolean(secretKey && secretKey.startsWith('sk_'));
  let stripeClientPromise = null;

  async function getStripeClient() {
    if (!isConfigured) return null;
    if (!stripeClientPromise) {
      stripeClientPromise = import('stripe').then((mod) => {
        const Stripe = mod.default || mod.Stripe;
        return new Stripe(secretKey, { apiVersion: config.apiVersion || undefined });
      });
    }
    return stripeClientPromise;
  }

  return {
    name: 'stripe',
    isConfigured,
    isLiveConfigured: isConfigured && !secretKey.startsWith('sk_test_'),
    isTestMode: isConfigured && secretKey.startsWith('sk_test_'),
    supportedMethods: ['card_online', 'pay_at_location'],

    async createPaymentSession({
      bookingReference,
      amountMinor,
      currency = 'USD',
      paymentMethod = 'card_online',
      customerEmail = null,
      idempotencyKey = null,
      metadata = {},
    }) {
      if (paymentMethod === 'pay_at_location') {
        return {
          providerName: 'pay_at_location',
          sessionReference: `loc_${bookingReference}_${Date.now()}`,
          bookingReference,
          amountMinor: Number(amountMinor || 0),
          currency,
          status: 'pay_at_location',
          requiresRedirect: false,
          liveProcessed: false,
        };
      }
      if (!isConfigured) {
        return {
          providerName: 'stripe',
          sessionReference: null,
          bookingReference,
          amountMinor: Number(amountMinor || 0),
          currency,
          status: 'unconfigured',
          requiresRedirect: false,
          liveProcessed: false,
          message: 'Stripe secret key is not configured on the server.',
        };
      }
      const stripe = await getStripeClient();
      const intent = await stripe.paymentIntents.create(
        {
          amount: Math.max(0, Math.round(Number(amountMinor || 0))),
          currency: String(currency || 'usd').toLowerCase(),
          receipt_email: customerEmail || undefined,
          metadata: { bookingReference: String(bookingReference || ''), ...metadata },
          automatic_payment_methods: { enabled: true },
        },
        idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : undefined
      );
      return {
        providerName: 'stripe',
        sessionReference: intent.id,
        clientSecret: intent.client_secret,
        bookingReference,
        amountMinor: intent.amount,
        currency: String(intent.currency || currency).toUpperCase(),
        status: intent.status === 'succeeded' ? 'succeeded' : 'pending',
        requiresRedirect: false,
        liveProcessed: !secretKey.startsWith('sk_test_'),
      };
    },

    async createPaymentIntent({ booking, amountMinor, currency, mode, idempotencyKey }) {
      const session = await this.createPaymentSession({
        bookingReference: booking?.referenceCode || booking?.reference_code || 'BK',
        amountMinor,
        currency,
        paymentMethod: mode === 'pay_at_location' ? 'pay_at_location' : 'card_online',
        customerEmail: booking?.customerEmail || booking?.customer_email || null,
        idempotencyKey,
      });
      return {
        providerName: session.providerName,
        providerIntentId: session.sessionReference,
        clientSecret: session.clientSecret || null,
        status: session.status,
        amountMinor: session.amountMinor,
        currency: session.currency,
        liveProcessed: session.liveProcessed,
        message: session.message || null,
      };
    },

    async verifyCallback({ rawBody, body, signature }) {
      if (!webhookSecret || !signature) {
        return { verified: false, reason: 'Missing Stripe webhook secret or signature header.' };
      }
      const payload = rawBody !== undefined ? rawBody : typeof body === 'string' ? body : JSON.stringify(body || {});
      // Prefer official Stripe signature verification when SDK is loaded
      if (isConfigured) {
        const stripe = await getStripeClient();
        try {
          const event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
          const obj = event.data?.object || {};
          const status =
            event.type === 'payment_intent.succeeded'
              ? 'succeeded'
              : event.type === 'payment_intent.payment_failed'
              ? 'failed'
              : 'ignored';
          return {
            verified: true,
            eventId: event.id,
            eventType: event.type,
            providerIntentId: obj.id || null,
            status,
            amountMinor: Number(obj.amount_received || obj.amount || 0),
          };
        } catch (err) {
          return { verified: false, reason: `Stripe signature verification failed: ${err.message}` };
        }
      }
      // Fallback HMAC check for test-only webhook verification without secret key
      const expected = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');
      const sigBuf = Buffer.from(String(signature));
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return { verified: false, reason: 'Invalid webhook signature.' };
      }
      const parsed = typeof body === 'object' && body ? body : JSON.parse(String(payload || '{}'));
      return {
        verified: true,
        eventId: parsed.id || null,
        eventType: parsed.type || 'payment_intent.succeeded',
        providerIntentId: parsed.providerIntentId || parsed.data?.object?.id || null,
        status: parsed.status === 'succeeded' ? 'succeeded' : 'failed',
        amountMinor: Number(parsed.amountMinor || 0),
      };
    },

    async refund({ providerIntentId, amountMinor = 0, currency = 'USD', reason = '', idempotencyKey = null } = {}) {
      if (!isConfigured || !providerIntentId) {
        return {
          providerName: 'stripe',
          status: 'pending_manual_refund',
          refundId: null,
          amountMinor: Number(amountMinor || 0),
          currency,
          electronicRefundProcessed: false,
          message: 'Stripe is not configured or payment intent ID is missing.',
        };
      }
      const stripe = await getStripeClient();
      const refund = await stripe.refunds.create(
        {
          payment_intent: providerIntentId,
          amount: amountMinor > 0 ? Math.round(Number(amountMinor)) : undefined,
          reason: ['duplicate', 'fraudulent', 'requested_by_customer'].includes(reason)
            ? reason
            : 'requested_by_customer',
        },
        idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : undefined
      );
      return {
        providerName: 'stripe',
        status: refund.status === 'succeeded' ? 'refunded' : refund.status || 'pending',
        refundId: refund.id,
        amountMinor: Number(refund.amount || amountMinor),
        currency: String(refund.currency || currency).toUpperCase(),
        electronicRefundProcessed: !secretKey.startsWith('sk_test_'),
      };
    },
  };
}
