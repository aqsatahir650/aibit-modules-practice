import { AuthError, ERROR_CODES } from '../../utils/errors.js';

/**
 * Isolated test-only OAuth provider.
 * Must never be wired through production env switches — inject only via createAuthModule({ oauthProviders }).
 */
export class MockOAuthProvider {
  constructor(name, options = {}) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MockOAuthProvider must never be enabled in production.');
    }
    this.name = name;
    this.clientId = options.clientId || `test-${name}-client-id`;
    this.clientSecret = options.clientSecret || `test-${name}-client-secret`;
    this.profilesByCode = new Map(Object.entries(options.profilesByCode || {}));
    this.failCodes = new Set(options.failCodes || []);
    this.forceProviderError = Boolean(options.forceProviderError);
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret);
  }

  assertConfigured() {
    if (!this.isConfigured()) {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        `${this.name} OAuth provider is not configured.`,
        503,
      );
    }
  }

  buildAuthorizeUrl({ redirectUri, state, nonce, codeChallenge }) {
    this.assertConfigured();
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
      code_challenge: codeChallenge || '',
      code_challenge_method: 'S256',
    });
    if (nonce) params.set('nonce', nonce);
    // Intentionally not a real IdP host — tests only.
    return `https://oauth.test.mock/${this.name}/authorize?${params.toString()}`;
  }

  registerProfile(code, profile) {
    this.profilesByCode.set(code, profile);
  }

  async exchangeCodeAndFetchProfile({ code }) {
    this.assertConfigured();
    if (this.forceProviderError || this.failCodes.has(code)) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, `${this.name} mock provider error.`, 400);
    }
    if (!code || code === 'invalid_code' || !this.profilesByCode.has(code)) {
      throw new AuthError(ERROR_CODES.PROVIDER_ERROR, 'Invalid authorization code.', 400);
    }
    const profile = this.profilesByCode.get(code);
    return {
      provider: this.name,
      providerUserId: String(profile.providerUserId),
      email: profile.email ?? null,
      emailVerified: Boolean(profile.emailVerified),
      firstName: profile.firstName ?? null,
      lastName: profile.lastName ?? null,
      fullName: profile.fullName ?? null,
      avatarUrl: profile.avatarUrl ?? null,
      username: profile.username ?? null,
      raw: profile.raw || { mock: true, code },
    };
  }
}

export function createMockOAuthProviders(options = {}) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('createMockOAuthProviders must never be used in production.');
  }
  return {
    google: options.google || new MockOAuthProvider('google', options.googleOptions),
    github: options.github || new MockOAuthProvider('github', options.githubOptions),
  };
}
