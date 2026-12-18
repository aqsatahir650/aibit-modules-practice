import React, { useState, useRef } from 'react';
import styles from '../../styles/auth.module.css';
import { useFeature } from '../../hooks/index.js';
import { evaluatePasswordStrength } from '../../validation/dynamicFormSchema.js';

export function TextInput({
  id,
  name,
  label,
  type = 'text',
  placeholder = '',
  required = false,
  readOnly = false,
  autoComplete,
  error,
  registerProps = {},
  value,
  onChange,
}) {
  const inputId = id || `ua-${name}`;
  const errorId = `${inputId}-err`;
  const controlled = value !== undefined && onChange !== undefined ? { value, onChange } : {};

  return (
    <div className={styles.fieldGroup}>
      {label ? (
        <label htmlFor={inputId} className={styles.label}>
          <span>
            {label}
            {required ? <span className={styles.requiredMark} aria-hidden="true">*</span> : null}
          </span>
        </label>
      ) : null}
      <input
        id={inputId}
        name={name}
        type={type}
        placeholder={placeholder}
        readOnly={readOnly}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`${styles.input} ${error ? styles.inputError : ''}`}
        {...registerProps}
        {...controlled}
      />
      {error ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function EmailInput(props) {
  return <TextInput type="email" autoComplete="email" {...props} />;
}

export function UsernameInput(props) {
  return <TextInput type="text" autoComplete="username" {...props} />;
}

export function PhoneInput(props) {
  return <TextInput type="tel" autoComplete="tel" {...props} />;
}

export function DateField(props) {
  return <TextInput type="date" {...props} />;
}

export function PasswordStrengthIndicator({ password = '', policy = {} }) {
  const enabled = useFeature('password-strength');
  if (!enabled) return null;

  const { score, label } = evaluatePasswordStrength(password, policy);
  const colors = ['#dc2626', '#ea580c', '#d97706', '#16a34a', '#15803d'];
  const activeColor = colors[score] || '#e2e8f0';

  return (
    <div>
      <div className={styles.strengthBarTrack} aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={styles.strengthBarSegment}
            style={{ background: score >= step ? activeColor : undefined }}
          />
        ))}
      </div>
      <div className={styles.strengthLabel}>Password strength: {label}</div>
    </div>
  );
}

export function PasswordInput({
  id,
  name,
  label = 'Password',
  placeholder = '',
  required = false,
  autoComplete = 'current-password',
  error,
  registerProps = {},
  showStrength = false,
  passwordValue = '',
  policy = {},
  value,
  onChange,
}) {
  const canToggle = useFeature('password-visibility');
  const [visible, setVisible] = useState(false);
  const inputId = id || `ua-${name}`;
  const errorId = `${inputId}-err`;
  const controlled = value !== undefined && onChange !== undefined ? { value, onChange } : {};

  return (
    <div className={styles.fieldGroup}>
      <label htmlFor={inputId} className={styles.label}>
        <span>
          {label}
          {required ? <span className={styles.requiredMark} aria-hidden="true">*</span> : null}
        </span>
      </label>
      <div className={styles.inputWrap}>
        <input
          id={inputId}
          name={name}
          type={canToggle && visible ? 'text' : 'password'}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`${styles.input} ${canToggle ? styles.inputWithAdornment : ''} ${error ? styles.inputError : ''}`}
          {...registerProps}
          {...controlled}
        />
        {canToggle ? (
          <button
            type="button"
            className={styles.adornmentBtn}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
          >
            {visible ? 'Hide' : 'Show'}
          </button>
        ) : null}
      </div>
      {showStrength ? <PasswordStrengthIndicator password={passwordValue} policy={policy} /> : null}
      {error ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ConfirmPasswordInput(props) {
  return <PasswordInput label="Confirm password" autoComplete="new-password" {...props} />;
}

export function CheckboxField({ id, name, label, required = false, error, registerProps = {}, checked, onChange }) {
  const inputId = id || `ua-${name}`;
  const controlled = checked !== undefined && onChange !== undefined ? { checked, onChange } : {};
  return (
    <div className={styles.fieldGroup}>
      <label htmlFor={inputId} className={styles.checkboxRow}>
        <input
          id={inputId}
          name={name}
          type="checkbox"
          className={styles.checkbox}
          aria-invalid={Boolean(error)}
          {...registerProps}
          {...controlled}
        />
        <span>
          {label}
          {required ? <span className={styles.requiredMark} aria-hidden="true">*</span> : null}
        </span>
      </label>
      {error ? (
        <p className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function RememberMeField({ registerProps = {}, label = 'Keep me signed in', checked, onChange }) {
  const enabled = useFeature('remember-me');
  if (!enabled) return null;
  return <CheckboxField name="rememberMe" label={label} registerProps={registerProps} checked={checked} onChange={onChange} />;
}

export function SelectField({ id, name, label, options = [], placeholder = 'Select...', required = false, error, registerProps = {}, value, onChange }) {
  const inputId = id || `ua-${name}`;
  const controlled = value !== undefined && onChange !== undefined ? { value, onChange } : {};
  return (
    <div className={styles.fieldGroup}>
      {label ? (
        <label htmlFor={inputId} className={styles.label}>
          <span>
            {label}
            {required ? <span className={styles.requiredMark} aria-hidden="true">*</span> : null}
          </span>
        </label>
      ) : null}
      <select
        id={inputId}
        name={name}
        className={`${styles.select} ${error ? styles.inputError : ''}`}
        aria-invalid={Boolean(error)}
        {...registerProps}
        {...controlled}
      >
        <option value="">{placeholder}</option>
        {options.map((opt) => {
          const val = typeof opt === 'string' ? opt : opt.value;
          const lbl = typeof opt === 'string' ? opt : opt.label;
          return (
            <option key={val} value={val}>
              {lbl}
            </option>
          );
        })}
      </select>
      {error ? (
        <p className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function OTPInput({ length = 6, value = '', onChange, mode = 'grouped', disabled = false, label = 'Verification code' }) {
  const refs = useRef([]);

  if (mode === 'single') {
    return (
      <TextInput
        name="otp"
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        placeholder={'0'.repeat(length)}
        autoComplete="one-time-code"
      />
    );
  }

  const digits = Array.from({ length }, (_, idx) => value[idx] || '');

  const handleInput = (idx, raw) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[idx] = '';
      onChange(next.join(''));
      return;
    }
    const chars = clean.split('');
    const next = [...digits];
    for (let i = 0; i < chars.length && idx + i < length; i += 1) {
      next[idx + i] = chars[i];
    }
    onChange(next.join(''));
    const focusIdx = Math.min(idx + chars.length, length - 1);
    refs.current[focusIdx]?.focus();
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < length - 1) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (pasted) {
      onChange(pasted);
      refs.current[Math.min(pasted.length, length - 1)]?.focus();
    }
  };

  return (
    <div className={styles.fieldGroup}>
      <span className={styles.label}>{label}</span>
      <div className={styles.otpRow} role="group" aria-label={label}>
        {digits.map((digit, idx) => (
          <input
            key={idx}
            ref={(el) => { refs.current[idx] = el; }}
            type="text"
            inputMode="numeric"
            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            value={digit}
            disabled={disabled}
            aria-label={`Digit ${idx + 1} of ${length}`}
            className={styles.otpCell}
            onChange={(e) => handleInput(idx, e.target.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onPaste={handlePaste}
          />
        ))}
      </div>
    </div>
  );
}
