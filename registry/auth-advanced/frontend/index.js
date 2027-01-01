// Context & Configuration
export { AuthProvider, useAuthContext } from './context/AuthContext.jsx';
export { ThemeProvider } from './context/ThemeContext.jsx';
export { RouterAdapterProvider, useRouterAdapter } from './context/RouterAdapterContext.jsx';
export { createClientAuthConfig, DEFAULT_ROUTES, DEFAULT_THEME, DEFAULT_LABELS, DEFAULT_NAVIGATION } from './config/authConfig.js';
export {
  createViteNavigationAdapter,
  createNextNavigationAdapter,
  createBrowserNavigationAdapter,
  validateClientRedirect,
} from './utils/adapters.js';
export {
  resolveSafeAuthRedirect,
  resolveAuthenticatedDestination,
  resolveUnauthenticatedDestination,
  applyNavigationSettings,
} from './utils/navigation.js';

// Hooks
export {
  useAuth,
  useLogin,
  useRegister,
  useLogout,
  useCurrentUser,
  usePermissions,
  useRoles,
  useOTP,
  useSession,
  usePasswordReset,
  useVerification,
  useFeature,
  useAuthConfig,
  useAuthTheme,
  useCaptcha,
} from './hooks/index.js';

// UI & Layout Primitives
export { AuthLayout, AuthCard, AuthHeader, AuthFooter } from './components/ui/LayoutPrimitives.jsx';
export { LoadingSpinner, FormError, FormSuccess } from './components/ui/Feedback.jsx';
export { ProtectedRoute, PermissionGuard } from './components/ui/Guards.jsx';

// Field & Dynamic Form Components
export {
  TextInput,
  EmailInput,
  UsernameInput,
  PhoneInput,
  PasswordInput,
  PasswordStrengthIndicator,
  ConfirmPasswordInput,
  CheckboxField,
  SelectField,
  DateField,
  OTPInput,
  RememberMeField,
} from './components/fields/Inputs.jsx';
export { FormField, DynamicForm } from './components/fields/DynamicForm.jsx';
export { CaptchaWidget } from './components/captcha/CaptchaWidget.jsx';

// Auth Forms
export { LoginForm } from './components/forms/LoginForm.jsx';
export { RegisterForm } from './components/forms/RegisterForm.jsx';
export { ForgotPasswordForm, ResetPasswordForm, ChangePasswordForm } from './components/forms/PasswordForms.jsx';
export { EmailVerificationForm, OtpVerificationForm } from './components/forms/VerificationForms.jsx';
export { MFASetupForm, MFAChallengeForm, RecoveryCodeForm } from './components/forms/MfaForms.jsx';

// Social & Passkeys
export { SocialLoginButtons } from './components/social/SocialLoginButtons.jsx';
export { PasskeyManagement, PasskeyLoginButton } from './components/passkeys/PasskeyManagement.jsx';

// Account & Sessions
export { ProfileForm, AvatarUpload } from './components/account/ProfileForm.jsx';
export { ProfileScreen } from './components/account/ProfileScreen.jsx';
export { LogoutButton } from './components/account/LogoutButton.jsx';
export { SessionList, DeviceList } from './components/account/SessionList.jsx';
export { AccountSettings } from './components/account/AccountSettings.jsx';
