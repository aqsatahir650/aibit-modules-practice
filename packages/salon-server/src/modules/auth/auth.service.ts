import type { Knex } from "knex";
import bcrypt from "bcryptjs";
import {
  assertCompleteProfile,
  assertDob,
  assertEmail,
  assertGender,
  assertName,
  assertOtpCode,
  assertPassword,
  isSamePhoneIdentity,
  normalizeAndAssertPhone,
  phoneUniqueKey,
} from "../../common/validation-rules.js";
import { toPublicAssetUrl } from "../../common/assets.js";
import { errors } from "../../common/errors/app-error.js";
import { newId, randomToken, sha256 } from "../../common/ids.js";
import { ADMIN_PERMISSION_KEYS, type Audience } from "../../config/constants.js";
import { env } from "../../config/env.js";
import { parseAdminPermissions } from "../../middleware/authorize.js";
import type { MailService } from "../mail/mail.service.js";
import { ReferenceService } from "../shared/reference.service.js";
import {
  accessTokenTtlSeconds,
  refreshTokenTtlSeconds,
  signAccessToken,
  signRefreshToken,
  signSseTicket,
  verifyRefreshToken,
} from "./token.service.js";
import type { Actor } from "./auth.types.js";
import { verifyOAuthIdentity, type OAuthProvider } from "./oauth.service.js";

type RegisterInput = {
  email: string;
  /** Required for normal email signup. Omitted for OAuth (passwordSetByUser: false). */
  password?: string;
  firstName: string;
  lastName?: string;
  mobile?: string;
  countryCode?: string;
  dateOfBirth?: string;
  gender?: string;
  preferredSalonId?: string;
  audience: Audience;
  /** False for OAuth-created accounts (no password / hasPassword: false). Default true. */
  passwordSetByUser?: boolean;
};

function sixDigitOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Generic login failure — never reveal whether email or password was wrong. */
const INVALID_LOGIN_CREDENTIALS = "Incorrect email or password";

/**
 * Precomputed bcrypt hash used only so a missing-user login path still pays
 * compare cost (reduces email-enumeration timing differences).
 * Password material: `__invalid_login_dummy__`
 */
const LOGIN_DUMMY_PASSWORD_HASH =
  "$2b$10$wzsjO0pMJYK8hKQYTnGl.O7ZAWWp2z5IwmLW.sErA/KPkLyqPZr9K";

/** Hash OTP with user id so 6-digit codes stay unique across users (uq_email_token_hash). */
function otpTokenHash(userId: string, otp: string): string {
  const digits = String(otp || "").replace(/\D/g, "");
  return sha256(`${userId}:${digits}`);
}

/**
 * Store expiry with MySQL NOW() so it matches created_at timezone.
 * JS `new Date(...)` + dateStrings falsely marks OTPs expired on PKT hosts
 * (UTC wall-clock written, then parsed as local).
 */
function expiresInSecondsSql(db: Knex, seconds: number) {
  return db.raw("DATE_ADD(NOW(3), INTERVAL ? SECOND)", [Math.max(0, Math.floor(seconds))]);
}

async function enforceAuthEmailCooldown(
  db: Knex,
  mail: MailService,
  userId: string,
  purposes: string[],
) {
  if (mail.minIntervalMs <= 0) return;

  const since = new Date(Date.now() - mail.minIntervalMs);
  const recent = await db("email_tokens")
    .where({ user_id: userId })
    .whereIn("purpose", purposes)
    .andWhere("created_at", ">=", since)
    .orderBy("created_at", "desc")
    .first();
  if (!recent) return;

  // MySQL DATETIME can be timezone-ambiguous; if the window has clearly elapsed, allow.
  const createdAtMs = new Date(recent.created_at).getTime();
  const elapsedMs = Number.isFinite(createdAtMs) ? Math.max(0, Date.now() - createdAtMs) : 0;
  const remainingMs = mail.minIntervalMs - elapsedMs;
  if (remainingMs <= 0) return;

  const waitSec = Math.max(1, Math.ceil(remainingMs / 1000));
  throw errors.rateLimit(`Please wait ${waitSec} seconds before requesting another email`, {
    retryAfter: waitSec,
    cooldownSeconds: waitSec,
  });
}

export class AuthService {
  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService,
    private readonly mail: MailService,
  ) {}

  async getEmailPolicy() {
    return {
      resendCooldownSeconds: Math.max(0, Number(env.SMTP_MIN_INTERVAL_SECONDS) || 0),
      emailVerifyOtpTtlSeconds: Math.max(60, Number(env.EMAIL_VERIFY_OTP_TTL_SECONDS) || 86_400),
      passwordResetOtpTtlSeconds: Math.max(60, Number(env.PASSWORD_RESET_OTP_TTL_SECONDS) || 7_200),
      passwordResetTicketTtlSeconds: Math.max(60, Number(env.PASSWORD_RESET_TICKET_TTL_SECONDS) || 1_800),
      requireEmailVerification: Boolean(env.REQUIRE_EMAIL_VERIFICATION || this.mail.isConfigured),
    };
  }

  /**
   * One phone → one account. Matches national digits (+ dial when both sides have it).
   * Verified / active owners block; abandoned unverified owners can be cleared for a fresh signup.
   */
  private async assertMobileAvailableForSignup(
    mobile: string,
    countryCode: string | null | undefined,
    opts?: { excludeUserId?: string; allowClearUnverified?: boolean },
  ): Promise<void> {
    const candidates = await this.db("profiles as p")
      .leftJoin("users as u", "u.id", "p.id")
      .where({ "p.mobile": mobile })
      .select(
        "p.id",
        "p.mobile",
        "p.country_code",
        "p.email",
        "u.email_verified_at",
      );
    const matches = candidates.filter(
      (row) =>
        (!opts?.excludeUserId || String(row.id) !== String(opts.excludeUserId)) &&
        isSamePhoneIdentity(mobile, countryCode, row.mobile, row.country_code),
    );
    if (!matches.length) return;

    const blocking = matches.filter((row) => Boolean(row.email_verified_at));
    if (blocking.length) {
      throw errors.conflict("An account with this phone number already exists");
    }

    // Unverified abandoned signups holding this phone — clear mobile so the new signup can proceed.
    // Do not delete those accounts (they may still complete verify with a different phone later).
    if (opts?.allowClearUnverified !== false) {
      const ids = matches.map((row) => String(row.id));
      if (ids.length) {
        await this.db("profiles").whereIn("id", ids).update({ mobile: null, phone_key: null });
      }
      return;
    }

    throw errors.conflict("An account with this phone number already exists");
  }

  async registerCustomer(input: RegisterInput) {
    if (input.audience === "admin") throw errors.forbidden("Use the admin invite flow");
    // OAuth provisioning must not use email/password length rules (max 16).
    const isOAuthProvision = input.passwordSetByUser === false;
    if (!isOAuthProvision) {
      if (!input.password) throw errors.validation("Password is required");
      assertPassword(input.password);
    }
    assertName(input.firstName, "First name");
    if (input.lastName) assertName(input.lastName, "Last name");
    const email = assertEmail(input.email);
    const countryCode = input.countryCode ?? "+92";
    // Password signup requires a unique phone. OAuth may create the account first and collect phone later.
    const requireMobile = !isOAuthProvision;
    const mobile = normalizeAndAssertPhone(input.mobile, countryCode, requireMobile);
    if (requireMobile && !mobile) throw errors.validation("Mobile number is required");
    assertDob(input.dateOfBirth);
    const gender = assertGender(input.gender);
    if (env.REQUIRE_PREFERRED_SALON_ON_REGISTER && !input.preferredSalonId) {
      throw errors.validation("Preferred salon is required");
    }
    if (input.preferredSalonId) {
      const salon = await this.db("salons").where({ id: input.preferredSalonId }).whereNull("deleted_at").first();
      if (!salon) throw errors.validation("Preferred salon is invalid");
    }
    // Single lookup: user + admin flag (avoids a second round-trip on the hot conflict path).
    const existing = await this.db("users as u")
      .leftJoin("admins as a", function joinActiveAdmin() {
        this.on("a.user_id", "=", "u.id").andOnVal("a.is_active", 1);
      })
      .leftJoin("profiles as p", "p.id", "u.id")
      .where("u.email", email)
      .select(
        "u.id",
        "u.email_verified_at",
        "a.id as admin_id",
        "p.role as profile_role",
      )
      .first();
    if (existing) {
      const isAdmin =
        Boolean(existing.admin_id) || String(existing.profile_role || "").toLowerCase() === "admin";
      // Never allow customer signup (or abandoned-signup wipe) against an admin/manager email.
      if (isAdmin) {
        throw errors.conflict(
          "This email is registered as the Admin, you cannot use this email.",
        );
      }
      if (existing.email_verified_at) {
        throw errors.conflict("An account with this email already exists");
      }
      // If the email exists but is NOT verified, we consider it an abandoned signup.
      // We delete the old unverified record so the user can start a fresh signup process.
      await this.db.transaction(async (trx) => {
        await trx("profiles").where({ id: existing.id }).delete();
        await trx("email_tokens").where({ user_id: existing.id }).delete();
        await trx("refresh_tokens").where({ user_id: existing.id }).delete();
        await trx("users").where({ id: existing.id }).delete();
      });
    }

    if (mobile) {
      await this.assertMobileAvailableForSignup(mobile, countryCode, {
        allowClearUnverified: true,
      });
    }

    const id = newId();
    // OAuth: null hash → hasPassword false; email/password login already rejects missing hash.
    const passwordHash = isOAuthProvision ? null : await bcrypt.hash(input.password as string, 10);
    const ref = await this.references.next("customer");

    const passwordSetByUser = isOAuthProvision ? 0 : 1;

    await this.db.transaction(async (trx) => {
      await trx("users").insert({
        id,
        email,
        password_hash: passwordHash,
        password_set_by_user: passwordSetByUser,
        email_verified_at: null,
      });
      await trx("profiles").insert({
        id,
        first_name: input.firstName.trim(),
        last_name: input.lastName?.trim() ?? null,
        mobile,
        country_code: countryCode,
        phone_key: mobile ? phoneUniqueKey(mobile, countryCode) : null,
        email,
        date_of_birth: input.dateOfBirth ?? null,
        gender,
        role: "customer",
        account_status: "active",
        preferred_salon_id: input.preferredSalonId ?? null,
        customer_number: ref.number,
        year: ref.year,
        month: ref.month,
        reference_id: ref.referenceId,
      });
    });

    // Skip verification only when explicitly disabled AND SMTP is not configured.
    const mustVerify = env.REQUIRE_EMAIL_VERIFICATION || this.mail.isConfigured;
    if (!mustVerify) {
      await this.db("users").where({ id }).update({ email_verified_at: this.db.fn.now() });
      return { userId: id, verified: true, delivery: "skipped" as const };
    }

    const otp = sixDigitOtp();
    assertOtpCode(otp);
    await this.db("email_tokens").insert({
      id: newId(),
      user_id: id,
      purpose: "verify_email",
      token_hash: otpTokenHash(id, otp),
      expires_at: expiresInSecondsSql(this.db, env.EMAIL_VERIFY_OTP_TTL_SECONDS),
    });

    const delivery = await this.mail.sendVerificationCode(email, otp);

    const cooldownSeconds = Math.ceil(this.mail.minIntervalMs / 1000);
    if (env.DEV_EXPOSE_AUTH_TOKENS) {
      return {
        userId: id,
        verificationToken: otp,
        sent: delivery.delivered,
        delivery: delivery.mode === "smtp" ? ("email" as const) : ("dev_exposed" as const),
        cooldownSeconds,
      };
    }
    return { userId: id, sent: true, delivery: "email" as const, cooldownSeconds };
  }

  async verifyEmail(token: string, email?: string) {
    const trimmed = String(token || "").trim();
    if (/^\d+$/.test(trimmed)) assertOtpCode(trimmed);
    else if (trimmed.length < 6) throw errors.validation("Invalid or expired verification code");

    if (!email) {
      throw errors.validation("Email is required to verify your code");
    }

    const user = await this.db("users").where({ email: assertEmail(email) }).first();
    if (!user) throw errors.business("Invalid or expired verification code");

    if (user.email_verified_at) {
      return { verified: true, alreadyVerified: true };
    }

    const otpDigits = trimmed.replace(/\D/g, "");
    const row = await this.db("email_tokens")
      .where({
        user_id: user.id,
        token_hash: otpTokenHash(user.id, otpDigits || trimmed),
        purpose: "verify_email",
      })
      .whereNull("consumed_at")
      .whereRaw("expires_at > NOW(3)")
      .first();

    if (!row) {
      throw errors.business("Invalid or expired verification code");
    }
    await this.db("users").where({ id: row.user_id }).update({ email_verified_at: this.db.fn.now() });
    await this.db("email_tokens").where({ id: row.id }).update({ consumed_at: this.db.fn.now() });
    return { verified: true };
  }

  async resendVerificationEmail(email: string) {
    const normalized = assertEmail(email);
    const user = await this.db("users").where({ email: normalized }).first();
    // Same shape whether or not the account exists
    if (!user) return { sent: true };
    if (user.email_verified_at) return { sent: true, alreadyVerified: true };

    await enforceAuthEmailCooldown(this.db, this.mail, user.id, ["verify_email"]);

    // Invalidate previous unused verify tokens
    await this.db("email_tokens")
      .where({ user_id: user.id, purpose: "verify_email" })
      .whereNull("consumed_at")
      .update({ consumed_at: this.db.fn.now() });

    const otp = sixDigitOtp();
    assertOtpCode(otp);
    await this.db("email_tokens").insert({
      id: newId(),
      user_id: user.id,
      purpose: "verify_email",
      token_hash: otpTokenHash(user.id, otp),
      expires_at: expiresInSecondsSql(this.db, env.EMAIL_VERIFY_OTP_TTL_SECONDS),
    });

    const delivery = await this.mail.sendVerificationCode(normalized, otp);
    const cooldownSeconds = Math.ceil(this.mail.minIntervalMs / 1000);
    if (env.DEV_EXPOSE_AUTH_TOKENS) {
      return {
        sent: true,
        verificationToken: otp,
        delivery: delivery.mode === "smtp" ? ("email" as const) : ("dev_exposed" as const),
        cooldownSeconds,
      };
    }
    return { sent: true, delivery: "email" as const, cooldownSeconds };
  }

  async login(email: string, password: string, audience: Audience) {
    if (!email?.trim() || !password) throw errors.validation("Email and password are required");
    const user = await this.db("users").where({ email: email.trim().toLowerCase() }).first();
    const passwordHash = user?.password_hash as string | undefined;
    const ok = await bcrypt.compare(password, passwordHash || LOGIN_DUMMY_PASSWORD_HASH);
    if (!passwordHash || !ok) {
      throw errors.unauthorized(INVALID_LOGIN_CREDENTIALS, {
        reason: "INVALID_CREDENTIALS",
      });
    }

    const actor = await this.buildActor(user.id, audience);
    if (actor.accountStatus && actor.accountStatus !== "active") {
      throw errors.forbidden("Account is inactive");
    }
    if (audience === "admin" && actor.role !== "admin") {
      throw errors.forbidden("This account cannot access the admin panel");
    }
    if (audience !== "admin" && actor.role === "admin") {
      throw errors.forbidden("Admin accounts cannot use the customer app");
    }
    if (actor.accountStatus !== "active") throw errors.forbidden("Account is inactive");
    const mustVerify = env.REQUIRE_EMAIL_VERIFICATION || this.mail.isConfigured;
    if (mustVerify && audience !== "admin" && actor.role === "customer" && !user.email_verified_at) {
      throw errors.forbidden("Please verify your email before signing in");
    }

    await this.db("users").where({ id: user.id }).update({ last_login_at: this.db.fn.now() });
    if (actor.role === "admin") {
      await this.db("admins").where({ user_id: user.id }).update({ last_login: this.db.fn.now() });
    }

    return this.issueSession(actor);
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; audience: Audience };
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw errors.unauthorized("Invalid refresh token");
    }
    const tokenHash = sha256(refreshToken);
    const active = await this.db("refresh_tokens")
      .where({ token_hash: tokenHash, user_id: payload.sub })
      .whereNull("revoked_at")
      .whereRaw("expires_at > NOW(3)")
      .first();
    if (active) {
      const actor = await this.buildActor(payload.sub, payload.audience);
      if (actor.accountStatus !== "active") throw errors.forbidden("Account is inactive");
      // Rotate: revoke presented refresh, issue a new pair (standard OAuth-style refresh).
      return this.issueSession(actor, active.id);
    }
    // Reuse detection: a previously rotated/revoked refresh was presented again.
    // Treat as theft and revoke all sessions for this user + audience.
    const revoked = await this.db("refresh_tokens")
      .where({ token_hash: tokenHash, user_id: payload.sub })
      .whereNotNull("revoked_at")
      .first();
    if (revoked) {
      const stillActive = await this.db("refresh_tokens")
        .where({ user_id: payload.sub, audience: payload.audience })
        .whereNull("revoked_at")
        .first();
      if (stillActive) {
        await this.db("refresh_tokens")
          .where({ user_id: payload.sub, audience: payload.audience })
          .whereNull("revoked_at")
          .update({ revoked_at: this.db.fn.now() });
        throw errors.unauthorized("Refresh token reuse detected. Please sign in again.");
      }
      throw errors.unauthorized("Refresh token expired");
    }
    throw errors.unauthorized("Refresh token expired");
  }

  async logout(refreshToken: string) {
    await this.db("refresh_tokens").where({ token_hash: sha256(refreshToken) }).update({ revoked_at: this.db.fn.now() });
    return { loggedOut: true };
  }

  async forgotPassword(email: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.db("users").where({ email: normalized }).first();
    if (!user) {
      throw errors.notFound("This email is not registered. Please enter a valid email.");
    }

    await enforceAuthEmailCooldown(this.db, this.mail, user.id, ["reset_password"]);

    // Invalidate previous unused reset tokens
    await this.db("email_tokens")
      .where({ user_id: user.id, purpose: "reset_password" })
      .whereNull("consumed_at")
      .update({ consumed_at: this.db.fn.now() });

    const otp = sixDigitOtp();
    assertOtpCode(otp);
    await this.db("email_tokens").insert({
      id: newId(),
      user_id: user.id,
      purpose: "reset_password",
      token_hash: otpTokenHash(user.id, otp),
      expires_at: expiresInSecondsSql(this.db, env.PASSWORD_RESET_OTP_TTL_SECONDS),
    });

    const delivery = await this.mail.sendPasswordResetCode(normalized, otp);
    const cooldownSeconds = Math.ceil(this.mail.minIntervalMs / 1000);
    if (env.DEV_EXPOSE_AUTH_TOKENS) {
      return {
        sent: true,
        resetToken: otp,
        delivery: delivery.mode === "smtp" ? ("email" as const) : ("dev_exposed" as const),
        cooldownSeconds,
      };
    }
    return { sent: true, delivery: "email" as const, cooldownSeconds };
  }

  async resetPassword(token: string, password: string) {
    assertPassword(password);
    const trimmed = String(token || "").trim();
    // Long one-time tokens from verify-reset-otp (not raw 6-digit OTP)
    if (trimmed.length < 10) throw errors.validation("Invalid or expired reset token");
    const row = await this.db("email_tokens")
      .where({ token_hash: sha256(trimmed), purpose: "reset_password" })
      .whereNull("consumed_at")
      .whereRaw("expires_at > NOW(3)")
      .first();
    if (!row) throw errors.business("Invalid or expired reset token");
    const passwordHash = await bcrypt.hash(password, 10);
    await this.db.transaction(async (trx) => {
      await trx("users").where({ id: row.user_id }).update({
        password_hash: passwordHash,
        password_set_by_user: 1,
      });
      await trx("email_tokens").where({ id: row.id }).update({ consumed_at: trx.fn.now() });
      await trx("refresh_tokens").where({ user_id: row.user_id }).update({ revoked_at: trx.fn.now() });
    });
    return { reset: true };
  }

  async verifyResetOtp(email: string, code: string) {
    assertEmail(email);
    const digits = String(code || "").replace(/\D/g, "");
    assertOtpCode(digits);
    const user = await this.db("users").where({ email: email.trim().toLowerCase() }).first();
    if (!user) throw errors.business("Invalid or expired code");
    const row = await this.db("email_tokens")
      .where({
        user_id: user.id,
        token_hash: otpTokenHash(user.id, digits),
        purpose: "reset_password",
      })
      .whereNull("consumed_at")
      .whereRaw("expires_at > NOW(3)")
      .first();
    if (!row) throw errors.business("Invalid or expired code");
    // Issue a longer one-time token so the code is not reused in the clear on reset
    const resetToken = randomToken();
    await this.db.transaction(async (trx) => {
      await trx("email_tokens").where({ id: row.id }).update({ consumed_at: trx.fn.now() });
      await trx("email_tokens").insert({
        id: newId(),
        user_id: user.id,
        purpose: "reset_password",
        token_hash: sha256(resetToken),
        expires_at: expiresInSecondsSql(trx, env.PASSWORD_RESET_TICKET_TTL_SECONDS),
      });
    });
    return { verified: true, resetToken };
  }

  async deleteAccount(userId: string, password: string) {
    if (!password) throw errors.validation("Password is required to delete your account");
    const user = await this.db("users").where({ id: userId }).first();
    if (!user?.password_hash) throw errors.notFound("User not found");
    const okPw = await bcrypt.compare(password, user.password_hash);
    if (!okPw) throw errors.unauthorized("Password is incorrect");
    const tombstoneEmail = `deleted+${userId.slice(0, 8)}@deleted.local`;
    await this.db.transaction(async (trx) => {
      await trx("profiles").where({ id: userId }).update({
        account_status: "inactive",
        deactivated_at: trx.fn.now(),
        email: tombstoneEmail,
        mobile: null,
        phone_key: null,
      });
      await trx("users").where({ id: userId }).update({
        email: tombstoneEmail,
        password_hash: await bcrypt.hash(randomToken(), 10),
        email_verified_at: null,
      });
      await trx("refresh_tokens").where({ user_id: userId }).update({ revoked_at: trx.fn.now() });
      await trx("email_tokens").where({ user_id: userId }).whereNull("consumed_at").update({ consumed_at: trx.fn.now() });
    });
    return { deleted: true };
  }

  async me(userId: string, audience: Audience) {
    return this.buildActor(userId, audience);
  }

  issueSseTicket(actor: Actor) {
    return { ticket: signSseTicket(actor.userId, actor.audience), expiresInSeconds: 90 };
  }

  async loginWithOAuth(input: {
    provider: OAuthProvider;
    idToken?: string;
    accessToken?: string;
    audience: Audience;
    firstName?: string;
    lastName?: string;
  }) {
    if (input.audience === "admin") throw errors.forbidden("Admin accounts cannot use social login");
    const identity = await verifyOAuthIdentity(input);
    let user = await this.db("users").where({ email: identity.email }).first();
    if (!user) {
      const created = await this.registerCustomer({
        email: identity.email,
        firstName: input.firstName || identity.firstName || identity.email.split("@")[0],
        lastName: input.lastName || identity.lastName,
        audience: input.audience,
        passwordSetByUser: false,
      });
      await this.db("users").where({ id: created.userId }).update({
        email_verified_at: this.db.fn.now(),
        password_set_by_user: 0,
        password_hash: null,
      });
      user = await this.db("users").where({ id: created.userId }).first();
    }
    const actor = await this.buildActor(user.id, input.audience);
    if (actor.role === "admin") throw errors.forbidden("Admin accounts cannot use the customer app");
    if (actor.accountStatus !== "active") throw errors.forbidden("Account is inactive");
    await this.db("users").where({ id: user.id }).update({ last_login_at: this.db.fn.now(), email_verified_at: user.email_verified_at ?? this.db.fn.now() });
    return this.issueSession(actor);
  }

  async getProfile(userId: string) {
    const user = await this.db("users").where({ id: userId }).first();
    if (!user) throw errors.notFound("User not found");
    const profile = await this.db("profiles").where({ id: userId }).first();
    const admin = await this.db("admins").where({ user_id: userId, is_active: 1 }).first();
    return {
      user: { id: user.id, email: user.email, emailVerifiedAt: user.email_verified_at },
      profile: profile
        ? {
            ...profile,
            profile_image_url: toPublicAssetUrl(profile.profile_image_url) ?? profile.profile_image_url,
          }
        : profile,
      admin: admin
        ? {
            ...admin,
            profile_image_url: toPublicAssetUrl(admin.profile_image_url) ?? admin.profile_image_url,
          }
        : admin,
    };
  }

  async updateProfile(userId: string, patch: Record<string, unknown>) {
    const allowed = [
      "first_name",
      "last_name",
      "mobile",
      "country_code",
      "date_of_birth",
      "gender",
      "profile_image_url",
      "currency",
      "preferred_salon_id",
    ];
    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in patch) data[key] = patch[key];
    }
    if ("first_name" in data) assertName(data.first_name as string, "First name");
    if ("last_name" in data && data.last_name) assertName(data.last_name as string, "Last name");
    if ("date_of_birth" in data) assertDob(data.date_of_birth as string);
    if ("gender" in data) data.gender = assertGender(data.gender as string);
    if ("mobile" in data) {
      data.mobile = normalizeAndAssertPhone(
        data.mobile as string,
        (data.country_code as string) ?? undefined,
      );
    }
    // Customers + admins both write profiles.profile_image_url.
    // Strip trailing slash and rewrite host to current PUBLIC_BASE_URL.
    if (typeof data.profile_image_url === "string") {
      data.profile_image_url =
        toPublicAssetUrl(data.profile_image_url) ?? String(data.profile_image_url).replace(/\/+$/, "");
    }
    if (Object.keys(data).length) {
      const existingProfile = await this.db("profiles").where({ id: userId }).first();
      if (existingProfile) {
        const nextMobile =
          data.mobile !== undefined ? (data.mobile as string | null) : existingProfile.mobile;
        const nextCountry =
          data.country_code !== undefined
            ? (data.country_code as string | null)
            : existingProfile.country_code;
        if ("mobile" in data || "country_code" in data) {
          data.phone_key = nextMobile ? phoneUniqueKey(nextMobile, nextCountry) : null;
        }
        if (nextMobile && ("mobile" in data || "country_code" in data)) {
          // Profile edit: never silently clear another account — always conflict if taken.
          const nextKey = phoneUniqueKey(nextMobile, nextCountry);
          const takenQuery = this.db("profiles").whereNot("id", userId);
          const taken = nextKey
            ? await takenQuery.where({ phone_key: nextKey }).select("id")
            : await takenQuery
                .where({ mobile: String(nextMobile) })
                .select("id", "mobile", "country_code");
          const conflict = nextKey
            ? taken[0]
            : taken.find((row) =>
                isSamePhoneIdentity(nextMobile, nextCountry, row.mobile, row.country_code),
              );
          if (conflict) {
            throw errors.conflict("An account with this phone number already exists");
          }
        }
        await this.db("profiles").where({ id: userId }).update(data);
      } else {
        // Seeded HQ (and similar) may lack a profiles row — create one so display name resolves.
        const adminRow = await this.db("admins").where({ user_id: userId }).first();
        if (adminRow) {
          const account = await this.db("users").where({ id: userId }).first();
          const mobile =
            (data.mobile as string | null | undefined) ??
            (adminRow.mobile as string | null | undefined) ??
            null;
          const countryCode =
            (data.country_code as string | null | undefined) ??
            (adminRow.country_code as string | null | undefined) ??
            null;
          await this.db("profiles").insert({
            id: userId,
            email: account?.email ?? null,
            role: "admin",
            account_status: "active",
            first_name: (data.first_name as string) ?? "Admin",
            last_name: (data.last_name as string) ?? null,
            mobile,
            country_code: countryCode,
            phone_key: mobile ? phoneUniqueKey(mobile, countryCode) : null,
            profile_image_url: (data.profile_image_url as string) ?? null,
          });
        }
      }
    }
    // Also mirror onto admins row when present (admin panel avatar). Harmless no-op for customers.
    if (typeof data.profile_image_url === "string") {
      await this.db("admins").where({ user_id: userId }).update({ profile_image_url: data.profile_image_url });
    }
    return this.getProfile(userId);
  }

  async changePassword(userId: string, currentPassword: string | undefined, nextPassword: string) {
    assertPassword(nextPassword);
    const user = await this.db("users").where({ id: userId }).first();
    if (!user) throw errors.notFound("User not found");

    const hasUserPassword = Number(user.password_set_by_user) === 1;

    if (hasUserPassword) {
      if (!currentPassword) throw errors.validation("Current password is required");
      if (!user.password_hash) throw errors.notFound("User not found");
      if (currentPassword === nextPassword) {
        throw errors.validation("New password must be different from current password");
      }
      const ok = await bcrypt.compare(currentPassword, user.password_hash);
      if (!ok) throw errors.unauthorized("Current password is incorrect");
    }

    await this.db("users").where({ id: userId }).update({
      password_hash: await bcrypt.hash(nextPassword, 10),
      password_set_by_user: 1,
    });
    return { changed: true, hasPassword: true };
  }

  private async issueSession(actor: Actor, replaceId?: string) {
    const accessExpiresIn = accessTokenTtlSeconds();
    const refreshExpiresIn = refreshTokenTtlSeconds();
    const accessToken = signAccessToken(actor);
    const refreshToken = signRefreshToken(actor.userId, actor.audience);
    if (replaceId) {
      await this.db("refresh_tokens").where({ id: replaceId }).update({ revoked_at: this.db.fn.now() });
    }
    await this.db("refresh_tokens").insert({
      id: newId(),
      user_id: actor.userId,
      token_hash: sha256(refreshToken),
      audience: actor.audience,
      // Keep DB expiry aligned with JWT_REFRESH_TTL (was hardcoded 30d).
      expires_at: expiresInSecondsSql(this.db, refreshExpiresIn),
    });
    return {
      accessToken,
      refreshToken,
      actor,
      tokenType: "Bearer" as const,
      /** Access token lifetime in seconds (clients may refresh proactively). */
      expiresIn: accessExpiresIn,
      /** Refresh token lifetime in seconds. */
      refreshExpiresIn,
    };
  }

  private async buildActor(userId: string, audience: Audience): Promise<Actor> {
    const user = await this.db("users").where({ id: userId }).first();
    if (!user) throw errors.unauthorized("User not found");
    const admin = await this.db("admins").where({ user_id: userId, is_active: 1 }).first();
    const profile = await this.db("profiles").where({ id: userId }).first();
    const emailVerified = Boolean(user.email_verified_at);
    const hasPassword = Number(user.password_set_by_user) === 1;

    if (admin) {
      const adminType = admin.admin_type as Actor["adminType"];
      const permissions =
        adminType === "moderator"
          ? parseAdminPermissions(admin.permissions)
          : [...ADMIN_PERMISSION_KEYS];
      return {
        userId,
        email: user.email,
        role: "admin",
        adminType,
        salonId: admin.salon_id,
        audience,
        accountStatus: "active",
        permissions,
        emailVerified,
        hasPassword,
      };
    }

    return {
      userId,
      email: user.email,
      role: "customer",
      adminType: null,
      salonId: profile?.preferred_salon_id ?? null,
      audience,
      accountStatus: (profile?.account_status as "active" | "inactive") ?? "active",
      emailVerified,
      hasPassword,
    };
  }
}
