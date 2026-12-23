export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLayout({ brandName, accentColor, supportEmail, logoUrl, title, bodyHtml }) {
  const safeBrand = escapeHtml(brandName || 'Universal Auth');
  const safeAccent = /^#[0-9a-fA-F]{3,8}$/.test(accentColor || '') ? accentColor : '#2563EB';
  const safeSupport = escapeHtml(supportEmail || '');
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${safeBrand}" style="max-height:32px;margin-bottom:16px;" />`
    : `<div style="font-size:18px;font-weight:700;color:#0f172a;margin-bottom:16px;">${safeBrand}</div>`;

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
  <body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:32px;">
      ${logoHtml}
      <h1 style="font-size:20px;margin:0 0 16px;color:#0f172a;">${escapeHtml(title)}</h1>
      <div style="font-size:15px;line-height:1.6;color:#334155;">${bodyHtml}</div>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:28px 0 16px;" />
      <p style="font-size:12px;color:#64748b;margin:0;">
        ${safeBrand}${safeSupport ? ` · Need help? Contact ${safeSupport}` : ''}
      </p>
      <p style="font-size:11px;color:#94a3b8;margin:6px 0 0;">Accent ref: ${safeAccent}</p>
    </div>
  </body>
</html>`;
}

function safeHref(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return escapeHtml(parsed.toString());
    }
  } catch {
    // fallback
  }
  return '#';
}

export function renderEmailTemplate(templateName, data = {}, branding = {}) {
  const brandName = branding.name || 'Universal Auth';
  const recipientName = escapeHtml(data.recipientName || 'there');

  switch (templateName) {
    case 'welcome':
      return {
        subject: `Welcome to ${brandName}`,
        text: `Hi ${data.recipientName || 'there'}, welcome to ${brandName}. Your account is ready.`,
        html: wrapLayout({
          ...branding,
          title: `Welcome to ${brandName}`,
          bodyHtml: `<p>Hi ${recipientName},</p><p>Your account has been created successfully. You can now sign in and configure your security preferences.</p>`,
        }),
      };

    case 'email-verification-otp':
      return {
        subject: `${brandName}: Your verification code`,
        text: `Your ${brandName} verification code is ${data.otp}. It expires in ${data.expiresMinutes || 5} minutes.`,
        html: wrapLayout({
          ...branding,
          title: 'Verify your email address',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Use the verification code below to confirm your email address. It expires in ${escapeHtml(data.expiresMinutes || 5)} minutes.</p><div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;padding:16px;background:#f1f5f9;border-radius:8px;text-align:center;margin:20px 0;">${escapeHtml(data.otp)}</div><p>If you did not request this code, you can safely ignore this message.</p>`,
        }),
      };

    case 'email-verification-link':
      return {
        subject: `${brandName}: Confirm your email address`,
        text: `Confirm your email address by visiting: ${data.actionUrl}`,
        html: wrapLayout({
          ...branding,
          title: 'Confirm your email address',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Click the button below to verify your email address:</p><p style="margin:24px 0;"><a href="${safeHref(data.actionUrl)}" style="background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block;">Verify email address</a></p><p style="font-size:13px;color:#64748b;">Or copy this link: ${escapeHtml(data.actionUrl)}</p>`,
        }),
      };

    case 'magic-link-login':
      return {
        subject: `${brandName}: Your sign-in link`,
        text: `Sign in to ${brandName} using this single-use link (expires in ${data.expiresMinutes || 5} minutes): ${data.actionUrl}`,
        html: wrapLayout({
          ...branding,
          title: 'Sign in with your magic link',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Use this single-use link to sign in to ${escapeHtml(brandName)}. It expires in ${escapeHtml(data.expiresMinutes || 5)} minutes.</p><p style="margin:24px 0;"><a href="${safeHref(data.actionUrl)}" style="background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block;">Sign in now</a></p>`,
        }),
      };

    case 'password-reset':
      return {
        subject: `${brandName}: Reset your password`,
        text: `Reset your ${brandName} password using this single-use link: ${data.actionUrl}`,
        html: wrapLayout({
          ...branding,
          title: 'Reset your password',
          bodyHtml: `<p>Hi ${recipientName},</p><p>We received a request to reset your password. Use the link below to choose a new password:</p><p style="margin:24px 0;"><a href="${safeHref(data.actionUrl)}" style="background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block;">Reset password</a></p><p>If you did not request a password reset, ignore this email and your password will remain unchanged.</p>`,
        }),
      };

    case 'password-changed':
      return {
        subject: `${brandName}: Your password was changed`,
        text: `Your ${brandName} password was recently changed. Existing sessions were revoked for security.`,
        html: wrapLayout({
          ...branding,
          title: 'Password changed',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Your password was changed and existing active sessions were signed out. If you did not make this change, contact support immediately.</p>`,
        }),
      };

    case 'email-change-verification':
      return {
        subject: `${brandName}: Confirm your new email address`,
        text: `Your verification code to confirm your new email address is ${data.otp}.`,
        html: wrapLayout({
          ...branding,
          title: 'Confirm email change',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Enter this code to confirm updating your account email address:</p><div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;padding:16px;background:#f1f5f9;border-radius:8px;text-align:center;margin:20px 0;">${escapeHtml(data.otp)}</div>`,
        }),
      };

    case 'new-login-notification':
      return {
        subject: `${brandName}: New sign-in detected`,
        text: `A new sign-in to your ${brandName} account occurred from ${data.deviceLabel || 'an unrecognized device'} (${data.ipPrefix || 'unknown IP'}).`,
        html: wrapLayout({
          ...branding,
          title: 'New sign-in to your account',
          bodyHtml: `<p>Hi ${recipientName},</p><p>We detected a new sign-in from <strong>${escapeHtml(data.deviceLabel || 'Unknown device')}</strong> (${escapeHtml(data.ipPrefix || 'IP unavailable')}). If this wasn't you, revoke your sessions immediately.</p>`,
        }),
      };

    case 'suspicious-login-notification':
      return {
        subject: `${brandName}: Security alert — suspicious token reuse detected`,
        text: `Suspicious session activity was detected on your ${brandName} account. All active sessions in that family were revoked.`,
        html: wrapLayout({
          ...branding,
          title: 'Security alert: Session revoked',
          bodyHtml: `<p>Hi ${recipientName},</p><p>We detected reuse of an already-rotated session credential and automatically revoked the session family. Please review your active sessions and update your password if needed.</p>`,
        }),
      };

    case 'mfa-enabled':
      return {
        subject: `${brandName}: Two-factor authentication enabled`,
        text: `Two-factor authentication has been enabled on your ${brandName} account.`,
        html: wrapLayout({
          ...branding,
          title: 'Two-factor authentication enabled',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Authenticator-based two-factor authentication (TOTP) is now active on your account. Keep your recovery codes in a safe place.</p>`,
        }),
      };

    case 'mfa-disabled':
      return {
        subject: `${brandName}: Two-factor authentication disabled`,
        text: `Two-factor authentication was disabled on your ${brandName} account.`,
        html: wrapLayout({
          ...branding,
          title: 'Two-factor authentication disabled',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Two-factor authentication has been removed from your account. If you did not authorize this, secure your account immediately.</p>`,
        }),
      };

    case 'account-approval':
      return {
        subject: `${brandName}: Your account has been approved`,
        text: `Your ${brandName} account has been approved by an administrator. You can now sign in.`,
        html: wrapLayout({
          ...branding,
          title: 'Account approved',
          bodyHtml: `<p>Hi ${recipientName},</p><p>An administrator has approved your account. You can now sign in at <a href="${safeHref(data.actionUrl)}">${escapeHtml(brandName)}</a>.</p>`,
        }),
      };

    case 'account-invitation':
      return {
        subject: `You have been invited to ${brandName}`,
        text: `You have been invited to join ${brandName}. Accept your invitation here: ${data.actionUrl}`,
        html: wrapLayout({
          ...branding,
          title: `Invitation to ${brandName}`,
          bodyHtml: `<p>Hello,</p><p>You have been invited to create an account on ${escapeHtml(brandName)}.</p><p style="margin:24px 0;"><a href="${safeHref(data.actionUrl)}" style="background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block;">Accept invitation</a></p>`,
        }),
      };

    case 'account-suspension':
      return {
        subject: `${brandName}: Account suspended`,
        text: `Your ${brandName} account has been suspended. Reason: ${data.reason || 'Policy enforcement'}.`,
        html: wrapLayout({
          ...branding,
          title: 'Account suspended',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Your account has been suspended. Reason: ${escapeHtml(data.reason || 'Administrative review')}.</p>`,
        }),
      };

    case 'account-deletion-confirmation':
      return {
        subject: `${brandName}: Account deletion processed`,
        text: `Your ${brandName} account deletion request has been processed and active sessions revoked.`,
        html: wrapLayout({
          ...branding,
          title: 'Account deleted',
          bodyHtml: `<p>Hi ${recipientName},</p><p>Your account has been marked for deletion and all active sessions have been terminated.</p>`,
        }),
      };

    default:
      throw new Error(`Unknown email template: ${templateName}`);
  }
}
