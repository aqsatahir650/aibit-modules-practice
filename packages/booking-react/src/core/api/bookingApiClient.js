import axios from 'axios';

export function createBookingApiClient({
  baseURL,
  axiosInstance = null,
  headers = {},
  timeout = 15000,
  getAuthHeaders = null,
  withCredentials = false,
} = {}) {
  if (!axiosInstance && !baseURL) {
    throw new Error(
        'Booking API client requires a baseURL or an injected Axios instance.'
    );
}
  const client =
    axiosInstance ||
    axios.create({
      baseURL: baseURL,
      timeout,
      withCredentials,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
    });

  if (!axiosInstance) {
    client.interceptors.request.use(async (cfg) => {
      if (typeof getAuthHeaders === 'function') {
        const extra = await getAuthHeaders();
        cfg.headers = { ...cfg.headers, ...extra };
      }
      return cfg;
    });

    client.interceptors.response.use(
      (response) => response,
      (error) => {
        const message =
          error?.response?.data?.error?.message ||
          error?.response?.data?.message ||
          error?.message ||
          'Request failed';
        const wrapped = new Error(message);
        wrapped.status = error?.response?.status;
        wrapped.code = error?.response?.data?.error?.code;
        wrapped.details = error?.response?.data?.error?.details;
        return Promise.reject(wrapped);
      }
    );
  }

  return client;
}
