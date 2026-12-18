import crypto from 'node:crypto';
import { AuthError, ERROR_CODES } from '../../utils/errors.js';

function base64UrlSha256(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = base64UrlSha256(verifier);
  return { verifier, challenge, method: 'S256' };
}

class BaseOAuthProvider {
  constructor(name, cfg) {
    this.name = name;
    this.clientId = cfg?.clientId || '';
    this.clientSecret = cfg?.clientSecret || '';
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret);
  }

  assertConfigured() {
    if (!this.isConfigured()) {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        `${this.name} OAuth provider is not configured. Set client ID and client secret in environment settings.`,
        503,
      );
    }
  }
}

export class GoogleOAuthProvider extends BaseOAuthProvider {
  constructor(cfg) {
    super('google', cfg);
  }

  buildAuthorizeUrl({ redirectUri, state, nonce, codeChallenge }) {
    this.assertConfigured();
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCodeAndFetchProfile({ code, redirectUri, codeVerifier, expectedNonce }) {
    this.assertConfigured();
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      }),
    });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'Google token exchange failed.', 400);
    }

    // Validate OIDC nonce if id_token is returned
    if (tokenData.id_token && expectedNonce) {
      const payloadPart = tokenData.id_token.split('.')[1];
      if (payloadPart) {
        const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
        if (claims.nonce && claims.nonce !== expectedNonce) {
          throw new AuthError(ERROR_CODES.OAUTH_STATE_INVALID, 'OIDC nonce mismatch.', 400);
        }
      }
    }

    const userResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await userResp.json().catch(() => ({}));
    if (!userResp.ok || !profile.sub) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'Failed to fetch Google user profile.', 400);
    }

    return {
      provider: 'google',
      providerUserId: String(profile.sub),
      email: profile.email || null,
      emailVerified: Boolean(profile.email_verified),
      firstName: profile.given_name || null,
      lastName: profile.family_name || null,
      fullName: profile.name || null,
      avatarUrl: profile.picture || null,
      raw: { sub: profile.sub, email: profile.email, name: profile.name },
    };
  }
}

export class GitHubOAuthProvider extends BaseOAuthProvider {
  constructor(cfg) {
    super('github', cfg);
  }

  buildAuthorizeUrl({ redirectUri, state, codeChallenge }) {
    this.assertConfigured();
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeAndFetchProfile({ code, redirectUri, codeVerifier }) {
    this.assertConfigured();
    const tokenResp = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      }),
    });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'GitHub token exchange failed.', 400);
    }

    const userResp = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'universal-auth-module',
      },
    });
    const profile = await userResp.json().catch(() => ({}));
    if (!userResp.ok || !profile.id) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'Failed to fetch GitHub user profile.', 400);
    }

    const emailsResp = await fetch('https://api.github.com/user/emails', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'universal-auth-module',
      },
    });
    const emails = emailsResp.ok ? await emailsResp.json().catch(() => []) : [];
    const primaryVerified = Array.isArray(emails)
      ? emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified)
      : null;

    return {
      provider: 'github',
      providerUserId: String(profile.id),
      email: primaryVerified?.email || profile.email || null,
      emailVerified: Boolean(primaryVerified?.verified),
      fullName: profile.name || profile.login || null,
      username: profile.login || null,
      avatarUrl: profile.avatar_url || null,
      raw: { id: profile.id, login: profile.login },
    };
  }
}

/**
 * Build real Google/GitHub OAuth providers from backend env/config.
 * Optional `overrides` are for isolated tests only (e.g. MockOAuthProvider).
 * Never select mock providers from environment variables.
 */
export function createOAuthProviders(oauthConfig = {}, overrides = {}) {
  return {
    google: overrides.google || new GoogleOAuthProvider(oauthConfig.google),
    github: overrides.github || new GitHubOAuthProvider(oauthConfig.github),
  };
}

export { MockOAuthProvider, createMockOAuthProviders } from './mock.js';
