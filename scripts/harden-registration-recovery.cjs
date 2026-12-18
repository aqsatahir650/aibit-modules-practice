const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'registry/auth-advanced/backend/services/AuthService.js');

let text = fs.readFileSync(SRC, 'utf8');

const oldFn = `  async _recoverUnverifiedRegistration({
    emailNormalized,
    usernameNormalized,
    phoneE164,
    passwordHash,
    req,
  }) {
    const byEmail = emailNormalized
      ? await this.userRepo.findByIdentifier('email', emailNormalized)
      : null;
    const byUsername = usernameNormalized
      ? await this.userRepo.findByIdentifier('username', usernameNormalized)
      : null;
    const byPhone = phoneE164
      ? await this.userRepo.findByIdentifier('phone', phoneE164)
      : null;

    const matched = [byEmail, byUsername, byPhone].filter(Boolean);
    const uniqueIds = [...new Set(matched.map((user) => user.id))];

    if (uniqueIds.length !== 1) {
      return null;
    }

    const existing = matched[0];
    if (
      existing.account_status !== 'pending_verification' ||
      existing.email_verified_at ||
      !emailNormalized ||
      existing.email_normalized !== emailNormalized
    ) {
      return null;
    }

    if (passwordHash) {
      await withTransaction(this.pool, async (conn) => {
        await this.userRepo.updatePassword(conn, existing.id, passwordHash);
      });
    }

    const user = await this.userRepo.findById(existing.id);
    const delivery = await this._deliverRegistrationVerification(user, req);

    await this.auditRepo.logEvent({
      userId: user.id,
      eventType: 'auth.registration_recovered',
      ipAddress: extractClientIp(req),
      userAgent: req.headers?.['user-agent'] || null,
      metadata: {
        emailDelivery: delivery.emailDelivery?.status || null,
      },
    });

    return {
      user: await this.formatPublicUser(user),
      requiresEmailVerification: true,
      requiresApproval: false,
      verification: delivery.verification,
      emailDelivery: delivery.emailDelivery,
      recovered: true,
      session: null,
    };
  }`;

const newFn = `  async _recoverUnverifiedRegistration({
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
      verification: delivery.verification,
      emailDelivery: delivery.emailDelivery,
      recovered: true,
      session: null,
    };
  }`;

if (!text.includes(oldFn)) {
    // Try normalizing CRLF
    const normalized = text.replace(/\r\n/g, '\n');
    const oldN = oldFn.replace(/\r\n/g, '\n');
    const newN = newFn.replace(/\r\n/g, '\n');
    if (!normalized.includes(oldN)) {
        console.error('recovery function block not found');
        process.exit(1);
    }
    text = normalized.replace(oldN, newN);
} else {
    text = text.replace(oldFn, newFn);
}

text = text.replace(
    `const recovered = await this._recoverUnverifiedRegistration({
      emailNormalized,
      usernameNormalized,
      phoneE164,
      passwordHash,
      req,
    });`,
    `const recovered = await this._recoverUnverifiedRegistration({
      emailNormalized,
      usernameNormalized,
      phoneE164,
      password: data.password || null,
      req,
    });`
);

fs.writeFileSync(SRC, text);

// Strengthen route mounting: also require process.env.NODE_ENV !== production
const routes = path.join(
    ROOT,
    'registry/auth-advanced/backend/routes/customerRoutes.js'
);
let routeText = fs.readFileSync(routes, 'utf8');
routeText = routeText.replace(
    `if (config.nodeEnv !== 'production' && config.email?.provider === 'test' && devEmailCtrl) {`,
    `if (
    config.nodeEnv !== 'production' &&
    process.env.NODE_ENV !== 'production' &&
    config.email?.provider === 'test' &&
    devEmailCtrl
  ) {`
);
fs.writeFileSync(routes, routeText);

console.log('hardened recovery + production route gate');
