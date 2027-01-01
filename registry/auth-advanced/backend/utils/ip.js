/**
 * Privacy-conscious IP and approximate device metadata helpers.
 * Never treats device metadata as proof of identity.
 */

export function extractClientIp(req) {
  // Rely on Express req.ip (respects explicitly configured app.set('trust proxy', ...))
  const raw = req.ip || req.socket?.remoteAddress || '0.0.0.0';
  return String(raw).replace(/^::ffff:/, '');
}

export function anonymizeIpPrefix(ip) {
  if (!ip) return null;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
    }
  }
  if (ip.includes(':')) {
    const groups = ip.split(':').slice(0, 4);
    return `${groups.join(':')}::/64`;
  }
  return null;
}

export function summarizeUserAgent(uaHeader) {
  const ua = typeof uaHeader === 'string' ? uaHeader.trim() : '';
  if (!ua) {
    return { deviceLabel: 'Unknown device', userAgentSummary: 'Unknown' };
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl|node|undici/i.test(ua)) browser = 'API Client';

  let os = 'Desktop';
  if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return {
    deviceLabel: `${browser} on ${os}`,
    userAgentSummary: ua.slice(0, 250),
  };
}
