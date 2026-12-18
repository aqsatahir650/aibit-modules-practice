import crypto from 'node:crypto';

const LOCAL_ENVS = new Set(['development', 'test']);
const MIN_TOKEN_LENGTH = 16;

function normalizeEnv(value) {
  return String(value || '').trim().toLowerCase();
}

function tokensMatch(expected, presented) {
  const left = Buffer.from(String(expected), 'utf8');
  const right = Buffer.from(String(presented), 'utf8');
  if (!left.length || left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

export function readDevEmailAccessFlag(value = process.env.AUTH_DEV_EMAIL_ACCESS) {
  const normalized = normalizeEnv(value);
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isLocalDevelopmentEmailInspectionAllowed(config = {}) {
  const configEnv = normalizeEnv(config.nodeEnv);
  const processEnv = normalizeEnv(process.env.NODE_ENV);

  if (configEnv === 'production' || processEnv === 'production') {
    return false;
  }

  if (!LOCAL_ENVS.has(configEnv)) {
    return false;
  }

  if (processEnv && !LOCAL_ENVS.has(processEnv)) {
    return false;
  }

  if (config.email?.provider !== 'test') {
    return false;
  }

  if (config.email?.devAccess !== true) {
    return false;
  }

  const token = String(config.email?.devToken || '');
  return token.length >= MIN_TOKEN_LENGTH;
}

export function readPresentedDevEmailToken(req = {}) {
  const headers = req.headers || {};
  const headerToken =
    headers['x-dev-email-token'] ||
    (typeof req.get === 'function' ? req.get('x-dev-email-token') : null);

  if (headerToken) {
    return String(headerToken).trim();
  }

  const authorization =
    headers.authorization ||
    (typeof req.get === 'function' ? req.get('authorization') : '') ||
    '';
  const match = String(authorization).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function assertAuthorizedDevEmailRequest(config, req) {
  if (!isLocalDevelopmentEmailInspectionAllowed(config)) {
    const error = new Error('Not found.');
    error.statusCode = 404;
    error.code = 'NOT_FOUND';
    throw error;
  }

  const presented = readPresentedDevEmailToken(req);
  const expected = String(config.email?.devToken || '');

  if (!presented || !tokensMatch(expected, presented)) {
    const error = new Error('Development email inspection requires local authorization.');
    error.statusCode = 401;
    error.code = 'UNAUTHORIZED';
    throw error;
  }
}
