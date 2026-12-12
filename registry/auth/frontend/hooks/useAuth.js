import { useMemo, useRef, useState } from 'react';

import {
    createAuthApi,
    getAuthErrorMessage
} from '../services/auth-api.js';

export function useAuth(apiUrl) {

    const api = useMemo(
        () => createAuthApi(apiUrl),
        [apiUrl]
    );

    const requestPending = useRef(false);

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState('idle');

    function clearMessage() {
        setMessage('');
        setStatus('idle');
    }

    function showError(errorMessage) {
        setStatus('error');
        setMessage(errorMessage);
    }

    async function execute(
        request,
        successMessage,
        errorMessage
    ) {

        if (requestPending.current) {
            return { success: false };
        }

        requestPending.current = true;

        setLoading(true);
        clearMessage();

        try {

            const data = await request();

            setStatus('success');

            setMessage(
                typeof data === 'string'
                    ? data
                    : data?.message || successMessage
            );

            return {
                success: true,
                data
            };

        } catch (error) {

            showError(
                getAuthErrorMessage(error, errorMessage)
            );

            return {
                success: false,
                error
            };

        } finally {

            requestPending.current = false;
            setLoading(false);
        }
    }

    function login(credentials) {
        return execute(
            () => api.login(credentials),
            'Login successful',
            'Unable to complete login'
        );
    }

    function register(credentials) {
        return execute(
            () => api.register(credentials),
            'Registration successful',
            'Unable to complete registration'
        );
    }

    function logout() {
        return execute(
            () => api.logout(),
            'Logged out successfully',
            'Unable to complete logout'
        );
    }

    function loadSession() {
        return execute(
            () => api.me(),
            'Session restored',
            'Unable to restore session'
        );
    }

    return {
        loading,
        message,
        status,
        login,
        register,
        logout,
        loadSession,
        clearMessage,
        showError,
        api
    };
}
