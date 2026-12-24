import axios from 'axios';

const TOKEN_KEY = 'krikbuzz.token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export const api = axios.create({ baseURL: '/api', timeout: 12_000 });

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Normalise any request failure into { status, code, message, details }. */
export function toApiError(error) {
  if (error?.response) {
    const { status, data } = error.response;
    return {
      status,
      code: data?.error?.code ?? 'HTTP_ERROR',
      message: data?.error?.message ?? 'Something went wrong.',
      details: data?.error?.details,
    };
  }
  if (error?.code === 'ECONNABORTED') return { status: 0, code: 'TIMEOUT', message: 'The server took too long to respond.' };
  return { status: 0, code: 'NETWORK', message: 'You appear to be offline. Check your connection.' };
}

export async function request(promise) {
  try {
    const { data } = await promise;
    return data;
  } catch (error) {
    throw toApiError(error);
  }
}
