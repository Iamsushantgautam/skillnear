import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import toast from 'react-hot-toast';
import api, { setUnauthorizedHandler, setSessionRefreshedHandler } from '../utils/api';
import { disconnectSocket } from '../utils/socket';
import { triggerStreamDisconnect } from '../utils/streamLifecycle';
import { DEFAULT_LOCATION, sanitizeUserLocation } from '../config/launchCity';
import useNotificationStore from './useNotificationStore';
import useCartStore from './useCartStore';
import { getCurrentAppType, getOrCreateInstallationId, unsubscribeFromWebPush } from '../utils/pwa';

const AUTH_STORAGE_KEY = 'skillnear-auth-storage';

const extractErrorMessage = (error, fallback) =>
  error?.response?.data?.message || error?.message || fallback;

const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      userLocation: { ...DEFAULT_LOCATION },
      loading: false,
      error: null,
      fieldErrors: {},

      login: async (email, password) => {
        set({ loading: true, error: null, fieldErrors: {} });
        const prevUserId = String(get().user?._id || '');
        try {
          const { data } = await api.post('/api/auth/login', { email, password });
          if (prevUserId && prevUserId !== String(data?._id || '')) {
            useCartStore.getState().resetForAccountSwitch();
            set({ userLocation: { ...DEFAULT_LOCATION } });
          }
          set({ user: data, loading: false, error: null, fieldErrors: {} });
          useCartStore.getState().syncFromServer({ force: true });
          return true;
        } catch (error) {
          set({
            error: extractErrorMessage(error, 'Sign in failed. Please try again.'),
            fieldErrors: error?.response?.data?.errors || {},
            loading: false,
          });
          return false;
        }
      },

      register: async (name, email, username, password, phone) => {
        set({ loading: true, error: null, fieldErrors: {} });
        try {
          const { data } = await api.post('/api/auth/register', {
            name,
            email,
            username,
            password,
            phone,
          });
          useCartStore.getState().resetForAccountSwitch();
          set({
            user: data,
            userLocation: { ...DEFAULT_LOCATION },
            loading: false,
            error: null,
            fieldErrors: {},
          });
          return true;
        } catch (error) {
          set({
            error: extractErrorMessage(error, 'Registration failed. Please try again.'),
            fieldErrors: error?.response?.data?.errors || {},
            loading: false,
          });
          return false;
        }
      },

      logout: () => {
        const currentUser = get().user;
        const appType = getCurrentAppType();
        const installationId = getOrCreateInstallationId(appType);
        if (currentUser?.token) {
          // Detach push subscription & inform backend before wiping local credentials
          unsubscribeFromWebPush(appType, { skipApi: true }).catch(() => {});
          api
            .post(
              '/api/auth/logout',
              { appType, installationId },
              {
                headers: { Authorization: `Bearer ${currentUser.token}` },
                withCredentials: true,
              }
            )
            .catch(() => {});
        }
        disconnectSocket();
        triggerStreamDisconnect();
        useNotificationStore.getState().clearNotifications();
        useCartStore.getState().resetForAccountSwitch();
        set({
          user: null,
          userLocation: { ...DEFAULT_LOCATION },
          error: null,
          loading: false,
        });
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(AUTH_STORAGE_KEY);
        }
      },

      setLocation: (locationData) => {
        set({ userLocation: sanitizeUserLocation(locationData) });
      },

      updateUserInfo: (userData) => {
        set((state) => ({
          user: userData
            ? {
                ...(state.user || {}),
                ...userData,
                token: userData.token || state.user?.token,
                refreshToken: userData.refreshToken || state.user?.refreshToken,
                sessionId: userData.sessionId || state.user?.sessionId,
              }
            : null,
        }));
      },

      applyRemoteProfileUpdate: (payload) => {
        const current = get().user;
        if (!current?._id || !payload?.user) return false;
        if (payload.userId && String(payload.userId) !== String(current._id)) return false;
        const incomingVer = Number(payload.profileVersion ?? payload.user.profileVersion ?? 0);
        const currentVer = Number(current.profileVersion || 0);
        if (incomingVer && currentVer && incomingVer < currentVer) return false;
        set({
          user: {
            ...current,
            ...payload.user,
            profileVersion: Math.max(incomingVer, currentVer),
            token: current.token,
            refreshToken: current.refreshToken,
            sessionId: current.sessionId,
          },
        });
        return true;
      },

      applyRemoteAddressUpdate: (payload) => {
        const current = get().user;
        if (!current?._id || !payload) return false;
        if (payload.userId && String(payload.userId) !== String(current._id)) return false;
        const incomingVer = Number(payload.profileVersion ?? 0);
        const currentVer = Number(current.profileVersion || 0);
        if (incomingVer && currentVer && incomingVer < currentVer) return false;
        set({
          user: {
            ...current,
            ...(Array.isArray(payload.addresses) ? { addresses: payload.addresses } : {}),
            ...(payload.address !== undefined ? { address: payload.address } : {}),
            profileVersion: Math.max(incomingVer, currentVer),
            token: current.token,
            refreshToken: current.refreshToken,
            sessionId: current.sessionId,
          },
        });
        return true;
      },

      refreshProfile: async (signal) => {
        const current = get().user;
        if (!current?.token) return null;
        try {
          const { data } = await api.get(`/api/auth/profile?_ts=${Date.now()}`, {
            signal,
            headers: {
              'Cache-Control': 'no-store',
              'X-SkillNear-Background': '1',
            },
          });
          if (!data || signal?.aborted) return null;
          const latest = get().user;
          if (!latest || String(latest._id) !== String(current._id)) return null;
          const incomingVer = Number(data.profileVersion || 0);
          const currentVer = Number(latest.profileVersion || 0);
          if (incomingVer && currentVer && incomingVer < currentVer) return latest;
          const merged = {
            ...latest,
            ...data,
            name: data.fullName || data.name || latest.name,
            fullName: data.fullName || data.name || latest.fullName,
            avatar: data.profileImage || data.avatar || latest.avatar || '',
            profileImage: data.profileImage || data.avatar || latest.profileImage || '',
            profileVersion: Math.max(incomingVer, currentVer),
            token: latest.token,
            refreshToken: latest.refreshToken,
            sessionId: latest.sessionId,
          };
          set({ user: merged });
          return merged;
        } catch {
          return null;
        }
      },

      toggleFavorite: async (serviceId) => {
        const { user } = get();
        if (!user) return false;
        try {
          const { data } = await api.post(`/api/users/favorites/${serviceId}`);
          set({ user: { ...user, favorites: data.favorites } });
          toast.success(data.message);
          return true;
        } catch (error) {
          toast.error(extractErrorMessage(error, 'Failed to update favorites'));
          return false;
        }
      },

      clearError: () => set({ error: null, fieldErrors: {} }),
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state) => ({
        user: state.user,
        userLocation: state.userLocation,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.userLocation = sanitizeUserLocation(state.userLocation);
        }
      },
    }
  )
);

setSessionRefreshedHandler((payload) => {
  const current = useAuthStore.getState().user;
  if (!current || !payload?.token) return;
  useAuthStore.setState({
    user: {
      ...current,
      ...(payload.user || {}),
      token: payload.token,
      refreshToken: payload.refreshToken || current.refreshToken,
      sessionId: payload.sessionId || current.sessionId,
    },
  });
});

setUnauthorizedHandler(() => {
  const { user, logout } = useAuthStore.getState();
  if (user) {
    logout();
    toast.error('Your session expired. Please sign in again.', {
      id: 'session-expired',
    });
  }
});

export default useAuthStore;
