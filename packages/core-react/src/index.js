import {
    createElement,
    createContext,
    useContext,
    useState,
    useEffect,
    useCallback
} from 'react';

const AiBitContext = createContext(null);

function readCookie(name) {

    if (typeof document === 'undefined') {
        return null;
    }

    const encoded = encodeURIComponent(name) + '=';
    const parts = document.cookie.split(';');

    for (const part of parts) {

        const trimmed = part.trim();

        if (trimmed.startsWith(encoded)) {
            return decodeURIComponent(
                trimmed.slice(encoded.length)
            );
        }
    }

    return null;
}

export function AiBitProvider({
    children,
    authBaseUrl = '/auth'
}) {

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [csrfToken, setCsrfToken] = useState(
        () => readCookie('aibit.csrf')
    );

    const refreshUser = useCallback(async () => {

        setLoading(true);
        setError(null);

        try {

            const response = await fetch(
                `${authBaseUrl}/me`,
                { credentials: 'include' }
            );

            if (response.status === 401) {
                setUser(null);
                return null;
            }

            if (!response.ok) {
                throw new Error(
                    'Unable to verify authentication'
                );
            }

            const result = await response.json();

            const currentUser = result.user || null;

            if (result.csrfToken) {
                setCsrfToken(result.csrfToken);
            }

            setUser(currentUser);

            return currentUser;

        } catch (err) {

            setUser(null);
            setError(err.message);
            return null;

        } finally {

            setLoading(false);
        }

    }, [authBaseUrl]);

    useEffect(() => {
        refreshUser();
    }, [refreshUser]);

    const ensureCsrf = useCallback(async () => {

        const existing =
            csrfToken || readCookie('aibit.csrf');

        if (existing) {
            setCsrfToken(existing);
            return existing;
        }

        const response = await fetch(
            `${authBaseUrl}/csrf`,
            { credentials: 'include' }
        );

        if (!response.ok) {
            throw new Error(
                'Unable to obtain CSRF token'
            );
        }

        const result = await response.json();
        const token =
            result.csrfToken ||
            readCookie('aibit.csrf');

        if (!token) {
            throw new Error(
                'Unable to obtain CSRF token'
            );
        }

        setCsrfToken(token);
        return token;
    }, [authBaseUrl, csrfToken]);

    const logout = useCallback(async () => {

        const token = await ensureCsrf();

        const response = await fetch(
            `${authBaseUrl}/logout`,
            {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'X-CSRF-Token': token
                }
            }
        );

        if (!response.ok) {
            throw new Error('Logout failed');
        }

        setUser(null);
        setCsrfToken(null);

    }, [authBaseUrl, ensureCsrf]);

    const hasPermission = permission =>

        Boolean(
            user?.permissions?.includes(permission)
        );

    return createElement(
        AiBitContext.Provider,
        {
            value: {
                user,
                loading,
                error,
                csrfToken,
                isAuthenticated: Boolean(user),
                refreshUser,
                ensureCsrf,
                logout,
                hasPermission
            }
        },
        children
    );
}

export function useAiBit() {

    const context = useContext(AiBitContext);

    if (!context) {
        throw new Error(
            'useAiBit must be used inside AiBitProvider'
        );
    }

    return context;
}

export function useAuth() {
    return useAiBit();
}

export function usePermissions() {

    const { user, hasPermission } = useAiBit();

    return {
        permissions: user?.permissions || [],
        hasPermission
    };
}

export function ProtectedRoute({
    children,
    permission,
    loginPath = '/login',
    fallback = null
}) {

    const {
        loading,
        isAuthenticated,
        hasPermission
    } = useAiBit();

    if (loading) {
        return fallback;
    }

    if (!isAuthenticated) {

        if (typeof window !== 'undefined') {
            window.location.assign(loginPath);
        }

        return fallback;
    }

    if (permission && !hasPermission(permission)) {
        return fallback;
    }

    return children;
}
