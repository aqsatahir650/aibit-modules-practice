import { SignJWT, jwtVerify } from 'jose';
import { generateUuid } from './crypto.js';

function toSecretKey(secret) {
  return new TextEncoder().encode(String(secret));
}

export async function signAccessToken({ userId, sessionId, tenantId = null }, tokenConfig) {
  const jti = generateUuid();
  const payload = {
    sid: sessionId,
    ...(tenantId ? { tid: tenantId } : {}),
  };

  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(tokenConfig.issuer)
    .setAudience(tokenConfig.audience)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${tokenConfig.accessTtlSeconds}s`)
    .sign(toSecretKey(tokenConfig.accessSecret));

  return { token, jti };
}

/**
 * Verifies an access token against primary accessSecret and any configured previousAccessSecrets
 * to allow zero-downtime signing key rotation.
 */
export async function verifyAccessToken(token, tokenConfig) {
  const secrets = [
    tokenConfig.accessSecret,
    ...(Array.isArray(tokenConfig.previousAccessSecrets) ? tokenConfig.previousAccessSecrets : []),
  ].filter(Boolean);

  let lastError = null;
  for (const secret of secrets) {
    try {
      const { payload } = await jwtVerify(token, toSecretKey(secret), {
        algorithms: ['HS256'],
        issuer: tokenConfig.issuer,
        audience: tokenConfig.audience,
      });
      if (!payload.sub || !payload.sid || !payload.jti) {
        throw new Error('Missing required JWT claims');
      }
      return payload;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Invalid access token');
}
