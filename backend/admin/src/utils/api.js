import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';
const ADMIN_STORAGE_KEY = 'adminInfo';
const PUBLIC_AUTH_PATHS = ['/api/auth/login', '/api/auth/refresh', '/api/auth/forgot-password', '/api/auth/reset-password'];

let unauthorizedHandler = null;
let sessionRefreshedHandler = null;
let refreshPromise = null;

export const setAdminUnauthorizedHandler = (handler) => {
  unauthorizedHandler = handler;
};

export const setAdminSessionRefreshedHandler = (handler) => {
  sessionRefreshedHandler = handler;
};

const isPublicAuthRequest = (url = '') =>
  PUBLIC_AUTH_PATHS.some((path) => String(url).includes(path));

const readStoredAdmin = () => {
  try {
    const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    localStorage.removeItem(ADMIN_STORAGE_KEY);
    return null;
  }
};

const persistRefreshedAdmin = (payload) => {
  const current = readStoredAdmin();
  if (current) {
    const next = {
      ...current,
      ...(payload.user || {}),
      token: payload.token,
      refreshToken: payload.refreshToken || current.refreshToken,
      sessionId: payload.sessionId || current.sessionId,
    };
    localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(next));
    if (sessionRefreshedHandler) sessionRefreshedHandler(next);
  }
};

const runAdminRefresh = () => {
  if (refreshPromise) return refreshPromise;
  const refreshToken = readStoredAdmin()?.refreshToken || null;
  refreshPromise = axios
    .post(
      `${API_BASE_URL}/api/auth/refresh`,
      refreshToken ? { refreshToken } : {},
      { withCredentials: true, timeout: 15000, headers: { 'Content-Type': 'application/json' } }
    )
    .then(({ data }) => {
      if (!data?.token) throw new Error('Refresh did not return a valid token.');
      persistRefreshedAdmin(data);
      return data.token;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
};

const clearAdminSession = () => {
  if (unauthorizedHandler) {
    unauthorizedHandler();
  } else {
    localStorage.removeItem(ADMIN_STORAGE_KEY);
  }
};

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const parsed = readStoredAdmin();
    if (parsed?.token && !config.headers?.Authorization) {
      config.headers.Authorization = `Bearer ${parsed.token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const originalConfig = error.config || {};
    const url = originalConfig.url || '';
    const code = String(error.response?.data?.code || '').trim().toUpperCase();

    if (status === 401 && !isPublicAuthRequest(url) && readStoredAdmin()?.token) {
      if (code === 'AUTH_TOKEN_EXPIRED' && !originalConfig._retry) {
        originalConfig._retry = true;
        try {
          const newToken = await runAdminRefresh();
          originalConfig.headers = {
            ...(originalConfig.headers || {}),
            Authorization: `Bearer ${newToken}`,
          };
          return api(originalConfig);
        } catch {
          clearAdminSession();
          return Promise.reject(error);
        }
      }
      if (
        code === 'AUTH_SESSION_REVOKED' ||
        code === 'AUTH_SESSION_REQUIRED' ||
        code === 'AUTH_SESSION_EXPIRED' ||
        code === 'AUTH_TOKEN_INVALID' ||
        code === 'AUTH_TOKEN_MISSING'
      ) {
        clearAdminSession();
        if (typeof window !== 'undefined' && window.dispatchEvent) {
          window.dispatchEvent(
            new CustomEvent('sn-admin-session-expired', {
              detail: {
                code,
                message:
                  error.response?.data?.message ||
                  'Your session expired. Please sign in again.',
              },
            })
          );
        }
      }
    }
    return Promise.reject(error);
  }
);

export const API_URL = API_BASE_URL;
export default api;
