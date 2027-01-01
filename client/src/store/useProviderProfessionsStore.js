import { useEffect } from 'react';
import { create } from 'zustand';
import api from '../utils/api';
import { acquireSocket, releaseSocket } from '../utils/socket';

let inFlightPromise = null;
let inFlightUserId = '';
let pendingForceRefetch = false;
let pendingUserId = '';

// Ref-counted live sync manager so multiple mounted components share one socket/window listener set
let syncRefCount = 0;
let syncUserId = '';
let syncToken = '';
let syncSocket = null;
let syncCleanupFn = null;

export const formatProfessionLabel = (approvedProfessions = []) => {
  if (!Array.isArray(approvedProfessions)) return '';
  return approvedProfessions
    .map((p) => p?.name)
    .filter(Boolean)
    .join(' · ');
};

const useProviderProfessionsStore = create((set, get) => ({
  ownerUserId: '',
  data: null,
  loading: false,
  hasLoaded: false,
  error: '',
  lastFetchedAt: 0,

  reset: () => {
    set({
      ownerUserId: '',
      data: null,
      loading: false,
      hasLoaded: false,
      error: '',
      lastFetchedAt: 0,
    });
  },

  fetchProfessions: async ({ userId = '', silent = false, force = false } = {}) => {
    const targetUserId = String(userId || get().ownerUserId || '').trim();
    if (!targetUserId) return null;

    const current = get();
    if (current.ownerUserId && current.ownerUserId !== targetUserId) {
      set({
        ownerUserId: targetUserId,
        data: null,
        hasLoaded: false,
        error: '',
        lastFetchedAt: 0,
      });
    } else if (!current.ownerUserId) {
      set({ ownerUserId: targetUserId });
    }

    if (inFlightPromise && inFlightUserId === targetUserId) {
      if (force) {
        pendingForceRefetch = true;
        pendingUserId = targetUserId;
      }
      return inFlightPromise;
    }

    const showLoading = !silent && (!get().hasLoaded || get().ownerUserId !== targetUserId);
    if (showLoading) {
      set({ loading: true, error: '' });
    }

    inFlightUserId = targetUserId;
    const reqPromise = api
      .get('/api/provider/professions', {
        headers: { 'Cache-Control': 'no-cache' },
      })
      .then((res) => {
        if (get().ownerUserId !== targetUserId) return null;
        const payload = res.data || null;
        set({
          ownerUserId: targetUserId,
          data: payload,
          loading: false,
          hasLoaded: true,
          error: '',
          lastFetchedAt: Date.now(),
        });
        return payload;
      })
      .catch((err) => {
        if (get().ownerUserId !== targetUserId) return null;
        const msg = err?.response?.data?.message || 'Unable to load professions and skills.';
        set({
          loading: false,
          error: msg,
        });
        return null;
      })
      .finally(() => {
        if (inFlightPromise === reqPromise) {
          inFlightPromise = null;
          inFlightUserId = '';
        }
        if (pendingForceRefetch && pendingUserId) {
          const nextUid = pendingUserId;
          pendingForceRefetch = false;
          pendingUserId = '';
          if (get().ownerUserId === nextUid) {
            get().fetchProfessions({ userId: nextUid, silent: true, force: false });
          }
        }
      });

    inFlightPromise = reqPromise;
    return reqPromise;
  },
}));

const teardownSyncListeners = () => {
  if (typeof syncCleanupFn === 'function') {
    syncCleanupFn();
    syncCleanupFn = null;
  }
  syncSocket = null;
  syncUserId = '';
  syncToken = '';
};

const setupSyncListeners = (userId, token) => {
  teardownSyncListeners();
  syncUserId = userId;
  syncToken = token;

  const refreshNow = () => {
    useProviderProfessionsStore.getState().fetchProfessions({
      userId,
      silent: true,
      force: true,
    });
  };

  const onWindowFocus = () => {
    refreshNow();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      refreshNow();
    }
  };
  const onProfessionsUpdated = (evt) => {
    if (!evt?.providerId || String(evt.providerId) === String(userId)) {
      refreshNow();
    }
  };
  const onSocketConnect = () => {
    refreshNow();
  };

  syncSocket = acquireSocket(userId, token);
  if (syncSocket) {
    syncSocket.on('providerProfessionsUpdated', onProfessionsUpdated);
    syncSocket.on('connect', onSocketConnect);
  }

  window.addEventListener('focus', onWindowFocus);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Safe background fallback only while visible and disconnected from Socket.IO
  const fallbackTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (syncSocket?.connected) return;
    refreshNow();
  }, 30000);

  syncCleanupFn = () => {
    window.clearInterval(fallbackTimer);
    window.removeEventListener('focus', onWindowFocus);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (syncSocket) {
      syncSocket.off('providerProfessionsUpdated', onProfessionsUpdated);
      syncSocket.off('connect', onSocketConnect);
      releaseSocket();
    }
  };
};

/**
 * Shared live-sync hook backed by GET /api/provider/professions.
 * Updates automatically via Socket.IO `providerProfessionsUpdated`, socket reconnect,
 * window focus, document visibilitychange, and a safe disconnected fallback interval.
 */
export const useProviderProfessionsSync = (user, enabled = true) => {
  const userId = user?._id ? String(user._id) : '';
  const token = String(user?.token || '');
  const isProvider = Boolean(enabled && userId && token && user?.role === 'provider');

  const ownerUserId = useProviderProfessionsStore((s) => s.ownerUserId);
  const data = useProviderProfessionsStore((s) => s.data);
  const loading = useProviderProfessionsStore((s) => s.loading);
  const hasLoaded = useProviderProfessionsStore((s) => s.hasLoaded);
  const error = useProviderProfessionsStore((s) => s.error);
  const fetchProfessions = useProviderProfessionsStore((s) => s.fetchProfessions);

  useEffect(() => {
    if (!isProvider) {
      if (syncRefCount === 0 && useProviderProfessionsStore.getState().ownerUserId) {
        useProviderProfessionsStore.getState().reset();
      }
      return undefined;
    }

    syncRefCount += 1;
    if (syncUserId !== userId || syncToken !== token) {
      setupSyncListeners(userId, token);
    }

    useProviderProfessionsStore.getState().fetchProfessions({
      userId,
      silent: useProviderProfessionsStore.getState().ownerUserId === userId &&
        useProviderProfessionsStore.getState().hasLoaded,
      force: true,
    });

    return () => {
      syncRefCount = Math.max(0, syncRefCount - 1);
      if (syncRefCount === 0) {
        teardownSyncListeners();
      }
    };
  }, [isProvider, userId, token]);

  const isSameUser = ownerUserId === userId;
  const effectiveData = isSameUser ? data : null;
  const approvedProfessions = Array.isArray(effectiveData?.approvedProfessions)
    ? effectiveData.approvedProfessions
    : [];

  return {
    data: effectiveData,
    loading: isProvider ? loading || (isSameUser ? !hasLoaded && !error : true) : false,
    error: isSameUser ? error : '',
    approvedProfessions,
    professionLabel: formatProfessionLabel(approvedProfessions),
    refresh: (opts = {}) =>
      fetchProfessions({ userId, silent: false, force: true, ...opts }),
  };
};

export default useProviderProfessionsStore;
