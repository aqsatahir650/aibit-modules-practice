import React, { useEffect, useId, useRef, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { FormError, LoadingSpinner } from '../ui/Feedback.jsx';
import { TEST_CAPTCHA_TOKEN } from '../../hooks/useCaptcha.js';

const SCRIPT_ATTR = 'data-aibit-captcha-script';

function loadScript(src) {
  const existing = document.querySelector(`script[${SCRIPT_ATTR}="${src}"]`);
  if (existing) {
    if (existing.getAttribute('data-loaded') === 'true') {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('CAPTCHA script failed to load.')), { once: true });
    });
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.setAttribute(SCRIPT_ATTR, src);
    script.onload = () => {
      script.setAttribute('data-loaded', 'true');
      resolve();
    };
    script.onerror = () => reject(new Error('CAPTCHA script failed to load.'));
    document.head.appendChild(script);
  });
}

export function CaptchaWidget({ captcha }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const reactId = useId();
  const [loading, setLoading] = useState(Boolean(captcha?.required));
  const [widgetError, setWidgetError] = useState(null);

  useEffect(() => {
    if (!captcha?.required) {
      setLoading(false);
      return undefined;
    }

    if (!captcha.ready) {
      setLoading(true);
      return undefined;
    }

    if (!captcha.configured || captcha.provider === 'none') {
      setLoading(false);
      setWidgetError('CAPTCHA is enabled but credentials are missing.');
      captcha.setError?.('CAPTCHA is enabled but credentials are missing.');
      return undefined;
    }

    if (captcha.provider === 'test') {
      setLoading(false);
      setWidgetError(null);
      return undefined;
    }

    if (!captcha.siteKey) {
      setLoading(false);
      setWidgetError('CAPTCHA site key is not configured.');
      captcha.setError?.('CAPTCHA site key is not configured.');
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setWidgetError(null);

    const renderWidget = async () => {
      try {
        if (captcha.provider === 'turnstile') {
          await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
          if (cancelled || !containerRef.current || !window.turnstile) {
            return;
          }
          if (widgetIdRef.current != null) {
            window.turnstile.remove(widgetIdRef.current);
            widgetIdRef.current = null;
          }
          widgetIdRef.current = window.turnstile.render(containerRef.current, {
            sitekey: captcha.siteKey,
            callback: (token) => captcha.acceptToken(token),
            'expired-callback': () => captcha.markExpired(),
            'error-callback': () => captcha.markFailed('CAPTCHA failed to load. Please refresh and try again.'),
          });
        } else if (captcha.provider === 'recaptcha') {
          await loadScript('https://www.google.com/recaptcha/api.js?render=explicit');
          if (cancelled || !containerRef.current) {
            return;
          }
          await new Promise((resolve) => {
            if (window.grecaptcha?.render) {
              resolve();
              return;
            }
            const started = Date.now();
            const timer = window.setInterval(() => {
              if (window.grecaptcha?.render || Date.now() - started > 8000) {
                window.clearInterval(timer);
                resolve();
              }
            }, 50);
          });
          if (!window.grecaptcha?.render) {
            throw new Error('reCAPTCHA failed to load.');
          }
          containerRef.current.innerHTML = '';
          widgetIdRef.current = window.grecaptcha.render(containerRef.current, {
            sitekey: captcha.siteKey,
            callback: (token) => captcha.acceptToken(token),
            'expired-callback': () => captcha.markExpired(),
            'error-callback': () => captcha.markFailed('CAPTCHA failed to load. Please refresh and try again.'),
          });
        } else {
          throw new Error('Unsupported CAPTCHA provider.');
        }
        if (!cancelled) {
          setLoading(false);
        }
      } catch (error) {
        if (!cancelled) {
          setLoading(false);
          const message = error?.message || 'CAPTCHA failed to load.';
          setWidgetError(message);
          captcha.markFailed(message);
        }
      }
    };

    renderWidget();

    return () => {
      cancelled = true;
      try {
        if (captcha.provider === 'turnstile' && widgetIdRef.current != null && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current);
        }
        if (captcha.provider === 'recaptcha' && widgetIdRef.current != null && window.grecaptcha?.reset) {
          window.grecaptcha.reset(widgetIdRef.current);
        }
      } catch {
        // Widget cleanup is best-effort during unmount.
      }
      widgetIdRef.current = null;
    };
  }, [
    captcha?.required,
    captcha?.ready,
    captcha?.configured,
    captcha?.provider,
    captcha?.siteKey,
    captcha?.resetKey,
  ]);

  if (!captcha?.required) {
    return null;
  }

  return (
    <div className={styles.captchaBox} data-captcha-provider={captcha.provider}>
      {loading ? <LoadingSpinner label="Loading CAPTCHA..." /> : null}
      <FormError message={widgetError || captcha.error} />
      {captcha.provider === 'test' ? (
        <label className={styles.captchaTest} htmlFor={`captcha-test-${reactId}`}>
          <input
            id={`captcha-test-${reactId}`}
            type="checkbox"
            checked={captcha.token === TEST_CAPTCHA_TOKEN}
            onChange={(event) => {
              if (event.target.checked) {
                captcha.acceptToken(TEST_CAPTCHA_TOKEN);
              } else {
                captcha.reset();
              }
            }}
          />
          <span>Complete development CAPTCHA</span>
        </label>
      ) : (
        <div ref={containerRef} className={styles.captchaFrame} />
      )}
      {captcha.token || captcha.expired ? (
        <button type="button" className={styles.linkBtn} onClick={() => captcha.reset()}>
          Refresh CAPTCHA
        </button>
      ) : null}
    </div>
  );
}
