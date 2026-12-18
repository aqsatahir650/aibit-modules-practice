import axios from 'axios';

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

export function createAuthApi(apiUrl) {

    if (typeof apiUrl !== 'string' || !apiUrl.trim()) {
        throw new Error(
            'Authentication API URL is required'
        );
    }

    const client = axios.create({
        baseURL: apiUrl.replace(/\/+$/, ''),
        timeout: 15000,
        withCredentials: true
    });

    let csrfToken = null;

    async function ensureCsrfToken() {

        if (csrfToken) {
            return csrfToken;
        }

        const cookieToken = readCookie('aibit.csrf');

        if (cookieToken) {
            csrfToken = cookieToken;
            return csrfToken;
        }

        const response = await client.get('/csrf');

        csrfToken =
            response.data?.csrfToken ||
            readCookie('aibit.csrf');

        if (!csrfToken) {
            throw new Error(
                'Unable to obtain CSRF token'
            );
        }

        return csrfToken;
    }

    client.interceptors.request.use(async config => {

        const method =
            (config.method || 'get').toLowerCase();

        if (
            ['post', 'put', 'patch', 'delete']
                .includes(method)
        ) {

            const token = await ensureCsrfToken();

            config.headers = config.headers || {};
            config.headers['X-CSRF-Token'] = token;
        }

        return config;
    });

    return {
        async login(credentials) {

            const response = await client.post(
                '/login',
                credentials
            );

            csrfToken =
                response.data?.csrfToken || csrfToken;

            return response.data;
        },

        async register(credentials) {

            const response = await client.post(
                '/signup',
                credentials
            );

            return response.data;
        },

        async me() {

            const response = await client.get('/me');

            csrfToken =
                response.data?.csrfToken || csrfToken;

            return response.data;
        },

        async logout() {

            const response = await client.post(
                '/logout'
            );

            csrfToken = null;

            return response.data;
        },

        async refreshCsrf() {

            csrfToken = null;
            return ensureCsrfToken();
        }
    };
}

export function getAuthErrorMessage(
    error,
    fallback = 'Something went wrong'
) {
    const data = error?.response?.data;

    if (typeof data === 'string') {
        return data;
    }

    if (typeof data?.message === 'string') {
        return data.message;
    }

    if (error?.code === 'ECONNABORTED') {
        return 'Request timed out. Please try again.';
    }

    return fallback;
}
