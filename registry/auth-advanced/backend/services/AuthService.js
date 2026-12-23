import { withTransaction } from '../utils/db.js';
import { resolveFieldConfiguration } from '../config/fields.js';
import { buildDynamicRegistrationSchema } from '../validation/schemas.js';
import {
  normalizeEmail,
  isValidEmail,
  normalizeUsername,
  isValidUsername,
  normalizePhoneE164,
  isValidPhoneE164,
  detectIdentifier,
} from '../utils/identifiers.js';
import { hashPassword, verifyPassword, needsPasswordRehash, validatePasswordPolicy } from '../utils/password.js';
import { sha256Hex } from '../utils/crypto.js';
import { extractClientIp, anonymizeIpPrefix, summarizeUserAgent } from '../utils/ip.js';
import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { enforceCaptchaIfEnabled } from '../utils/captcha.js';

export class AuthService {
  constructor({
    pool,
    userRepo,
    rbacRepo,
    auditRepo,
    sessionRepo,
    tokenService,
    otpService,
    verificationService,
    emailProvider,
    captchaProvider,
    config,
  }) {
    this.pool = pool;
    this.userRepo = userRepo;
    this.rbacRepo = rbacRepo;
    this.auditRepo = auditRepo;
    this.sessionRepo = sessionRepo;
    this.tokenService = tokenService;
    this.otpService = otpService;
    this.verificationService = verificationService;
    this.emailProvider = emailProvider;
    this.captchaProvider = captchaProvider;
    this.config = config;
  }

  
  async _deliverRegistrationVerification(user, req) {
    if (!this.config.features['email-verification'] || !user?.email) {
      return {
        verification: null,
        emailDelivery: { status: 'skipped' },
      };
    }

    if (!this.emailProvider?.isConfigured()) {
      return {
        verification: null,
        emailDelivery: {
          status: 'unconfigured',
          retryable: false,
          message:
            'Email delivery is not configured. Set SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL, or EMAIL_PROVIDER=test for local development.',
        },
      };
    }

    try {
      const modePref = this.config.verification.emailMethod === 'link' ? 'link' : 'otp';
      const verification = await this.verificationService.sendEmailVerification(user, modePref, req);
      return {
        verification,
        emailDelivery: { status: 'sent', retryable: false },
      };
    } catch (err) {
      return {
        verification: null,
        emailDelivery: {
          status: 'failed',
          retryable: true,
          code: err.code || ERROR_CODES.PROVIDER_ERROR,
          message: err.message || 'Failed to deliver verification email.',
        },
      };
    }
  }

  async _recoverUnverifiedRegistration({
    emailNormalized,
    usernameNormalized,
    phoneE164,
    password,
    req,
  }) {
    // Recovery is email-keyed only. Username/phone mismatches against the
    // pending account (or collisions with a different account) must not
    // mutate identity — they fall through to the normal duplicate path.
    if (!emailNormalized || !password) {
      return null;
    }

    const byEmail = await this.userRepo.findByIdentifier('email', emailNormalized);
    if (!byEmail) {
      return null;
    }

    if (
      byEmail.account_status !== 'pending_verification' ||
      byEmail.email_verified_at ||
      byEmail.email_normalized !== emailNormalized
    ) {
      return null;
    }

    if (usernameNormalized) {
      if (
        byEmail.username_normalized &&
        byEmail.username_normalized !== usernameNormalized
      ) {
        return null;
      }
      const byUsername = await this.userRepo.findByIdentifier(
        'username',
        usernameNormalized,
      );
      if (byUsername && byUsername.id !== byEmail.id) {
        return null;
      }
    }

    if (phoneE164) {
      if (byEmail.phone_e164 && byEmail.phone_e164 !== phoneE164) {
        return null;
      }
      const byPhone = await this.userRepo.findByIdentifier('phone', phoneE164);
      if (byPhone && byPhone.id !== byEmail.id) {
        return null;
      }
    }

    // Proof of ownership: retry must present the same password already stored
    // for the pending account. Never overwrite password, phone, roles, or identity.
    if (!byEmail.password_hash) {
      return null;
    }
    const ownsAccount = await verifyPassword(byEmail.password_hash, password);
    if (!ownsAccount) {
      return null;
    }

    const user = await this.userRepo.findById(byEmail.id);
    const delivery = await this._deliverRegistrationVerification(user, req);

    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.registration_recovered',
      ipAddress: extractClientIp(req),
      userAgent: req.headers?.['user-agent'] || null,
      metadata: {
        emailDelivery: delivery.emailDelivery?.status || null,
        passwordChanged: false,
        identityChanged: false,
      },
    });

    return {
      user: await this.formatPublicUser(user),
      requiresEmailVerification: true,
      requiresApproval: false,
      authenticated: false,
      verification: delivery.verification,
      emailDelivery: delivery.emailDelivery,
      recovered: true,
      session: null,
    };
  }

  async _enforceCaptchaIfEnabled(captchaToken, req) {
    await enforceCaptchaIfEnabled({
      config: this.config,
      captchaProvider: this.captchaProvider,
      captchaToken,
      req,
    });
  }

  async register(rawInput, req) {
    const mode = this.config.registration.mode;
    if (mode === 'disabled' || mode === 'admin_only') {
      throw new AuthError(ERROR_CODES.REGISTRATION_DISABLED, 'Public registration is disabled.', 403);
    }

    await this._enforceCaptchaIfEnabled(rawInput?.captchaToken, req);

    const { baseSchema, fields } = buildDynamicRegistrationSchema(this.config, rawInput);
    const parsed = baseSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Validation failed.', 400, {
        issues: parsed.error.issues,
      });
    }
    const data = parsed.data;

    // Invitation-only check
    let validInvitation = null;
    if (mode === 'invite_only' || data.invitationToken) {
      if (!this.config.features['invitation-registration'] && mode === 'invite_only') {
        throw new AuthError(ERROR_CODES.REGISTRATION_DISABLED, 'Invitation registration is not enabled.', 403);
      }
      if (!data.invitationToken) {
        throw new AuthError(ERROR_CODES.INVITATION_REQUIRED, 'A valid invitation token is required to register.', 403);
      }
      validInvitation = await this.auditRepo.findValidInvitation(sha256Hex(data.invitationToken));
      if (!validInvitation) {
        throw new AuthError(ERROR_CODES.INVITATION_INVALID, 'Invitation token is invalid or expired.', 400);
      }
    }

    const emailRaw = data.email?.trim() || null;
    const emailNormalized = emailRaw ? normalizeEmail(emailRaw) : null;
    if (emailRaw && !isValidEmail(emailNormalized)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Invalid email address format.', 400);
    }
    if (validInvitation?.email_normalized && emailNormalized !== validInvitation.email_normalized) {
      throw new AuthError(ERROR_CODES.INVITATION_INVALID, 'Invitation email does not match registration email.', 400);
    }

    const usernameRaw = data.username?.trim() || null;
    const usernameNormalized = usernameRaw ? normalizeUsername(usernameRaw) : null;
    if (usernameRaw && !isValidUsername(usernameRaw)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Invalid username format.', 400);
    }

    const dialCode = data.countryDialingCode || '';
    const phoneRaw = data.phoneNumber?.trim() || null;
    const phoneE164 = phoneRaw ? normalizePhoneE164(phoneRaw, dialCode) : null;
    if (phoneRaw && !isValidPhoneE164(phoneE164)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Phone number must be valid E.164 format.', 400);
    }

    if (!emailNormalized && !usernameNormalized && !phoneE164) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'At least one contact or username identifier is required.', 400);
    }

    if (data.password) {
      if (data.confirmPassword !== undefined && data.password !== data.confirmPassword) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Passwords do not match.', 400);
      }
      const policy = validatePasswordPolicy(data.password, this.config.passwordPolicy, [emailRaw, usernameRaw]);
      if (!policy.valid) {
        throw new AuthError(ERROR_CODES.PASSWORD_POLICY_FAILED, policy.errors[0], 400, { errors: policy.errors });
      }
    }

    const passwordHash = data.password ? await hashPassword(data.password) : null;

    // Build allowlisted profile columns & custom JSON attributes from configured fields
    const profileColumns = {};
    const customAttributes = {};
    for (const field of fields) {
      const val = data[field.name];
      if (val === undefined) continue;
      if (field.storageTarget?.startsWith('profile.')) {
        const col = field.storageTarget.slice('profile.'.length);
        if (col === 'alternative_phone_e164' && val) {
          const alt = normalizePhoneE164(val, dialCode);
          if (!isValidPhoneE164(alt)) {
            throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Alternative phone must be valid E.164 format.', 400);
          }
          profileColumns[col] = alt;
        } else {
          profileColumns[col] = val;
        }
      } else if (field.storageTarget?.startsWith('custom.')) {
        const key = field.storageTarget.slice('custom.'.length);
        customAttributes[key] = val;
      }
    }
    if (Object.keys(customAttributes).length > 0) {
      profileColumns.custom_attributes = customAttributes;
    }

    const requireApproval = mode === 'approval_required' || Boolean(this.config.features['account-approval'] && mode === 'approval_required');
    const requireEmailVerif = Boolean(this.config.features['email-verification'] && this.config.verification.requireEmailVerification && emailNormalized);
    let initialStatus = 'active';
    if (requireApproval) initialStatus = 'pending_approval';
    else if (requireEmailVerif) initialStatus = 'pending_verification';

    const ipAddress = extractClientIp(req);
    const userAgent = req.headers?.['user-agent'] || null;

    const recovered = await this._recoverUnverifiedRegistration({
      emailNormalized,
      usernameNormalized,
      phoneE164,
      password: data.password || null,
      req,
    });
    if (recovered) {
      return recovered;
    }

    const userId = await withTransaction(this.pool, async (conn) => {
      const conflict = await this.userRepo.existsConflict({ emailNormalized, usernameNormalized, phoneE164 }, conn);
      if (conflict) {
        throw new AuthError(
          ERROR_CODES.DUPLICATE_ACCOUNT,
          'An account with one of the supplied identifiers already exists.',
          409,
        );
      }

      const createdId = await this.userRepo.createUser(conn, {
        email: emailRaw,
        emailNormalized,
        username: usernameRaw,
        usernameNormalized,
        phoneE164,
        passwordHash,
        accountStatus: initialStatus,
      });

      await this.userRepo.createProfile(conn, createdId, profileColumns);

      // Assign roles (never from public body; only default role or invitation-authorized roles)
      const rolesToAssign = validInvitation?.role_slugs
        ? (typeof validInvitation.role_slugs === 'string' ? JSON.parse(validInvitation.role_slugs) : validInvitation.role_slugs)
        : [this.config.registration.defaultRoleSlug || 'user'];

      for (const slug of rolesToAssign) {
        await this.rbacRepo.assignRoleBySlug(conn, createdId, slug, validInvitation?.invited_by || null);
      }

      if (validInvitation) {
        const accepted = await this.auditRepo.markInvitationAcceptedAtomic(conn, validInvitation.id, createdId);
        if (!accepted) {
          throw new AuthError(ERROR_CODES.INVITATION_INVALID, 'Invitation has already been consumed.', 409);
        }
      }

      // Record legal consents
      if (this.config.features['terms-consent'] && data.acceptTerms) {
        await this.auditRepo.recordConsent(conn, {
          userId: createdId,
          consentType: 'terms',
          version: this.config.legal.termsVersion,
          granted: true,
          ipAddress,
          userAgent,
        });
      }
      if (this.config.features['privacy-consent'] && data.acceptPrivacy) {
        await this.auditRepo.recordConsent(conn, {
          userId: createdId,
          consentType: 'privacy',
          version: this.config.legal.privacyVersion,
          granted: true,
          ipAddress,
          userAgent,
        });
      }
      if (this.config.features['marketing-consent']) {
        await this.auditRepo.recordConsent(conn, {
          userId: createdId,
          consentType: 'marketing',
          version: this.config.legal.marketingVersion,
          granted: Boolean(data.marketingConsent),
          ipAddress,
          userAgent,
        });
      }

      await this.auditRepo.logEvent({
        userId: createdId,
        eventType: 'auth.registered',
        ipAddress,
        userAgent,
        metadata: { status: initialStatus, viaInvitation: Boolean(validInvitation) },
      }, conn);

      return createdId;
    });

    const user = await this.userRepo.findById(userId);
    const delivery = await this._deliverRegistrationVerification(user, req);
    const verification = delivery.verification;
    const emailDelivery = delivery.emailDelivery;

    if (initialStatus === 'active' && emailRaw && this.emailProvider?.isConfigured()) {
      const tpl = renderEmailTemplate(
        'welcome',
        { recipientName: user.first_name || user.full_name || emailRaw },
        this.config.branding,
      );
      await this.emailProvider.send({ to: emailRaw, ...tpl, purpose: 'welcome' }).catch(() => {});
    }

    let session = null;
    const autoLoginAfterRegistration = Boolean(this.config.navigation?.autoLoginAfterRegistration);
    if (initialStatus === 'active' && autoLoginAfterRegistration) {
      session = await this.tokenService.issueNewSession({ userId, rememberMe: false, req });
    }

    return {
      user: await this.formatPublicUser(user),
      requiresEmailVerification: initialStatus === 'pending_verification',
      requiresApproval: initialStatus === 'pending_approval',
      authenticated: Boolean(session),
      verification,
      emailDelivery,
      recovered: false,
      session,
    };
  }

  async loginWithPassword({ identifier, identifierType = 'auto', password, rememberMe = false, captchaToken }, req) {
    await this._enforceCaptchaIfEnabled(captchaToken, req);

    const enabled = {
      email: Boolean(this.config.features['email-login']),
      username: Boolean(this.config.features['username-login']),
      phone: Boolean(this.config.features['phone-login']),
    };

    let detected = null;
    if (identifierType === 'auto') {
      detected = detectIdentifier(identifier, enabled);
    } else if (identifierType === 'email' && isValidEmail(identifier)) {
      detected = { type: 'email', enabled: enabled.email, normalized: normalizeEmail(identifier) };
    } else if (identifierType === 'username' && isValidUsername(identifier)) {
      detected = { type: 'username', enabled: enabled.username, normalized: normalizeUsername(identifier) };
    } else if (identifierType === 'phone') {
      const e164 = normalizePhoneE164(identifier);
      if (isValidPhoneE164(e164)) {
        detected = { type: 'phone', enabled: enabled.phone, normalized: e164 };
      }
    }

    if (!detected) {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials.', 401);
    }
    if (!detected.enabled) {
      throw new AuthError(ERROR_CODES.FEATURE_DISABLED, `Login with ${detected.type} is disabled.`, 403);
    }

    const ip = extractClientIp(req);
    const identifierHash = sha256Hex(`${detected.type}:${detected.normalized}`);
    const user = await this.userRepo.findByIdentifier(detected.type, detected.normalized);

    if (!user || !user.password_hash) {
      await this.userRepo.recordLoginAttempt({
        identifierHash,
        userId: user?.id || null,
        ipAddress: ip,
        method: `password:${detected.type}`,
        success: false,
        failureReason: 'not_found_or_no_password',
      });
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials.', 401);
    }

    // Check account status & lockout
    this._assertAccountCanLogin(user);

    const passwordOk = await verifyPassword(user.password_hash, password);
    if (!passwordOk) {
      await this.userRepo.incrementFailedAttempts(
        user.id,
        this.config.lockout.maxFailedAttempts,
        this.config.lockout.lockoutDurationSeconds,
      );
      await this.userRepo.recordLoginAttempt({
        identifierHash,
        userId: user.id,
        ipAddress: ip,
        method: `password:${detected.type}`,
        success: false,
        failureReason: 'bad_password',
      });
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials.', 401);
    }

    // Upgrade Argon2id hash parameters transparently if outdated
    if (needsPasswordRehash(user.password_hash)) {
      const upgraded = await hashPassword(password);
      await this.userRepo.updatePassword(this.pool, user.id, upgraded);
    }

    return this._completeLoginForUser(user, { rememberMe, method: `password:${detected.type}`, identifierHash, req });
  }

  _assertAccountCanLogin(user) {
    if (user.account_status === 'deleted') {
      throw new AuthError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials.', 401);
    }
    if (user.account_status === 'suspended') {
      throw new AuthError(ERROR_CODES.ACCOUNT_SUSPENDED, 'Your account has been suspended.', 403);
    }
    if (user.account_status === 'deactivated') {
      throw new AuthError(ERROR_CODES.ACCOUNT_DEACTIVATED, 'Your account has been deactivated.', 403);
    }
    if (user.account_status === 'pending_approval') {
      throw new AuthError(ERROR_CODES.ACCOUNT_PENDING_APPROVAL, 'Your account is pending administrator approval.', 403);
    }
    if (user.account_status === 'pending_verification' || (this.config.features['email-verification'] && this.config.verification.requireEmailVerification && !user.email_verified_at)) {
      throw new AuthError(ERROR_CODES.EMAIL_NOT_VERIFIED, 'Please verify your email address before signing in.', 403);
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      throw new AuthError(ERROR_CODES.ACCOUNT_LOCKED, 'Account temporarily locked due to repeated failed attempts.', 423);
    }
  }

  async _completeLoginForUser(user, { rememberMe, method, identifierHash = null, req }) {
    const ip = extractClientIp(req);
    const ipPrefix = anonymizeIpPrefix(ip);

    await this.userRepo.resetLoginFailuresAndTouch(user.id, ipPrefix);
    await this.userRepo.recordLoginAttempt({
      identifierHash: identifierHash || sha256Hex(user.id),
      userId: user.id,
      ipAddress: ip,
      method,
      success: true,
    });

    // Enforce MFA if enabled on user or required by policy
    if (this.config.features['two-factor-authentication'] && user.mfa_enabled) {
      return {
        mfaRequired: true,
        userId: user.id,
        rememberMe: Boolean(rememberMe),
      };
    }

    const session = await this.tokenService.issueNewSession({ userId: user.id, rememberMe, req });
    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.login_success',
      ipAddress: ip,
      userAgent: req.headers?.['user-agent'],
      metadata: { method, sessionId: session.sessionId },
    });

    if (this.config.features['login-notifications'] && user.email && this.emailProvider?.isConfigured()) {
      const { deviceLabel } = summarizeUserAgent(req.headers?.['user-agent']);
      const tpl = renderEmailTemplate(
        'new-login-notification',
        { recipientName: user.first_name || user.full_name || user.email, deviceLabel, ipPrefix },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, ...tpl }).catch(() => {});
    }

    return {
      mfaRequired: false,
      user: await this.formatPublicUser(user),
      session,
    };
  }

  async requestPasswordlessOtp({ channel, destination, captchaToken }, req) {
    await this._enforceCaptchaIfEnabled(captchaToken, req);
    if (channel === 'email') {
      if (!this.config.features['email-otp']) throw new AuthError(ERROR_CODES.FEATURE_DISABLED, 'Email OTP disabled.', 404);
      if (!this.emailProvider?.isConfigured()) throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Email provider not configured.', 503);
      const norm = normalizeEmail(destination);
      if (!isValidEmail(norm)) throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Valid email required.', 400);
      const user = await this.userRepo.findByIdentifier('email', norm);
      if (!user || user.account_status !== 'active') {
        return { accepted: true };
      }
      const ch = await this.otpService.createChallenge({
        userId: user.id,
        channel: 'email',
        purpose: 'passwordless_login',
        destination: norm,
        mode: 'otp',
        req,
      });
      const tpl = renderEmailTemplate(
        'email-verification-otp',
        { recipientName: user.first_name || user.email, otp: ch.secret, expiresMinutes: Math.round(ch.expiresInSeconds / 60) },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, subject: `${this.config.branding.name}: Sign-in code`, text: tpl.text, html: tpl.html });
      return { accepted: true, challengeId: ch.challengeId, expiresInSeconds: ch.expiresInSeconds, resendCooldownSeconds: ch.resendCooldownSeconds };
    }

    throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Only email OTP passwordless login is supported.', 400);
  }

  async verifyPasswordlessOtp({ challengeId, channel, destination, code, rememberMe = false }, req) {
    if (channel && channel !== 'email') {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Only email OTP passwordless login is supported.', 400);
    }
    const destNorm = normalizeEmail(destination);
    const verified = await this.otpService.verifyChallenge({
      challengeId,
      channel,
      purpose: 'passwordless_login',
      destination: destNorm,
      secretCode: code,
      req,
    });
    const user = await this.userRepo.findById(verified.user_id);
    if (!user) throw new AuthError(ERROR_CODES.UNAUTHORIZED, 'Account not found.', 401);
    this._assertAccountCanLogin(user);
    return this._completeLoginForUser(user, { rememberMe, method: `otp:${verified.channel}`, req });
  }

  async requestMagicLink({ email, captchaToken }, req) {
    await this._enforceCaptchaIfEnabled(captchaToken, req);
    if (!this.emailProvider?.isConfigured()) {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Email provider is not configured.', 503);
    }
    const norm = normalizeEmail(email);
    if (!isValidEmail(norm)) throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Valid email required.', 400);
    const user = await this.userRepo.findByIdentifier('email', norm);
    if (!user || user.account_status !== 'active') {
      return { accepted: true };
    }
    const ch = await this.otpService.createChallenge({
      userId: user.id,
      channel: 'email',
      purpose: 'magic_link_login',
      destination: norm,
      mode: 'link',
      req,
    });
    const actionUrl = `${this.config.appUrl}/login?magicChallengeId=${encodeURIComponent(ch.challengeId)}&magicToken=${encodeURIComponent(ch.secret)}`;
    const tpl = renderEmailTemplate(
      'magic-link-login',
      { recipientName: user.first_name || user.email, actionUrl, expiresMinutes: Math.round(ch.expiresInSeconds / 60) },
      this.config.branding,
    );
    await this.emailProvider.send({ to: user.email, ...tpl });
    return { accepted: true };
  }

  async verifyMagicLink({ challengeId, token, rememberMe = false }, req) {
    const verified = await this.otpService.verifyChallenge({
      challengeId,
      channel: 'email',
      purpose: 'magic_link_login',
      secretCode: token,
      req,
    });
    const user = await this.userRepo.findById(verified.user_id);
    if (!user) throw new AuthError(ERROR_CODES.UNAUTHORIZED, 'Account not found.', 401);
    this._assertAccountCanLogin(user);
    return this._completeLoginForUser(user, { rememberMe, method: 'magic_link', req });
  }

  async formatPublicUser(user) {
    if (!user) return null;
    const rbac = await this.rbacRepo.getUserRolesAndPermissions(user.id);
    return {
      id: user.id,
      email: user.email,
      emailVerified: Boolean(user.email_verified_at),
      username: user.username,
      phoneNumber: user.phone_e164,
      phoneVerified: Boolean(user.phone_verified_at),
      accountStatus: user.account_status,
      mfaEnabled: Boolean(user.mfa_enabled),
      requireMfa: Boolean(user.require_mfa),
      roles: rbac.roles,
      permissions: rbac.permissions,
      profile: {
        firstName: user.first_name,
        middleName: user.middle_name,
        lastName: user.last_name,
        fullName: user.full_name,
        displayName: user.display_name,
        avatarUrl: user.avatar_url,
        countryDialingCode: user.country_dialing_code,
        alternativePhone: user.alternative_phone_e164,
        dateOfBirth: user.date_of_birth,
        gender: user.gender,
        country: user.country,
        stateProvince: user.state_province,
        city: user.city,
        postalCode: user.postal_code,
        addressLine1: user.address_line_1,
        addressLine2: user.address_line_2,
        companyName: user.company_name,
        organizationName: user.organization_name,
        jobTitle: user.job_title,
        department: user.department,
        customAttributes: typeof user.custom_attributes === 'string'
          ? JSON.parse(user.custom_attributes)
          : (user.custom_attributes || {}),
      },
      createdAt: user.created_at,
      lastLoginAt: user.last_login_at,
    };
  }
}
