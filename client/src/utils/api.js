import axios from 'axios';

const AUTH_STORAGE_KEY = 'skillnear-auth-storage';
const PUBLIC_AUTH_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/refresh',
];

const isNgrokHost =
  typeof window !== 'undefined' &&
  /\.ngrok(-free)?\.(dev|app|io)$/i.test(window.location.hostname || '');

const RAW_API_BASE_URL = isNgrokHost
  ? window.location.origin
  : (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || 'http://localhost:5000';
const API_BASE_URL = String(RAW_API_BASE_URL).trim().replace(/\/+$/, '');

let unauthorizedHandler = null;
let sessionRefreshedHandler = null;
let refreshPromise = null;

export const setUnauthorizedHandler = (handler) => {
  unauthorizedHandler = handler;
};

export const setSessionRefreshedHandler = (handler) => {
  sessionRefreshedHandler = handler;
};

export const isPublicAuthRequest = (url = '') =>
  PUBLIC_AUTH_PATHS.some((path) => String(url).includes(path));

export const shouldAttemptTokenRefresh = (status, requestUrl = '', responseData = null) => {
  if (status !== 401 || isPublicAuthRequest(requestUrl)) return false;
  const code = String(responseData?.code || '').trim().toUpperCase();
  if (code === 'AUTH_TOKEN_EXPIRED') return true;
  if (
    code === 'AUTH_SESSION_REVOKED' ||
    code === 'AUTH_SESSION_REQUIRED' ||
    code === 'AUTH_SESSION_EXPIRED' ||
    code === 'AUTH_TOKEN_INVALID' ||
    code === 'AUTH_TOKEN_MISSING' ||
    code === 'FORBIDDEN_ROLE' ||
    code === 'FORBIDDEN_ACTION' ||
    code === 'FORBIDDEN_DECLINE'
  ) {
    return false;
  }
  const msg = String(responseData?.message || '');
  return /jwt expired|token expired/i.test(msg);
};

export const shouldClearSessionOn401 = (status, requestUrl = '', responseData = null) => {
  if (status !== 401 || isPublicAuthRequest(requestUrl)) return false;
  const code = String(responseData?.code || '').trim().toUpperCase();
  if (
    code === 'AUTH_TOKEN_INVALID' ||
    code === 'AUTH_TOKEN_MISSING' ||
    code === 'AUTH_SESSION_REVOKED' ||
    code === 'AUTH_SESSION_REQUIRED' ||
    code === 'AUTH_SESSION_EXPIRED' ||
    code === 'AUTH_TOKEN_EXPIRED'
  ) {
    return true;
  }
  if (code === 'FORBIDDEN_ROLE' || code === 'FORBIDDEN_ACTION' || code === 'FORBIDDEN_DECLINE') {
    return false;
  }
  const msg = String(responseData?.message || '');
  if (!msg) return true;
  // Never clear session for role/permission 401 responses; only genuine auth/token failure
  return /token failed|no token|jwt expired|invalid token|session has been revoked|session expired|account not found/i.test(
    msg
  );
};

const readStoredUser = () => {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.state?.user || null;
  } catch {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    return null;
  }
};

export const getStoredToken = () => readStoredUser()?.token || null;

export const getStoredRefreshToken = () => readStoredUser()?.refreshToken || null;

const persistRefreshedSession = (payload) => {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.state?.user) {
          parsed.state.user = {
            ...parsed.state.user,
            ...(payload.user || {}),
            token: payload.token,
            refreshToken: payload.refreshToken || parsed.state.user.refreshToken,
            sessionId: payload.sessionId || parsed.state.user.sessionId,
          };
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(parsed));
        }
      }
    } catch {
      // Ignore storage write errors
    }
  }
  if (sessionRefreshedHandler) {
    sessionRefreshedHandler(payload);
  }
};

const runSingleFlightRefresh = () => {
  if (refreshPromise) return refreshPromise;
  const currentRefreshToken = getStoredRefreshToken();
  refreshPromise = axios
    .post(
      `${API_BASE_URL}/api/auth/refresh`,
      currentRefreshToken ? { refreshToken: currentRefreshToken } : {},
      {
        withCredentials: true,
        timeout: 15000,
        headers: { 'Content-Type': 'application/json' },
      }
    )
    .then(({ data }) => {
      if (!data?.token) throw new Error('Refresh did not return a valid access token.');
      persistRefreshedSession(data);
      return data.token;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
};

const clearSessionNow = () => {
  if (unauthorizedHandler) {
    unauthorizedHandler();
  } else if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  }
};

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = getStoredToken();
    if (token && !config.headers?.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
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
    const requestUrl = originalConfig.url || '';
    const responseData = error.response?.data || null;

    if (
      shouldAttemptTokenRefresh(status, requestUrl, responseData) &&
      !originalConfig._retry &&
      getStoredToken()
    ) {
      originalConfig._retry = true;
      try {
        const newToken = await runSingleFlightRefresh();
        originalConfig.headers = {
          ...(originalConfig.headers || {}),
          Authorization: `Bearer ${newToken}`,
        };
        return api(originalConfig);
      } catch {
        clearSessionNow();
        return Promise.reject(error);
      }
    }

    if (shouldClearSessionOn401(status, requestUrl, responseData) && getStoredToken()) {
      clearSessionNow();
    }
    return Promise.reject(error);
  }
);

export const API_URL = API_BASE_URL;
export default api;
