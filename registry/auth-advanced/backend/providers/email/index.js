import { AuthError, ERROR_CODES } from '../../utils/errors.js';

export class EmailProvider {
  isConfigured() {
    return false;
  }
  async send(_message) {
    throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Email provider is not configured.', 503);
  }
}

export class SmtpEmailProvider extends EmailProvider {
  constructor(options = {}) {
    super();
    this.host = options.host || process.env.SMTP_HOST || '';
    this.port = Number(options.port || process.env.SMTP_PORT || 587);
    this.secure = options.secure ?? (process.env.SMTP_SECURE === 'true');
    this.user = options.user || process.env.SMTP_USER || '';
    this.pass = options.pass || process.env.SMTP_PASS || '';
    this.fromName = options.fromName || process.env.SMTP_FROM_NAME || 'Universal Auth';
    this.fromAddress = options.fromAddress || process.env.SMTP_FROM_ADDRESS || process.env.SMTP_FROM_EMAIL || '';
    this.maxRetries = Number(options.maxRetries || 2);
    this.transporter = null;
  }

  isConfigured() {
    return Boolean(this.host && this.fromAddress);
  }

  async _getTransporter() {
    if (!this.isConfigured()) {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        'SMTP email provider is not configured (SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL are required).',
        503,
      );
    }
    if (!this.transporter) {
      const nodemailer = (await import('nodemailer')).default;
      this.transporter = nodemailer.createTransport({
        host: this.host,
        port: this.port,
        secure: this.secure,
        ...(this.user ? { auth: { user: this.user, pass: this.pass } } : {}),
      });
    }
    return this.transporter;
  }

  async send({ to, subject, text, html }) {
    const transporter = await this._getTransporter();
    const from = this.fromName ? `"${this.fromName}" <${this.fromAddress}>` : this.fromAddress;
    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await transporter.sendMail({ from, to, subject, text, html });
      } catch (err) {
        lastErr = err;
        if (attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        }
      }
    }
    throw new AuthError(
      ERROR_CODES.PROVIDER_ERROR,
      'Failed to deliver email via SMTP provider.',
      502,
      { cause: lastErr?.message },
    );
  }
}

export class WebhookEmailProvider extends EmailProvider {
  constructor(options = {}) {
    super();
    this.endpointUrl = options.endpointUrl || process.env.EMAIL_WEBHOOK_URL || '';
    this.apiKey = options.apiKey || process.env.EMAIL_WEBHOOK_API_KEY || '';
    this.fromName = options.fromName || process.env.SMTP_FROM_NAME || 'Universal Auth';
    this.fromAddress = options.fromAddress || process.env.SMTP_FROM_ADDRESS || process.env.SMTP_FROM_EMAIL || '';
  }

  isConfigured() {
    return Boolean(this.endpointUrl && this.apiKey && this.fromAddress);
  }

  async send({ to, subject, text, html }) {
    if (!this.isConfigured()) {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        'External email webhook provider is not configured.',
        503,
      );
    }
    const resp = await fetch(this.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        from: { name: this.fromName, email: this.fromAddress },
        to,
        subject,
        text,
        html,
      }),
    });
    if (!resp.ok) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'External email provider rejected delivery.', 502);
    }
    return resp.json().catch(() => ({ ok: true }));
  }
}

function extractOtpCandidate(text = '') {
  const match = String(text).match(/\b(\d{4,8})\b/);
  return match ? match[1] : null;
}

export class TestEmailProvider extends EmailProvider {
  constructor(options = {}) {
    super();
    if ((options.nodeEnv || process.env.NODE_ENV) === 'production') {
      throw new Error('TestEmailProvider must never be enabled in production.');
    }
    this.outbox = [];
    this.nodeEnv = options.nodeEnv || process.env.NODE_ENV || 'development';
  }

  isConfigured() {
    return this.nodeEnv !== 'production';
  }

  async send(message) {
    if (this.nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
      throw new Error('TestEmailProvider is forbidden in production.');
    }
    const entry = {
      id: `test-${this.outbox.length + 1}`,
      to: message.to,
      subject: message.subject || null,
      text: message.text || null,
      html: message.html || null,
      purpose: message.purpose || null,
      otp: message.otp || extractOtpCandidate(message.text || message.html || ''),
      sentAt: new Date().toISOString(),
    };
    this.outbox.push(entry);
    return { messageId: entry.id };
  }

  getOutbox({ to = null, limit = 20 } = {}) {
    let items = [...this.outbox].reverse();
    if (to) {
      const needle = String(to).trim().toLowerCase();
      items = items.filter((item) => String(item.to || '').toLowerCase() === needle);
    }
    return items.slice(0, Math.max(1, Number(limit) || 20));
  }

  clearOutbox() {
    this.outbox.length = 0;
  }
}

export function createEmailProvider(options = {}) {
  const mode = options.provider || process.env.EMAIL_PROVIDER || 'smtp';
  if (mode === 'test') {
    return new TestEmailProvider({ nodeEnv: options.nodeEnv || process.env.NODE_ENV });
  }
  if (mode === 'webhook') return new WebhookEmailProvider(options);
  return new SmtpEmailProvider(options);
}
