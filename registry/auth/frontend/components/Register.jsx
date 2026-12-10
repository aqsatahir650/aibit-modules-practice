import React, { useState } from 'react';

import { useAuth } from '../hooks/useAuth.js';

import {
    resolveAuthConfig,
    authThemeToCssVariables
} from '../config/auth.config.js';

import styles from '../styles/auth.module.css';

export default function Register({
    onSuccess,
    className = '',
    style = {},
    ...overrides
}) {

    const config = resolveAuthConfig(overrides);

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');

    const [confirmPassword, setConfirmPassword] =
        useState('');

    const {
        register,
        loading,
        message,
        status,
        showError
    } = useAuth(config.apiUrl);

    async function handleRegister(event) {

        event.preventDefault();

        if (password.length < 8) {
            showError(
                'Password must be at least 8 characters long'
            );

            return;
        }

        if (new TextEncoder().encode(password).length > 72) {
            showError(
                'Password must not exceed 72 UTF-8 bytes'
            );

            return;
        }

        if (password !== confirmPassword) {
            showError('Passwords do not match');
            return;
        }

        const result = await register({
            username,
            password
        });

        if (result.success) {
            setPassword('');
            setConfirmPassword('');

            onSuccess?.(result.data);
        }
    }

    return (
        <div
            className={`${styles.container} ${className}`}
            style={{
                ...authThemeToCssVariables(config.theme),

                backgroundImage: config.backgroundUrl
                    ? `url("${config.backgroundUrl}")`
                    : undefined,

                ...style
            }}
        >

            {message && (
                <div
                    role={status === 'error' ? 'alert' : 'status'}
                    className={`
                        ${styles.notification}
                        ${status === 'error'
                            ? styles.error
                            : styles.success}
                    `}
                >
                    {message}
                </div>
            )}

            <div className={styles.card}>

                <div className={styles.header}>

                    {config.logoUrl && (
                        <img
                            src={config.logoUrl}
                            alt="Logo"
                            className={styles.logo}
                        />
                    )}

                    <h1 className={styles.title}>
                        {config.labels.registerTitle}
                    </h1>

                    <p className={styles.subtitle}>
                        {config.labels.registerSubtitle}
                    </p>

                </div>

                <form
                    className={styles.form}
                    onSubmit={handleRegister}
                >

                    <input
                        className={styles.input}
                        type="text"
                        name="username"
                        aria-label={config.labels.username}
                        placeholder={config.labels.username}
                        autoComplete="username"
                        value={username}
                        onChange={event =>
                            setUsername(event.target.value)
                        }
                        required
                        maxLength={100}
                    />

                    <input
                        className={styles.input}
                        type="password"
                        name="password"
                        aria-label={config.labels.password}
                        placeholder={config.labels.password}
                        autoComplete="new-password"
                        value={password}
                        onChange={event =>
                            setPassword(event.target.value)
                        }
                        required
                        minLength={8}
                    />

                    <input
                        className={styles.input}
                        type="password"
                        name="confirmPassword"
                        aria-label={config.labels.confirmPassword}
                        placeholder={config.labels.confirmPassword}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={event =>
                            setConfirmPassword(event.target.value)
                        }
                        required
                        minLength={8}
                    />

                    <button
                        type="submit"
                        className={styles.button}
                        disabled={loading}
                    >
                        {loading
                            ? 'Registering...'
                            : config.labels.registerButton}
                    </button>

                </form>

                <p className={styles.footer}>
                    Already have an account?{' '}

                    <a
                        href={config.loginPath}
                        className={styles.link}
                    >
                        Login
                    </a>
                </p>

            </div>
        </div>
    );
}