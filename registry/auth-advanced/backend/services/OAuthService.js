import { withTransaction } from '../utils/db.js';
import { createOAuthProviders, generatePkcePair } from '../providers/oauth/index.js';
import { generateRandomToken, sha256Hex, timingSafeEqualHex } from '../utils/crypto.js';
import { normalizeEmail } from '../utils/identifiers.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_STATES = 2000;

const globalOAuthStore = globalThis;
const pendingOAuthStates = (globalOAuthStore.__uaOAuthStates ??= new Map());

export class OAuthService {
  constructor({
    pool,
    userRepo,
    socialRepo,
    passkeyRepo,
    rbacRepo,
    auditRepo,
    authService,
    config,
    oauthProviders = null,
  }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.socialRepo = socialRepo;
    this.passkeyRepo = passkeyRepo;
    this.rbacRepo = rbacRepo;
    this.auditRepo = auditRepo;
    this.authService = authService;
    this.config = config;
    // oauthProviders may only be injected for isolated tests (MockOAuthProvider).
    this.providers = oauthProviders || createOAuthProviders(config.oauth);
  }

  getProviderStatus(providerName) {
    const flagMap = { google: 'google-login', github: 'github-login' };
    const flag = flagMap[providerName];
    const enabled = Boolean(flag && this.config.features[flag]);
    const provider = this.providers[providerName];
    const configured = Boolean(provider?.isConfigured?.());
    const available = enabled && configured;
    const callbackUrl = this.getCallbackUri(providerName);
    let message = null;
    if (enabled && !configured) {
      message =
        providerName === 'google'
          ? 'Google OAuth credentials are not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the server environment, then restart.'
          : 'GitHub OAuth credentials are not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in the server environment, then restart.';
    }
    return { enabled, configured, available, callbackUrl, message };
  }

  _assertProviderEnabled(providerName) {
    const flagMap = { google: 'google-login', github: 'github-login' };
    const flag = flagMap[providerName];
    if (!flag || !this.config.features[flag]) {
      throw new AuthError(ERROR_CODES.FEATURE_DISABLED, `${providerName} login is disabled.`, 404);
    }
    const provider = this.providers[providerName];
    if (!provider) {
      throw new AuthError(ERROR_CODES.NOT_FOUND, 'Unknown OAuth provider.', 404);
    }
    provider.assertConfigured();
    return provider;
  }

  getCallbackUri(providerName) {
    return `${this.config.appUrl}${this.config.apiPrefix}/oauth/${providerName}/callback`;
  }

  createAuthorizationUrl(providerName, { linkUserId = null } = {}) {
    const provider = this._assertProviderEnabled(providerName);
    const now = Date.now();
    for (const [k, entry] of pendingOAuthStates.entries()) {
      if (entry.expiresAt <= now) pendingOAuthStates.delete(k);
    }
    while (pendingOAuthStates.size >= MAX_STATES) {
      const oldest = pendingOAuthStates.keys().next().value;
      if (!oldest) break;
      pendingOAuthStates.delete(oldest);
    }

    const state = generateRandomToken(32);
    const browserNonce = generateRandomToken(32);
    const oidcNonce = generateRandomToken(24);
    const pkce = generatePkcePair();

    pendingOAuthStates.set(state, {
      providerName,
      browserNonceHash: sha256Hex(browserNonce),
      oidcNonce,
      codeVerifier: pkce.verifier,
      linkUserId,
      expiresAt: now + STATE_TTL_MS,
    });

    const url = provider.buildAuthorizeUrl({
      redirectUri: this.getCallbackUri(providerName),
      state,
      nonce: oidcNonce,
      codeChallenge: pkce.challenge,
    });

    return { url, browserNonce };
  }

  async handleCallback(providerName, { code, state, browserNonce }, req) {
    const provider = this._assertProviderEnabled(providerName);
    const entry = state ? pendingOAuthStates.get(state) : null;
    if (state) pendingOAuthStates.delete(state);

    if (!entry || entry.providerName !== providerName || entry.expiresAt <= Date.now() || !browserNonce) {
      throw new AuthError(ERROR_CODES.OAUTH_STATE_INVALID, 'Invalid or expired OAuth state.', 400);
    }
    if (!timingSafeEqualHex(entry.browserNonceHash, sha256Hex(browserNonce))) {
      throw new AuthError(ERROR_CODES.OAUTH_STATE_INVALID, 'OAuth browser state mismatch.', 400);
    }

    const profile = await provider.exchangeCodeAndFetchProfile({
      code,
      redirectUri: this.getCallbackUri(providerName),
      codeVerifier: entry.codeVerifier,
      expectedNonce: entry.oidcNonce,
    });

    // Explicit account linking flow (already authenticated user)
    if (entry.linkUserId) {
      const existingLink = await this.socialRepo.findByProviderUser(providerName, profile.providerUserId);
      if (existingLink && existingLink.user_id !== entry.linkUserId) {
        throw new AuthError(ERROR_CODES.CONFLICT, 'This social account is already linked to a different user.', 409);
      }
      if (!existingLink) {
        await withTransaction(this.pool, async (conn) => {
          await this.socialRepo.linkAccount(conn, {
            userId: entry.linkUserId,
            provider: providerName,
            providerUserId: profile.providerUserId,
            providerEmail: profile.email,
            providerEmailVerified: profile.emailVerified,
            profileData: profile.raw,
          });
        });
        await this.auditRepo.logEvent({
          userId: entry.linkUserId,
          eventType: 'auth.social_linked',
          metadata: { provider: providerName },
        });
      }
      return { linked: true, provider: providerName, userId: entry.linkUserId };
    }

    // Login or safe account creation
    let linkedRecord = await this.socialRepo.findByProviderUser(providerName, profile.providerUserId);
    let user = null;

    if (linkedRecord) {
      user = await this.userRepo.findById(linkedRecord.user_id);
      await this.socialRepo.touchLastUsed(linkedRecord.id);
    } else {
      // Safe email handling for new social accounts:
      // - Verified provider email that already exists => refuse automatic linking
      // - Unverified provider email that already exists => do not claim that email
      let emailForCreate = profile.email || null;
      let emailVerifiedForCreate = Boolean(profile.email && profile.emailVerified);
      if (emailForCreate) {
        const existingUser = await this.userRepo.findByIdentifier('email', normalizeEmail(emailForCreate));
        if (existingUser) {
          if (profile.emailVerified) {
            throw new AuthError(
              ERROR_CODES.CONFLICT,
              'An account with this verified email already exists. Sign in and explicitly link your social provider from Account Security.',
              409,
            );
          }
          emailForCreate = null;
          emailVerifiedForCreate = false;
        }
      }

      if (this.config.registration.mode === 'disabled' || this.config.registration.mode === 'invite_only' || this.config.registration.mode === 'admin_only') {
        throw new AuthError(ERROR_CODES.REGISTRATION_DISABLED, 'New account creation via social login is restricted by registration policy.', 403);
      }

      const emailNorm = emailForCreate ? normalizeEmail(emailForCreate) : null;
      const initialStatus = this.config.registration.mode === 'approval_required' ? 'pending_approval' : 'active';

      const newUserId = await withTransaction(this.pool, async (conn) => {
        const uid = await this.userRepo.createUser(conn, {
          email: emailForCreate,
          emailNormalized: emailNorm,
          emailVerifiedAt: emailForCreate && emailVerifiedForCreate ? new Date() : null,
          accountStatus: initialStatus,
        });
        await this.userRepo.createProfile(conn, uid, {
          first_name: profile.firstName,
          last_name: profile.lastName,
          full_name: profile.fullName,
          display_name: profile.fullName,
        });
        await this.rbacRepo.assignRoleBySlug(conn, uid, this.config.registration.defaultRoleSlug || 'user');
        await this.socialRepo.linkAccount(conn, {
          userId: uid,
          provider: providerName,
          providerUserId: profile.providerUserId,
          providerEmail: profile.email,
          providerEmailVerified: profile.emailVerified,
          profileData: profile.raw,
        });
        await this.auditRepo.logEvent({
          userId: uid,
          eventType: 'auth.registered_oauth',
          metadata: { provider: providerName },
        }, conn);
        return uid;
      });
      user = await this.userRepo.findById(newUserId);
    }

    this.authService._assertAccountCanLogin(user);
    return this.authService._completeLoginForUser(user, {
      rememberMe: true,
      method: `oauth:${providerName}`,
      req,
    });
  }

  async listLinkedAccounts(userId) {
    return this.socialRepo.listByUser(userId);
  }

  async unlinkProvider(userId, providerName) {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new AuthError(ERROR_CODES.NOT_FOUND, 'User not found.', 404);

    const linked = await this.socialRepo.listByUser(userId);
    const passkeys = await this.passkeyRepo.listByUser(userId);
    const hasPassword = Boolean(user.password_hash);
    const otherSocials = linked.filter((l) => l.provider !== providerName).length;

    if (!hasPassword && otherSocials === 0 && passkeys.length === 0) {
      throw new AuthError(
        ERROR_CODES.LAST_AUTH_METHOD,
        'Cannot unlink your last remaining authentication method. Set a password or add a passkey first.',
        400,
      );
    }

    const removed = await this.socialRepo.unlinkProvider(userId, providerName);
    if (!removed) throw new AuthError(ERROR_CODES.NOT_FOUND, 'Linked provider not found.', 404);
    await this.auditRepo.logEvent({ userId, eventType: 'auth.social_unlinked', metadata: { provider: providerName } });
    return { unlinked: true };
  }
}
