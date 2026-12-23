import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useRegister } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader, AuthFooter } from '../ui/LayoutPrimitives.jsx';
import { FormError, FormSuccess } from '../ui/Feedback.jsx';
import { DynamicForm } from '../fields/DynamicForm.jsx';
import { SocialLoginButtons } from '../social/SocialLoginButtons.jsx';
import { useCaptcha } from '../../hooks/useCaptcha.js';
import { CaptchaWidget } from '../captcha/CaptchaWidget.jsx';
import { resolveUnauthenticatedDestination } from '../../utils/navigation.js';

export function RegisterForm({ showHeader = true }) {
  const { serverConfig, clientConfig, features, services, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { register: submitRegistration, loading, error, setError } = useRegister();

  const [approvalNotice, setApprovalNotice] = useState(false);
  const [successNotice, setSuccessNotice] = useState(null);
  const [deliveryNotice, setDeliveryNotice] = useState(null);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [inviteToken, setInviteToken] = useState('');
  const captcha = useCaptcha();

  useEffect(() => {
    setInviteToken(nav.getSearchParam('invite') || '');
  }, [nav]);

  useEffect(() => {
    if (inviteToken && features['invitation-registration']) {
      services
        .validateInvitation(inviteToken)
        .then((res) => setInviteInfo(res))
        .catch((err) => setError(err?.message || 'Invitation token is invalid or expired.'));
    }
  }, [inviteToken, features['invitation-registration']]);

  useEffect(() => {
    if (!successNotice && !approvalNotice) return undefined;
    const destination = resolveUnauthenticatedDestination(
      clientConfig.routes.afterRegistration || clientConfig.routes.afterRegister || clientConfig.routes.login,
      clientConfig,
      clientConfig.routes.login,
    );
    const timer = window.setTimeout(() => nav.push(destination), 1600);
    return () => window.clearTimeout(timer);
  }, [successNotice, approvalNotice, clientConfig, nav]);

  if (!features.signup) {
    return (
      <AuthCard>
        <AuthHeader title="Registration unavailable" subtitle="New account registration is disabled." />
      </AuthCard>
    );
  }

  const regMode = serverConfig?.registration?.mode || 'public';
  if (regMode === 'disabled' || regMode === 'admin_only' || (regMode === 'invite_only' && !inviteToken)) {
    return (
      <AuthCard>
        <AuthHeader
          title="Invitation required"
          subtitle={
            regMode === 'invite_only'
              ? 'Public registration is restricted to valid invitations.'
              : 'Account registration is managed by an administrator.'
          }
        />
        <AuthFooter>
          <span>{t('haveAccountPrompt')}</span>
          <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
            {t('signInLink')}
          </button>
        </AuthFooter>
      </AuthCard>
    );
  }

  const fields = serverConfig?.registration?.fields || [];
  const passwordPolicy = serverConfig?.passwordPolicy || {};

  const handleSubmit = async (values) => {
    if (!captcha.ensureReady()) {
      setError(captcha.error || 'Please complete the CAPTCHA.');
      return;
    }
    const payload = {
      ...values,
      ...(inviteToken ? { invitationToken: inviteToken } : {}),
      ...captcha.payload,
    };
    const res = await submitRegistration(payload).catch(() => {
      captcha.reset();
      return null;
    });
    if (!res) return;
    if (res.emailDelivery && res.emailDelivery.status && res.emailDelivery.status !== 'sent' && res.emailDelivery.status !== 'skipped') {
      setDeliveryNotice(res.emailDelivery.message || 'The verification email could not be delivered. You can resend it from the verification screen.');
    }
    if (res.requiresEmailVerification) {
      return;
    }
    if (res.requiresApproval) {
      setApprovalNotice(true);
      return;
    }
    if (res.authenticated) {
      return;
    }
    setSuccessNotice('Your account was created successfully. Please sign in to continue.');
  };

  return (
    <AuthCard>
      {showHeader ? <AuthHeader title={t('registerTitle')} subtitle={t('registerSubtitle')} /> : null}
      {approvalNotice ? (
        <FormSuccess message="Account created and submitted for administrator approval. You will be notified once approved." />
      ) : successNotice ? (
        <>
          <FormSuccess message={successNotice} />
          {deliveryNotice ? <FormError message={deliveryNotice} /> : null}
        </>
      ) : (
        <>
          {inviteInfo?.email ? (
            <FormSuccess message={`Registering via invitation for ${inviteInfo.email}.`} />
          ) : null}
          {deliveryNotice ? <FormError message={deliveryNotice} /> : null}
          <DynamicForm
            fields={fields}
            passwordPolicy={passwordPolicy}
            initialValues={inviteInfo?.email ? { email: inviteInfo.email } : {}}
            submitLabel={t('createAccountBtn')}
            loading={loading}
            serverError={error || captcha.error}
            onSubmit={handleSubmit}
            extraFooter={<CaptchaWidget captcha={captcha} />}
          />
          {(features['google-login'] || features['github-login']) ? (
            <>
              <div className={styles.dividerRow}>or continue with</div>
              <SocialLoginButtons mode="login" onError={(m) => setError(m)} />
            </>
          ) : null}
        </>
      )}

      <AuthFooter>
        <span>{t('haveAccountPrompt')}</span>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
          {t('signInLink')}
        </button>
      </AuthFooter>
    </AuthCard>
  );
}
