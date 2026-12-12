import React, { useState } from 'react';

import { useAuth } from '../hooks/useAuth.js';

import {
    resolveAuthConfig,
    authThemeToCssVariables
} from '../config/auth.config.js';

import styles from '../styles/auth.module.css';

export default function Login({
    onSuccess,
    className = '',
    style = {},
    ...overrides
}) {

    const config = resolveAuthConfig(overrides);

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');

    const {
        login,
        loading,
        message,
        status
    } = useAuth(config.apiUrl);

    async function handleLogin(event) {

        event.preventDefault();

        const result = await login({
            username,
            password
        });

        if (result.success) {

            onSuccess?.(result.data);

            if (
                !onSuccess &&
                config.redirectAfterLogin
            ) {
                window.location.assign(
                    config.redirectAfterLogin
                );
            }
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
                        {config.labels.loginTitle}
                    </h1>

                    <p className={styles.subtitle}>
                        {config.labels.loginSubtitle}
                    </p>

                </div>

                <form
                    className={styles.form}
                    onSubmit={handleLogin}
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
                        autoComplete="current-password"
                        value={password}
                        onChange={event =>
                            setPassword(event.target.value)
                        }
                        required
                    />

                    <button
                        type="submit"
                        className={styles.button}
                        disabled={loading}
                    >
                        {loading
                            ? 'Logging in...'
                            : config.labels.loginButton}
                    </button>

                </form>

                {config.signupEnabled && (
                    <p className={styles.footer}>
                        Don't have an account?{' '}

                        <a
                            href={config.signupPath}
                            className={styles.link}
                        >
                            Sign up
                        </a>
                    </p>
                )}

            </div>
        </div>
    );
}