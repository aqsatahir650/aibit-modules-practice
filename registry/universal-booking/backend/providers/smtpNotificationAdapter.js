/**
 * Optional SMTP Email Notification Provider Adapter powered by Nodemailer.
 * Uses dynamic import('nodemailer') so hosts without SMTP credentials remain fully operational.
 */
export function createSmtpNotificationAdapter(config = {}) {
  const host = config.host || process.env.SMTP_HOST || process.env.BOOKING_SMTP_HOST || '';
  const port = Number(config.port || process.env.SMTP_PORT || process.env.BOOKING_SMTP_PORT || 587);
  const secure = config.secure !== undefined ? Boolean(config.secure) : String(process.env.SMTP_SECURE || 'false') === 'true';
  const user = config.user || process.env.SMTP_USER || process.env.BOOKING_SMTP_USER || '';
  const pass = config.pass || process.env.SMTP_PASS || process.env.BOOKING_SMTP_PASS || '';
  const from = config.from || process.env.SMTP_FROM || process.env.BOOKING_SMTP_FROM || (user ? `Booking <${user}>` : '');
  const isConfigured = Boolean(host && from);
  let transporterPromise = null;

  async function getTransporter() {
    if (!isConfigured) return null;
    if (!transporterPromise) {
      transporterPromise = import('nodemailer').then((mod) => {
        const nodemailer = mod.default || mod;
        return nodemailer.createTransport({
          host,
          port,
          secure,
          auth: user ? { user, pass } : undefined,
        });
      });
    }
    return transporterPromise;
  }

  return {
    name: 'smtp_nodemailer',
    isConfigured,

    async send({ channel = 'email', recipient, subject, body, eventKey, dedupeKey }) {
      if (channel !== 'email') {
        return {
          delivered: true,
          skipped: true,
          channel,
          recipient,
          eventKey,
          note: `Channel "${channel}" handled outside SMTP provider.`,
        };
      }
      if (!isConfigured) {
        return {
          delivered: false,
          skipped: true,
          channel,
          recipient,
          eventKey,
          note: 'SMTP host/from not configured; message retained in notification outbox.',
        };
      }
      if (!recipient || !String(recipient).includes('@')) {
        throw new Error(`Invalid email recipient: ${recipient}`);
      }
      const transporter = await getTransporter();
      const info = await transporter.sendMail({
        from,
        to: String(recipient).trim(),
        subject: String(subject || eventKey || 'Booking notification'),
        text: String(body || ''),
        headers: dedupeKey ? { 'X-Booking-Dedupe-Key': String(dedupeKey) } : undefined,
      });
      return {
        delivered: true,
        channel,
        recipient,
        eventKey,
        providerMessageId: info.messageId || `smtp_${Date.now()}`,
      };
    },
  };
}
