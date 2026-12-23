# Universal Auth - Complete Feature Inventory (42)

Generated from `server/modules/auth/config/features.js` for AiBit registry integration.
Frontend paths are relative to `client/src/modules/auth/` unless noted as admin (`client/src/modules/auth-admin/`).
Backend paths are relative to `server/modules/auth/`.

## Legend

- **Required**: must remain enabled; cannot be deselected.
- **External credentials**: needs SMTP/OAuth/CAPTCHA/storage provider credentials beyond core secrets.
- **Independent**: can be conceptually toggled off; file-level selective install may still be blocked by shared modules (see Selective Installation).

---

### 1. `login` - Core Login

| Field | Value |
|---|---|
| Description | Core session authentication, token issuance, refresh rotation, and logout. |
| Required / optional | **Required** |
| Default enabled | true |
| Prerequisites | — |
| Incompatible with | — |
| Frontend files | `forms/LoginForm.jsx`, `hooks/useLogin.js`, `hooks/useLogout.js`, `account/LogoutButton.jsx`, `account/ProfileScreen.jsx` |
| Admin panel files | — |
| Backend files | `controllers/AuthController.js`, `services/AuthService.js`, `services/TokenService.js` |
| Shared files | `config/features.js`, `utils/identifiers.js` |
| npm (server) | jose, argon2, zod |
| npm (client) | react-hook-form, zod |
| Env vars | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `APP_URL` |
| Config keys | `tokens`, `sessions`, `cookies` |
| Migrations | `001_core_auth.sql`, `002_sessions_and_tokens.sql` |
| DB tables | `users`, `user_profiles`, `auth_sessions`, `refresh_tokens`, `login_attempts` |
| API routes | `/login`, `/logout`, `/refresh`, `/me`, `/csrf` |
| UI routes | `/login`, `/profile` |
| Public exports | `LoginForm`, `useLogin`, `useLogout`, `useAuth`, `LogoutButton`, `ProfileScreen` |
| External credentials | No |
| Independent operation | **No** - Required core feature; always installed with login stack. |

---

### 2. `signup` - User Registration

| Field | Value |
|---|---|
| Description | Configuration-driven registration workflow with policy enforcement. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/RegisterForm.jsx`, `hooks/useRegister.js` |
| Admin panel files | — |
| Backend files | `controllers/AuthController.js`, `services/AuthService.js` |
| Shared files | `config/fields.js`, `validation/dynamicFormSchema.js` |
| npm (server) | argon2, zod |
| npm (client) | react-hook-form, zod |
| Env vars | — |
| Config keys | `registration.mode`, `registration.fields` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/register` |
| UI routes | `/register` |
| Public exports | `RegisterForm`, `DynamicForm`, `useRegister` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 3. `email-login` - Email & Password Login

| Field | Value |
|---|---|
| Description | Authenticate users with normalized email address and password. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `fields/EmailInput.jsx` |
| Admin panel files | — |
| Backend files | `utils/identifiers.js` |
| Shared files | `validation/identifiers.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `identifiers.email` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/login` |
| UI routes | `/login` |
| Public exports | `EmailInput` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 4. `username-login` - Username & Password Login

| Field | Value |
|---|---|
| Description | Authenticate users with normalized unique username and password. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `fields/UsernameInput.jsx` |
| Admin panel files | — |
| Backend files | `utils/identifiers.js` |
| Shared files | `validation/identifiers.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `identifiers.username` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/login` |
| UI routes | `/login` |
| Public exports | `UsernameInput` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 5. `phone-login` - Phone & Password Login

| Field | Value |
|---|---|
| Description | Authenticate users with E.164 normalized phone number and password. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `fields/PhoneInput.jsx` |
| Admin panel files | — |
| Backend files | `utils/identifiers.js` |
| Shared files | `validation/identifiers.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `identifiers.phone` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/login` |
| UI routes | `/login` |
| Public exports | `PhoneInput` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 6. `remember-me` - Remember Me Sessions

| Field | Value |
|---|---|
| Description | Configurable extended persistent session duration bounded by absolute policy. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `fields/RememberMeField.jsx` |
| Admin panel files | — |
| Backend files | `services/TokenService.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `sessions.rememberMeTtlMs` |
| Migrations | `002_sessions_and_tokens.sql` |
| DB tables | `auth_sessions`, `refresh_tokens`, `login_attempts` |
| API routes | `/login`, `/refresh` |
| UI routes | `/login` |
| Public exports | `RememberMeField` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 7. `email-verification` - Email Verification

| Field | Value |
|---|---|
| Description | Verify email ownership via secure OTP or tokenized verification link. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/EmailVerificationForm.jsx`, `hooks/useVerification.js` |
| Admin panel files | — |
| Backend files | `controllers/VerificationController.js`, `services/VerificationService.js` |
| Shared files | `services/OtpService.js` |
| npm (server) | nodemailer |
| npm (client) | — |
| Env vars | `SMTP_HOST`, `SMTP_FROM_ADDRESS` |
| Config keys | `verification.requireEmailVerification`, `verification.emailMethod` |
| Migrations | `003_verification_and_resets.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/verify-email`, `/verify-email/resend` |
| UI routes | `/verify-email` |
| Public exports | `EmailVerificationForm`, `useVerification` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login |

---

### 8. `email-otp` - Email OTP Service

| Field | Value |
|---|---|
| Description | Keyed HMAC-protected single-use numeric OTP challenges via email. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `fields/OTPInput.jsx`, `hooks/useOTP.js` |
| Admin panel files | — |
| Backend files | `services/OtpService.js`, `controllers/VerificationController.js` |
| Shared files | — |
| npm (server) | nodemailer |
| npm (client) | — |
| Env vars | `OTP_HMAC_SECRET`, `SMTP_HOST` |
| Config keys | `otp.length`, `otp.ttlSeconds`, `otp.cooldownSeconds`, `otp.maxAttempts` |
| Migrations | `003_verification_and_resets.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/otp/send`, `/otp/verify`, `/otp/resend` |
| UI routes | `/verify-otp` |
| Public exports | `OTPInput`, `useOTP` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login |

---

### 9. `passwordless-login` - Passwordless OTP Login

| Field | Value |
|---|---|
| Description | Sign in without a password using email OTP challenges. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login`, `email-otp` |
| Incompatible with | — |
| Frontend files | `forms/LoginForm.jsx`, `fields/OTPInput.jsx` |
| Admin panel files | — |
| Backend files | `services/AuthService.js`, `services/OtpService.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `otp` |
| Migrations | `003_verification_and_resets.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/login/otp/request`, `/login/otp/verify` |
| UI routes | `/login`, `/verify-otp` |
| Public exports | `OTPInput`, `useOTP` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login, email-otp |

---

### 10. `magic-link-login` - Magic Link Login

| Field | Value |
|---|---|
| Description | Passwordless sign-in via single-use signed email magic links. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/LoginForm.jsx` |
| Admin panel files | — |
| Backend files | `services/AuthService.js`, `services/OtpService.js` |
| Shared files | `templates/emailTemplates.js` |
| npm (server) | nodemailer |
| npm (client) | — |
| Env vars | `APP_URL`, `SMTP_HOST` |
| Config keys | `otp.ttlSeconds` |
| Migrations | `003_verification_and_resets.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/login/magic-link/request`, `/login/magic-link/verify` |
| UI routes | `/login` |
| Public exports | `LoginForm` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login |

---

### 11. `forgot-password` - Forgot Password

| Field | Value |
|---|---|
| Description | Enumeration-safe password recovery request via email OTP. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `reset-password`, `email-otp` |
| Incompatible with | — |
| Frontend files | `forms/ForgotPasswordForm.jsx`, `hooks/usePasswordReset.js` |
| Admin panel files | — |
| Backend files | `controllers/PasswordController.js`, `services/PasswordService.js` |
| Shared files | `templates/emailTemplates.js` |
| npm (server) | nodemailer |
| npm (client) | react-hook-form, zod |
| Env vars | `APP_URL` |
| Config keys | `passwordReset.ttlSeconds`, `passwordReset.authorizationTtlSeconds` |
| Migrations | `003_verification_and_resets.sql`, `010_password_reset_authorization.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/forgot-password`, `/forgot-password/resend`, `/forgot-password/verify` |
| UI routes | `/forgot-password` |
| Public exports | `ForgotPasswordForm`, `usePasswordReset` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login, reset-password, email-otp |

---

### 12. `reset-password` - Reset Password

| Field | Value |
|---|---|
| Description | Single-use credential reset with session revocation and policy checks. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/ResetPasswordForm.jsx`, `hooks/usePasswordReset.js` |
| Admin panel files | — |
| Backend files | `controllers/PasswordController.js`, `services/PasswordService.js` |
| Shared files | `utils/password.js` |
| npm (server) | argon2, zod |
| npm (client) | react-hook-form, zod |
| Env vars | — |
| Config keys | `passwordPolicy` |
| Migrations | `003_verification_and_resets.sql`, `010_password_reset_authorization.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/reset-password`, `/forgot-password/verify` |
| UI routes | `/reset-password` |
| Public exports | `ResetPasswordForm`, `usePasswordReset` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 13. `change-password` - Change Password

| Field | Value |
|---|---|
| Description | Authenticated password change requiring current password verification. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/ChangePasswordForm.jsx` |
| Admin panel files | — |
| Backend files | `controllers/PasswordController.js`, `services/PasswordService.js` |
| Shared files | `utils/password.js` |
| npm (server) | argon2 |
| npm (client) | react-hook-form, zod |
| Env vars | — |
| Config keys | `passwordPolicy` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/change-password` |
| UI routes | `/account/security` |
| Public exports | `ChangePasswordForm` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 14. `change-email` - Change Email Address

| Field | Value |
|---|---|
| Description | Reauthenticated email change requiring verification of the new address. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `email-verification` |
| Incompatible with | — |
| Frontend files | `account/AccountSettings.jsx` |
| Admin panel files | — |
| Backend files | `controllers/AccountController.js`, `services/ProfileService.js` |
| Shared files | `services/VerificationService.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `verification` |
| Migrations | `003_verification_and_resets.sql` |
| DB tables | `verification_challenges`, `password_reset_tokens` |
| API routes | `/account/change-email`, `/account/change-email/confirm` |
| UI routes | `/account/settings` |
| Public exports | `AccountSettings` |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login, email-verification |

---

### 15. `password-strength` - Password Strength Meter

| Field | Value |
|---|---|
| Description | Real-time password entropy and policy compliance indicator. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | — |
| Incompatible with | — |
| Frontend files | `fields/PasswordStrengthIndicator.jsx` |
| Admin panel files | — |
| Backend files | `utils/password.js` |
| Shared files | `validation/passwordPolicy.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `passwordPolicy` |
| Migrations | — |
| DB tables | — |
| API routes | — |
| UI routes | — |
| Public exports | `PasswordStrengthIndicator` |
| External credentials | No |
| Independent operation | Yes |

---

### 16. `password-visibility` - Password Show/Hide Toggle

| Field | Value |
|---|---|
| Description | Accessible visibility toggle button on password inputs. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | — |
| Incompatible with | — |
| Frontend files | `fields/PasswordInput.jsx` |
| Admin panel files | — |
| Backend files | — |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | — |
| DB tables | — |
| API routes | — |
| UI routes | — |
| Public exports | `PasswordInput`, `ConfirmPasswordInput` |
| External credentials | No |
| Independent operation | Yes |

---

### 17. `google-login` - Google OAuth / OIDC

| Field | Value |
|---|---|
| Description | Sign in and account linking with Google Authorization Code + PKCE. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `social/SocialLoginButtons.jsx`, `services/oauthService.js` |
| Admin panel files | — |
| Backend files | `providers/oauth/GoogleOAuthProvider.js`, `services/OAuthService.js`, `controllers/OAuthController.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Config keys | `oauth.google` |
| Migrations | `004_social_oauth.sql` |
| DB tables | `social_accounts` |
| API routes | `/oauth/google/url`, `/oauth/google/callback` |
| UI routes | `/login` |
| Public exports | `SocialLoginButtons` |
| External credentials | **Yes** (oauth:google) |
| Independent operation | **No** - Requires: login |

---

### 18. `github-login` - GitHub OAuth

| Field | Value |
|---|---|
| Description | Sign in and account linking with GitHub Authorization Code + PKCE. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `social/SocialLoginButtons.jsx`, `services/oauthService.js` |
| Admin panel files | — |
| Backend files | `providers/oauth/GitHubOAuthProvider.js`, `services/OAuthService.js`, `controllers/OAuthController.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Config keys | `oauth.github` |
| Migrations | `004_social_oauth.sql` |
| DB tables | `social_accounts` |
| API routes | `/oauth/github/url`, `/oauth/github/callback` |
| UI routes | `/login` |
| Public exports | `SocialLoginButtons` |
| External credentials | **Yes** (oauth:github) |
| Independent operation | **No** - Requires: login |

---

### 19. `two-factor-authentication` - Two-Factor Authentication (TOTP)

| Field | Value |
|---|---|
| Description | TOTP authenticator app enrollment, QR setup, encrypted secret storage, and login challenge. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/MFASetupForm.jsx`, `forms/MFAChallengeForm.jsx` |
| Admin panel files | — |
| Backend files | `controllers/MfaController.js`, `services/MfaService.js`, `repositories/MfaRepository.js` |
| Shared files | — |
| npm (server) | otpauth, qrcode |
| npm (client) | — |
| Env vars | `ENCRYPTION_KEY` |
| Config keys | `mfa` |
| Migrations | `005_mfa_and_passkeys.sql` |
| DB tables | `mfa_methods`, `recovery_codes`, `passkey_credentials` |
| API routes | `/mfa/totp/setup`, `/mfa/totp/verify-setup`, `/mfa/challenge`, `/mfa/disable` |
| UI routes | `/mfa`, `/account/security` |
| Public exports | `MFASetupForm`, `MFAChallengeForm` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 20. `recovery-codes` - MFA Recovery Codes

| Field | Value |
|---|---|
| Description | Single-use hashed backup recovery codes for MFA lockout recovery. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `two-factor-authentication` |
| Incompatible with | — |
| Frontend files | `forms/RecoveryCodeForm.jsx` |
| Admin panel files | — |
| Backend files | `services/MfaService.js`, `repositories/MfaRepository.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `mfa.recoveryCodeCount` |
| Migrations | `005_mfa_and_passkeys.sql` |
| DB tables | `mfa_methods`, `recovery_codes`, `passkey_credentials` |
| API routes | `/mfa/recovery-codes/regenerate`, `/mfa/challenge` (recovery code body field; requires `recovery-codes`) |
| UI routes | `/mfa`, `/account/security` |
| Public exports | `RecoveryCodeForm` |
| External credentials | No |
| Independent operation | **No** - Requires: two-factor-authentication |

---

### 21. `passkeys` - WebAuthn Passkeys

| Field | Value |
|---|---|
| Description | FIDO2/WebAuthn passwordless passkey registration and authentication. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `passkeys/PasskeyManagement.jsx`, `services/passkeyService.js` |
| Admin panel files | — |
| Backend files | `controllers/PasskeyController.js`, `services/PasskeyService.js`, `repositories/PasskeyRepository.js` |
| Shared files | — |
| npm (server) | @simplewebauthn/server |
| npm (client) | @simplewebauthn/browser |
| Env vars | `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` |
| Config keys | `webauthn` |
| Migrations | `005_mfa_and_passkeys.sql` |
| DB tables | `mfa_methods`, `recovery_codes`, `passkey_credentials` |
| API routes | `/passkeys/register/options`, `/passkeys/register/verify`, `/passkeys/login/options`, `/passkeys/login/verify`, `/passkeys` |
| UI routes | `/login`, `/account/security` |
| Public exports | `PasskeyManagement` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 22. `captcha` - CAPTCHA Protection

| Field | Value |
|---|---|
| Description | Pluggable Turnstile, reCAPTCHA, or development-only test verification on high-risk endpoints. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `forms/LoginForm.jsx`, `forms/RegisterForm.jsx` |
| Admin panel files | — |
| Backend files | `providers/captcha/TurnstileCaptchaProvider.js`, `providers/captcha/RecaptchaProvider.js` |
| Shared files | `hooks/useCaptcha.js`, `components/captcha/CaptchaWidget.jsx`, `utils/captcha.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | `CAPTCHA_PROVIDER`, `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET_KEY` |
| Config keys | `captcha` |
| Migrations | — |
| DB tables | — |
| API routes | — |
| UI routes | — |
| Public exports | — |
| External credentials | **Yes** (captcha) |
| Independent operation | **No** - Requires: login |

---

### 23. `profile-management` - Profile Management

| Field | Value |
|---|---|
| Description | View and update user profile attributes using allowlisted fields. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `account/ProfileForm.jsx`, `hooks/useCurrentUser.js` |
| Admin panel files | — |
| Backend files | `controllers/AccountController.js`, `services/ProfileService.js`, `repositories/ProfileRepository.js` |
| Shared files | `config/fields.js` |
| npm (server) | zod |
| npm (client) | react-hook-form, zod |
| Env vars | — |
| Config keys | `registration.fields` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/profile` |
| UI routes | `/profile` |
| Public exports | `ProfileForm`, `useCurrentUser` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 24. `profile-avatar` - Profile Avatar Upload

| Field | Value |
|---|---|
| Description | Safe avatar upload with MIME/magic-byte validation and local or S3 storage. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `profile-management` |
| Incompatible with | — |
| Frontend files | `account/AvatarUpload.jsx` |
| Admin panel files | — |
| Backend files | `providers/storage/LocalStorageProvider.js`, `providers/storage/S3CompatibleStorageProvider.js` |
| Shared files | — |
| npm (server) | multer |
| npm (client) | — |
| Env vars | `STORAGE_PROVIDER` |
| Config keys | `storage` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/profile/avatar` |
| UI routes | `/profile` |
| Public exports | `AvatarUpload` |
| External credentials | **Yes** (storage) |
| Independent operation | **No** - Requires: profile-management |

---

### 25. `session-management` - Session Management

| Field | Value |
|---|---|
| Description | List active sessions and revoke individual sessions. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `account/SessionList.jsx`, `hooks/useSession.js` |
| Admin panel files | — |
| Backend files | `controllers/SessionController.js`, `services/SessionService.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `sessions` |
| Migrations | `002_sessions_and_tokens.sql` |
| DB tables | `auth_sessions`, `refresh_tokens`, `login_attempts` |
| API routes | `/sessions`, `/sessions/:sessionId` |
| UI routes | `/account/sessions` |
| Public exports | `SessionList`, `useSession` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 26. `device-management` - Device Metadata & Listing

| Field | Value |
|---|---|
| Description | Display approximate device labels, browser hints, and IP prefixes for active sessions. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `session-management` |
| Incompatible with | — |
| Frontend files | `account/DeviceList.jsx` |
| Admin panel files | — |
| Backend files | `services/SessionService.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `sessions` |
| Migrations | `002_sessions_and_tokens.sql` |
| DB tables | `auth_sessions`, `refresh_tokens`, `login_attempts` |
| API routes | `/sessions` |
| UI routes | `/account/sessions` |
| Public exports | `DeviceList` |
| External credentials | No |
| Independent operation | **No** - Requires: session-management |

---

### 27. `logout-all-devices` - Logout All Devices

| Field | Value |
|---|---|
| Description | Revoke all active refresh families and sessions for the user. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `session-management` |
| Incompatible with | — |
| Frontend files | `account/SessionList.jsx`, `account/AccountSettings.jsx` |
| Admin panel files | — |
| Backend files | `controllers/SessionController.js`, `services/SessionService.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | `002_sessions_and_tokens.sql` |
| DB tables | `auth_sessions`, `refresh_tokens`, `login_attempts` |
| API routes | `/sessions/revoke-all` |
| UI routes | `/account/sessions` |
| Public exports | `SessionList` |
| External credentials | No |
| Independent operation | **No** - Requires: login, session-management |

---

### 28. `role-management` - Role Management (RBAC)

| Field | Value |
|---|---|
| Description | Dynamic role creation, updates, and user role assignments. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | `hooks/useRoles.js` |
| Admin panel files | `auth-admin/components/roles/AdminRoleManagement.jsx`, `auth-admin/hooks/index.js` |
| Backend files | `controllers/AdminController.js`, `repositories/RbacRepository.js`, `routes/adminRoutes.js` |
| Shared files | `middleware/rbacMiddleware.js`, `middleware/adminMiddleware.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `rbac` |
| Migrations | `006_rbac_and_permissions.sql` |
| DB tables | `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions` |
| API routes | `/admin/roles`, `/admin/roles/:roleId` |
| UI routes | `/admin/roles` |
| Public exports | `AdminRoleManagement`, `useRoles` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 29. `permission-management` - Permission Management (RBAC)

| Field | Value |
|---|---|
| Description | Fine-grained permissions assigned to roles or directly to users. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `role-management` |
| Incompatible with | — |
| Frontend files | `hooks/usePermissions.js`, `ui/PermissionGuard.jsx` |
| Admin panel files | `auth-admin/components/permissions/AdminPermissionManagement.jsx`, `auth-admin/hooks/index.js` |
| Backend files | `controllers/AdminController.js`, `repositories/RbacRepository.js`, `routes/adminRoutes.js` |
| Shared files | `middleware/rbacMiddleware.js`, `middleware/adminMiddleware.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `rbac` |
| Migrations | `006_rbac_and_permissions.sql` |
| DB tables | `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions` |
| API routes | `/admin/permissions`, `/admin/roles/:roleId/permissions` |
| UI routes | `/admin/permissions` |
| Public exports | `AdminPermissionManagement`, `PermissionGuard`, `usePermissions` |
| External credentials | No |
| Independent operation | **No** - Requires: role-management |

---

### 30. `admin-user-management` - Admin User Management

| Field | Value |
|---|---|
| Description | Search, filter, inspect, verify, and manage user lifecycle states. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `role-management` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | `auth-admin/components/users/AdminUserManagement.jsx`, `auth-admin/hooks/index.js` |
| Backend files | `controllers/AdminController.js`, `services/AdminService.js`, `routes/adminRoutes.js` |
| Shared files | `middleware/adminMiddleware.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `rbac`, `admin` |
| Migrations | `001_core_auth.sql`, `006_rbac_and_permissions.sql` |
| DB tables | `users`, `user_profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions` |
| API routes | `/admin/users`, `/admin/users/:userId`, `/admin/users/:userId/verification`, `/admin/users/:userId/revoke-sessions` |
| UI routes | `/admin/users` |
| Public exports | `AdminUserManagement` |
| External credentials | No |
| Independent operation | **No** - Requires: login, role-management |

---

### 31. `account-approval` - Administrative Account Approval

| Field | Value |
|---|---|
| Description | Require admin approval before newly registered users become active. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `signup`, `admin-user-management` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | `auth-admin/components/users/AdminUserManagement.jsx` |
| Backend files | `services/AdminService.js`, `services/AuthService.js`, `routes/adminRoutes.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `registration.mode` |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/admin/users/:userId/approve` |
| UI routes | `/admin/users` |
| Public exports | `AdminUserManagement` |
| External credentials | No |
| Independent operation | **No** - Requires: signup, admin-user-management |

---

### 32. `account-suspension` - Account Suspension & Unlocking

| Field | Value |
|---|---|
| Description | Suspend or reactivate user accounts with immediate session revocation. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `admin-user-management` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | `auth-admin/components/users/AdminUserManagement.jsx` |
| Backend files | `services/AdminService.js`, `routes/adminRoutes.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/admin/users/:userId/suspend`, `/admin/users/:userId/activate` |
| UI routes | `/admin/users` |
| Public exports | `AdminUserManagement` |
| External credentials | No |
| Independent operation | **No** - Requires: admin-user-management |

---

### 33. `invitation-registration` - Invitation-Based Registration

| Field | Value |
|---|---|
| Description | Single-use signed invitations with optional email lock and pre-assigned roles. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `signup`, `admin-user-management` |
| Incompatible with | — |
| Frontend files | `forms/RegisterForm.jsx` |
| Admin panel files | `auth-admin/components/invitations/AdminInvitationManagement.jsx` |
| Backend files | `controllers/AdminController.js`, `services/AdminService.js`, `repositories/AuditRepository.js`, `routes/adminRoutes.js` |
| Shared files | `routes/customerRoutes.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `registration.mode` |
| Migrations | `007_invitations_consents_audit.sql` |
| DB tables | `invitations`, `user_consents`, `security_audit_logs` |
| API routes | `/invitations/validate`, `/admin/invitations`, `/invitations` |
| UI routes | `/register`, `/admin/invitations` |
| Public exports | `RegisterForm`, `AdminInvitationManagement` |
| External credentials | No |
| Independent operation | **No** - Requires: signup, admin-user-management |

---

### 34. `account-deactivation` - Self-Service Account Deactivation

| Field | Value |
|---|---|
| Description | Allow authenticated users to deactivate their own account after reauthentication. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `profile-management` |
| Incompatible with | — |
| Frontend files | `account/AccountSettings.jsx` |
| Admin panel files | — |
| Backend files | `controllers/AccountController.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/account/deactivate` |
| UI routes | `/account/settings` |
| Public exports | `AccountSettings` |
| External credentials | No |
| Independent operation | **No** - Requires: login, profile-management |

---

### 35. `account-deletion` - Account Deletion & Data Export

| Field | Value |
|---|---|
| Description | Soft-delete account and export personal user data after verification. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `profile-management` |
| Incompatible with | — |
| Frontend files | `account/AccountSettings.jsx` |
| Admin panel files | — |
| Backend files | `controllers/AccountController.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | `001_core_auth.sql` |
| DB tables | `users`, `user_profiles` |
| API routes | `/account/delete`, `/account/export` |
| UI routes | `/account/settings` |
| Public exports | `AccountSettings` |
| External credentials | No |
| Independent operation | **No** - Requires: login, profile-management |

---

### 36. `security-audit-logs` - Security Audit Logs

| Field | Value |
|---|---|
| Description | Structured immutable audit trail for authentication and admin actions. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | `auth-admin/components/audit/AdminAuditLogViewer.jsx`, `auth-admin/hooks/index.js` |
| Backend files | `repositories/AuditRepository.js`, `utils/audit.js`, `routes/adminRoutes.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | — |
| Migrations | `007_invitations_consents_audit.sql` |
| DB tables | `invitations`, `user_consents`, `security_audit_logs` |
| API routes | `/admin/audit-logs` |
| UI routes | `/admin/audit-logs` |
| Public exports | `AdminAuditLogViewer` |
| External credentials | No |
| Independent operation | **No** - Requires: login |

---

### 37. `login-notifications` - Login Security Notifications

| Field | Value |
|---|---|
| Description | Notify users on new device logins or suspicious token reuse. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | — |
| Backend files | `templates/emailTemplates.js`, `services/AuthService.js` |
| Shared files | — |
| npm (server) | nodemailer |
| npm (client) | — |
| Env vars | `SMTP_HOST` |
| Config keys | — |
| Migrations | — |
| DB tables | — |
| API routes | — |
| UI routes | — |
| Public exports | — |
| External credentials | **Yes** (email) |
| Independent operation | **No** - Requires: login |

---

### 38. `terms-consent` - Terms of Service Consent

| Field | Value |
|---|---|
| Description | Require and record versioned Terms acceptance during registration. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `signup` |
| Incompatible with | — |
| Frontend files | `fields/CheckboxField.jsx` |
| Admin panel files | — |
| Backend files | `repositories/ConsentRepository.js` |
| Shared files | `config/fields.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `legal.termsVersion` |
| Migrations | `007_invitations_consents_audit.sql` |
| DB tables | `invitations`, `user_consents`, `security_audit_logs` |
| API routes | `/register` |
| UI routes | `/register` |
| Public exports | `CheckboxField` |
| External credentials | No |
| Independent operation | **No** - Requires: signup |

---

### 39. `privacy-consent` - Privacy Policy Consent

| Field | Value |
|---|---|
| Description | Require and record versioned Privacy Policy acknowledgment during registration. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `signup` |
| Incompatible with | — |
| Frontend files | `fields/CheckboxField.jsx` |
| Admin panel files | — |
| Backend files | `repositories/ConsentRepository.js` |
| Shared files | `config/fields.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `legal.privacyVersion` |
| Migrations | `007_invitations_consents_audit.sql` |
| DB tables | `invitations`, `user_consents`, `security_audit_logs` |
| API routes | `/register` |
| UI routes | `/register` |
| Public exports | `CheckboxField` |
| External credentials | No |
| Independent operation | **No** - Requires: signup |

---

### 40. `marketing-consent` - Marketing Consent

| Field | Value |
|---|---|
| Description | Optional opt-in marketing consent tracking. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `signup` |
| Incompatible with | — |
| Frontend files | `fields/CheckboxField.jsx` |
| Admin panel files | — |
| Backend files | `repositories/ConsentRepository.js` |
| Shared files | `config/fields.js` |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `legal.marketingVersion` |
| Migrations | `007_invitations_consents_audit.sql` |
| DB tables | `invitations`, `user_consents`, `security_audit_logs` |
| API routes | `/register` |
| UI routes | `/register` |
| Public exports | `CheckboxField` |
| External credentials | No |
| Independent operation | **No** - Requires: signup |

---

### 41. `multi-tenancy` - Multi-Tenancy & Organizations

| Field | Value |
|---|---|
| Description | Optional organization isolation, tenant membership, and tenant-scoped roles. |
| Required / optional | Optional |
| Default enabled | false |
| Prerequisites | `login`, `role-management` |
| Incompatible with | — |
| Frontend files | `hooks/useAuth.js` |
| Admin panel files | — |
| Backend files | `controllers/TenantController.js`, `services/TenantService.js`, `repositories/TenantRepository.js`, `middleware/tenantMiddleware.js` |
| Shared files | — |
| npm (server) | — |
| npm (client) | — |
| Env vars | — |
| Config keys | `multiTenancy` |
| Migrations | `008_multi_tenancy.sql` |
| DB tables | `organizations`, `organization_memberships`, `tenant_roles`, `tenant_role_assignments` |
| API routes | `/tenants`, `/tenants/:tenantId/switch`, `/tenants/:tenantId/members` |
| UI routes | `/account/settings` |
| Public exports | — |
| External credentials | No |
| Independent operation | **No** - Requires: login, role-management |

---

### 42. `admin-auth-settings` - Administrative Auth Settings

| Field | Value |
|---|---|
| Description | Authorized management of non-secret password policies, lockout thresholds, verification policy, and branding. |
| Required / optional | Optional |
| Default enabled | true |
| Prerequisites | `login`, `admin-user-management` |
| Incompatible with | — |
| Frontend files | — |
| Admin panel files | `auth-admin/components/settings/AdminAuthSettingsPanel.jsx`, `auth-admin/hooks/index.js` |
| Backend files | `controllers/AdminController.js`, `services/AdminService.js`, `repositories/SettingsRepository.js` |
| Shared files | `config/defaults.js` |
| npm (server) | zod |
| npm (client) | zod |
| Env vars | — |
| Config keys | `admin` |
| Migrations | `009_admin_settings.sql` |
| DB tables | `auth_settings` |
| API routes | `/admin/settings` |
| UI routes | `/admin/settings` |
| Public exports | `AdminAuthSettingsPanel`, `useAdminAuthSettings` |
| External credentials | No |
| Independent operation | **No** - Requires: login, admin-user-management |

---

## Shared files used by multiple features

| Shared file | Consuming features |
|---|---|
| `config/defaults.js` | `admin-auth-settings` |
| `config/features.js` | `login` |
| `config/fields.js` | `signup`, `profile-management`, `terms-consent`, `privacy-consent`, `marketing-consent` |
| `middleware/adminMiddleware.js` | `role-management`, `permission-management`, `admin-user-management` |
| `middleware/rbacMiddleware.js` | `role-management`, `permission-management` |
| `routes/customerRoutes.js` | `invitation-registration` |
| `services/OtpService.js` | `email-verification` |
| `services/VerificationService.js` | `change-email` |
| `templates/emailTemplates.js` | `magic-link-login`, `forgot-password` |
| `utils/identifiers.js` | `login` |
| `utils/password.js` | `reset-password`, `change-password` |
| `validation/dynamicFormSchema.js` | `signup` |
| `validation/identifiers.js` | `email-login`, `username-login`, `phone-login` |
| `validation/passwordPolicy.js` | `password-strength` |

## Migration ownership (do not rewrite applied SQL)

| Migration | Tables |
|---|---|
| `001_core_auth.sql` | `users`, `user_profiles` |
| `002_sessions_and_tokens.sql` | `auth_sessions`, `refresh_tokens`, `login_attempts` |
| `003_verification_and_resets.sql` | `verification_challenges`, `password_reset_tokens` |
| `004_social_oauth.sql` | `social_accounts` |
| `005_mfa_and_passkeys.sql` | `mfa_methods`, `recovery_codes`, `passkey_credentials` |
| `006_rbac_and_permissions.sql` | `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions` |
| `007_invitations_consents_audit.sql` | `invitations`, `user_consents`, `security_audit_logs` |
| `008_multi_tenancy.sql` | `organizations`, `organization_memberships`, `tenant_roles`, `tenant_role_assignments` |
| `009_admin_settings.sql` | `auth_settings` |

## Selective installation blockers

1. **Monolithic services**: `AuthService.js`, `VerificationService.js`, `AdminService.js`, and route files gate features at runtime but are shared source units — AiBit cannot delete half a file without a splitter/codegen step.
2. **Coupled migrations**: `001`+`002` are baseline for any install. Feature migrations (`003`–`009`) are skippable only if no enabled feature lists them; existing DBs must use forward migrations, never edit applied files.
3. **Shared UI shells**: `AuthProvider`, `auth.module.css`, `ConfigController` public config, and `fields.js` registration schema remain for nearly all customer installs.
4. **OAuth/email/captcha providers**: optional at runtime (feature flag + credentials), but provider modules ship with the backend package unless the CLI strips `providers/oauth`, `providers/email`, etc.
5. **Admin vs customer**: `auth-admin` is a separate target and can be omitted entirely.

## Dynamic configuration surfaces

| Concern | Backend source of truth | Frontend consumption |
|---|---|---|
| Feature flags | `features` in module config / env `FEATURE_*` | `GET /config` → `AuthContext` |
| Registration fields | `config/fields.js` + runtime settings | `DynamicForm` / `RegisterForm` via public config |
| Login identifiers | `identifiers.*` + feature flags | Login form field selection from features |
| Validation | Zod schemas + `passwordPolicy` | Client zod mirrors + server enforcement |
| Theme / labels | Client `createClientAuthConfig` + admin branding settings | `ThemeProvider`, CSS variables, `t()` labels |
| Provider status | `OAuthService.getProviderStatus`, email/captcha configured flags | Social buttons disabled when `available=false` |
| Routes | `API_PREFIX`, feature-gated routers | `DEFAULT_ROUTES` + Next.js `app/` pages |
