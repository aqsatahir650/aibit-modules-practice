import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { withTransaction } from '../utils/db.js';
import { generateRandomToken, sha256Hex } from '../utils/crypto.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const globalWebAuthnStore = globalThis;
const passkeyChallenges = (globalWebAuthnStore.__uaPasskeyChallenges ??= new Map());

export class PasskeyService {
  constructor({ pool, userRepo, passkeyRepo, auditRepo, authService, config }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.passkeyRepo = passkeyRepo;
    this.auditRepo = auditRepo;
    this.authService = authService;
    this.config = config;
  }

  _pruneChallenges() {
    const now = Date.now();
    for (const [k, v] of passkeyChallenges.entries()) {
      if (v.expiresAt <= now) passkeyChallenges.delete(k);
    }
  }

  async listPasskeys(userId) {
    return this.passkeyRepo.listByUser(userId);
  }

  async generateRegistrationOptions(userId) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    const existing = await this.passkeyRepo.listByUser(userId);
    const options = await generateRegistrationOptions({
      rpName: this.config.webauthn.rpName,
      rpID: this.config.webauthn.rpID,
      userName: user.email || user.username || user.id,
      userDisplayName: user.full_name || user.display_name || user.email || 'User',
      attestationType: 'none',
      excludeCredentials: existing.map((cred) => ({
        id: cred.credential_id,
        transports: cred.transports ? JSON.parse(cred.transports) : undefined,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
    });

    this._pruneChallenges();
    const challengeKey = `reg:${userId}`;
    passkeyChallenges.set(challengeKey, {
      challenge: options.challenge,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    return options;
  }

  async verifyRegistration(userId, { response, friendlyName = 'Passkey' }) {
    const challengeKey = `reg:${userId}`;
    const entry = passkeyChallenges.get(challengeKey);
    passkeyChallenges.delete(challengeKey);

    if (!entry || entry.expiresAt <= Date.now()) {
      throw new AuthError(ERROR_CODES.OTP_EXPIRED, 'Passkey registration challenge expired.', 400);
    }

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: entry.challenge,
      expectedOrigin: this.config.webauthn.origin,
      expectedRPID: this.config.webauthn.rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Passkey verification failed.', 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const credentialIdB64 = credential.id;
    const credentialIdHash = sha256Hex(credentialIdB64);

    const passkeyId = await withTransaction(this.pool, async (conn) => {
      return this.passkeyRepo.createPasskey(conn, {
        userId,
        credentialId: credentialIdB64,
        credentialIdHash,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        transports: response.response?.transports || [],
        friendlyName: String(friendlyName || 'Passkey').slice(0, 120),
      });
    });

    await this.auditRepo.logEvent({
      userId,
      eventType: 'auth.passkey_registered',
      metadata: { passkeyId, friendlyName },
    });

    return { verified: true, passkeyId };
  }

  async generateAuthenticationOptions({ identifier = null } = {}) {
    let allowCredentials = [];
    if (identifier) {
      const user =
        (await this.userRepo.findByIdentifier('email', identifier.toLowerCase())) ||
        (await this.userRepo.findByIdentifier('username', identifier.toLowerCase()));
      if (user) {
        const creds = await this.passkeyRepo.listByUser(user.id);
        allowCredentials = creds.map((c) => ({
          id: c.credential_id,
          transports: c.transports ? JSON.parse(c.transports) : undefined,
        }));
      }
    }

    const options = await generateAuthenticationOptions({
      rpID: this.config.webauthn.rpID,
      userVerification: 'preferred',
      allowCredentials,
    });

    this._pruneChallenges();
    const challengeToken = generateRandomToken(24);
    passkeyChallenges.set(`auth:${challengeToken}`, {
      challenge: options.challenge,
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    return { options, challengeToken };
  }

  async verifyAuthentication({ challengeToken, response, rememberMe = false }, req) {
    const entry = challengeToken ? passkeyChallenges.get(`auth:${challengeToken}`) : null;
    if (challengeToken) passkeyChallenges.delete(`auth:${challengeToken}`);

    if (!entry || entry.expiresAt <= Date.now()) {
      throw new AuthError(ERROR_CODES.OTP_EXPIRED, 'Passkey authentication challenge expired.', 400);
    }

    const credId = response?.id;
    if (!credId) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Missing passkey credential ID.', 400);
    }

    const stored = await this.passkeyRepo.findByCredentialIdHash(sha256Hex(credId));
    if (!stored) {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Unrecognized passkey credential.', 401);
    }

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: entry.challenge,
      expectedOrigin: this.config.webauthn.origin,
      expectedRPID: this.config.webauthn.rpID,
      requireUserVerification: false,
      credential: {
        id: stored.credential_id,
        publicKey: new Uint8Array(stored.public_key),
        counter: Number(stored.counter),
        transports: stored.transports ? JSON.parse(stored.transports) : undefined,
      },
    });

    if (!verification.verified) {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Passkey assertion failed.', 401);
    }

    await this.passkeyRepo.updateCounter(stored.id, verification.authenticationInfo.newCounter);
    const user = await this.userRepo.findById(stored.user_id);
    if (!user) throw new AuthError(ERROR_CODES.UNAUTHORIZED, 'Account not found.', 401);

    this.authService._assertAccountCanLogin(user);
    return this.authService._completeLoginForUser(user, {
      rememberMe,
      method: 'passkey',
      req,
    });
  }

  async deletePasskey(userId, passkeyId) {
    const ok = await this.passkeyRepo.deletePasskey(passkeyId, userId);
    if (!ok) throw new AuthError(ERROR_CODES.NOT_FOUND, 'Passkey not found.', 404);
    await this.auditRepo.logEvent({ userId, eventType: 'auth.passkey_deleted', metadata: { passkeyId } });
    return { deleted: true };
  }
}
