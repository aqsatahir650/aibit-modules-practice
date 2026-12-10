import axios from 'axios';

export function createAuthApi(apiUrl) {

    if (typeof apiUrl !== 'string' || !apiUrl.trim()) {
        throw new Error('Authentication API URL is required');
    }

    const client = axios.create({
        baseURL: apiUrl.replace(/\/+$/, ''),
        timeout: 15000
    });

    return {
        async login(credentials) {
            const response = await client.post(
                '/login',
                credentials
            );

            return response.data;
        },

        async register(credentials) {
            const response = await client.post(
                '/signup',
                credentials
            );

            return response.data;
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