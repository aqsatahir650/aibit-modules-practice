
import {
    createElement,
    createContext,
    useContext,
    useState,
    useEffect,
    useCallback
} from 'react';

const AiBitContext = createContext(null);

export function AiBitProvider({
    children,
    authBaseUrl = '/auth'
}) {

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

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

    const logout = useCallback(async () => {

        const response = await fetch(
            `${authBaseUrl}/logout`,
            {
                method: 'POST',
                credentials: 'include'
            }
        );

        if (!response.ok) {
            throw new Error('Logout failed');
        }

        setUser(null);

    }, [authBaseUrl]);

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
                isAuthenticated: Boolean(user),
                refreshUser,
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
