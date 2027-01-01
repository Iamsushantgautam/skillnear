import { useState, useEffect } from 'react';
import api from './api';
import {
  isStandaloneDisplayMode,
  getDisplayModeName,
  isSafePathForAutoReload,
} from './displayMode';

const INSTALL_ID_PREFIX = 'sn-install-id-';
const SW_RELOAD_GUARD_KEY = 'sn-sw-last-reload-at';
const SW_UPDATE_THROTTLE_MS = 60 * 1000;
const RELOAD_COOLDOWN_MS = 30 * 1000;

const registeredSwMap = new Map();
const pushListenerBoundSet = new Set();
const updateListenersBoundSet = new Set();
let controllerListenerBound = false;
let pendingReloadForUpdate = false;

const canTriggerReloadNow = () => {
  try {
    const last = Number(window.sessionStorage?.getItem(SW_RELOAD_GUARD_KEY) || 0);
    return Date.now() - last > RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
};

const markReloadTriggeredNow = () => {
  try {
    window.sessionStorage?.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    /* ignore storage errors */
  }
};

export const isSafeToAutoReload = () => {
  if (typeof window === 'undefined') return false;
  if (!isSafePathForAutoReload(window.location.pathname)) return false;
  const active = document.activeElement;
  if (active) {
    const tag = String(active.tagName || '').toLowerCase();
    const isEditable =
      active.isContentEditable ||
      ((tag === 'input' || tag === 'textarea') && String(active.value || '').trim().length > 0);
    if (isEditable) return false;
  }
  return true;
};

/**
 * Safely activates a waiting service worker and reloads ONLY after the new worker
 * takes control (`controllerchange`), preventing race reloads and infinite loops.
 */
export const applyServiceWorkerUpdate = (registration) => {
  if (typeof window === 'undefined' || !registration?.waiting) return false;
  if (!canTriggerReloadNow()) return false;
  pendingReloadForUpdate = true;
  if (!controllerListenerBound && 'serviceWorker' in navigator) {
    controllerListenerBound = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!pendingReloadForUpdate) return;
      pendingReloadForUpdate = false;
      markReloadTriggeredNow();
      window.location.reload();
    });
  }
  try {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  } catch {
    pendingReloadForUpdate = false;
    return false;
  }
};

export const getCurrentAppType = () => {
  if (typeof window === 'undefined') return 'CUSTOMER';
  if (window.__SKILLNEAR_APP_TYPE__ === 'PROVIDER') return 'PROVIDER';
  return window.location.pathname.startsWith('/provider-app') ? 'PROVIDER' : 'CUSTOMER';
};

export const getOrCreateInstallationId = (appType = getCurrentAppType()) => {
  const key = `${INSTALL_ID_PREFIX}${appType}`;
  try {
    let existing = localStorage.getItem(key);
    if (!existing || existing.length < 8) {
      existing =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${appType.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(key, existing);
    }
    return existing;
  } catch {
    return `${appType.toLowerCase()}-${Date.now()}`;
  }
};

export const isStandaloneApp = () => isStandaloneDisplayMode();

export const getAppDisplayMode = () => getDisplayModeName();

/**
 * Reacts to actual launch display mode (never device width, user agent, or installability).
 * Uses `matchMedia('(display-mode: standalone)')` + iOS `navigator.standalone` fallback.
 */
export const useIsStandaloneApp = () => {
  const [standalone, setStandalone] = useState(() => isStandaloneApp());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(display-mode: standalone)');
    const sync = () => setStandalone(isStandaloneApp());
    sync();

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(sync);
      return () => mq.removeListener(sync);
    }
    return undefined;
  }, []);

  return standalone;
};

export const isPushSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

export const isAppBadgeSupported = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.setAppBadge === 'function';

export const getInstallPlatformHint = () => {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
};

export const detectProviderAppInstalled = async () => {
  if (typeof window === 'undefined') return false;
  if (isStandaloneApp() && window.location.pathname.startsWith('/provider-app')) {
    return true;
  }
  if (typeof navigator.getInstalledRelatedApps === 'function') {
    try {
      const related = await navigator.getInstalledRelatedApps();
      return related.some(
        (app) =>
          String(app.url || '').includes('/provider-app') ||
          String(app.id || '').includes('provider-app')
      );
    } catch {
      return false;
    }
  }
  return false;
};

export const syncAppBadge = async (count = 0, appType = getCurrentAppType()) => {
  const safeCount = Math.max(0, Math.min(99, Math.floor(Number(count) || 0)));
  if (isAppBadgeSupported()) {
    try {
      if (safeCount > 0) await navigator.setAppBadge(safeCount);
      else if (typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge();
    } catch {
      /* gracefully fall back to in-app unread badges */
    }
  }

  const reg = registeredSwMap.get(appType);
  if (reg?.active) {
    try {
      reg.active.postMessage({
        type: safeCount > 0 ? 'SET_BADGE' : 'CLEAR_BADGE',
        count: safeCount,
      });
    } catch {
      /* ignore postMessage failures */
    }
  }
};

export const registerAppServiceWorker = async (
  appType = getCurrentAppType(),
  { onPushEvent, onUpdateAvailable, force = false } = {}
) => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;

  // Auto-register only in production builds so Vite HMR timestamps never collide with SW cache.
  // Users can still enable Web Push on localhost on demand via force: true.
  const isLocalSecure =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const allowSw = import.meta.env.PROD || (force && (isLocalSecure || window.location.protocol === 'https:'));
  if (!allowSw) return null;

  const swUrl = appType === 'PROVIDER' ? '/provider-app/sw.js' : '/sw.js';
  const scope = appType === 'PROVIDER' ? '/provider-app/' : '/';

  try {
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope,
      updateViaCache: 'none',
    });
    registeredSwMap.set(appType, registration);

    if (onPushEvent && !pushListenerBoundSet.has(appType)) {
      pushListenerBoundSet.add(appType);
      const listener = (event) => {
        const data = event.data || {};
        if (data.type === 'PUSH_EVENT' && data.appType === appType) {
          onPushEvent(data.payload);
        }
      };
      navigator.serviceWorker.addEventListener('message', listener);
    }

    const handleWaitingWorker = (reg) => {
      if (!reg?.waiting) return;
      // Auto-apply safely when idle on non-sensitive routes; otherwise surface banner
      if (isSafeToAutoReload() && canTriggerReloadNow()) {
        applyServiceWorkerUpdate(reg);
        return;
      }
      onUpdateAvailable?.(reg);
    };

    if (registration.waiting) {
      handleWaitingWorker(registration);
    }
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          handleWaitingWorker(registration);
        }
      });
    });

    // Periodically check for newly deployed SW builds on resume/reconnect (bound once per app)
    if (!updateListenersBoundSet.has(appType)) {
      updateListenersBoundSet.add(appType);
      let lastCheckAt = Date.now();
      const checkForUpdate = () => {
        if (Date.now() - lastCheckAt < SW_UPDATE_THROTTLE_MS) return;
        lastCheckAt = Date.now();
        registration.update().catch(() => {});
      };
      window.addEventListener('online', checkForUpdate);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
          if (registration.waiting && isSafeToAutoReload() && canTriggerReloadNow()) {
            applyServiceWorkerUpdate(registration);
          }
        }
      });
    }

    return registration;
  } catch {
    return null;
  }
};

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

export const getActiveSwRegistration = async (appType = getCurrentAppType()) => {
  if (registeredSwMap.has(appType)) return registeredSwMap.get(appType);
  if (!('serviceWorker' in navigator)) return null;
  const scope = appType === 'PROVIDER' ? '/provider-app/' : '/';
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const matched = regs.find((r) => new URL(r.scope).pathname === scope);
    if (matched) {
      registeredSwMap.set(appType, matched);
      return matched;
    }
  } catch {
    /* fallback below */
  }
  return registerAppServiceWorker(appType);
};

export const getPushSubscriptionStatus = async (appType = getCurrentAppType()) => {
  const supported = isPushSupported();
  const permission = supported ? Notification.permission : 'unsupported';
  const installationId = getOrCreateInstallationId(appType);
  let browserSubscribed = false;

  if (supported) {
    try {
      const reg = await getActiveSwRegistration(appType);
      const existing = await reg?.pushManager?.getSubscription();
      browserSubscribed = Boolean(existing);
    } catch {
      browserSubscribed = false;
    }
  }

  let server = { configured: false, subscribed: false, activeDeviceCount: 0 };
  try {
    const { data } = await api.get('/api/notifications/push-status', {
      params: { appType, installationId },
    });
    server = data || server;
  } catch {
    /* user may be offline or unauthenticated */
  }

  return {
    supported,
    permission,
    browserSubscribed,
    configured: Boolean(server.configured),
    subscribed: Boolean(server.subscribed && browserSubscribed),
    activeDeviceCount: Number(server.activeDeviceCount || 0),
    installationId,
    badgeSupported: isAppBadgeSupported(),
  };
};

export const subscribeToWebPush = async (appType = getCurrentAppType()) => {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported on this browser or device.');
  }
  const { data: keyData } = await api.get('/api/notifications/vapid-public-key');
  if (!keyData?.configured || !keyData?.publicKey) {
    throw new Error('Web Push is not configured on the server yet.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked. Enable them in your browser site settings.'
        : 'Notification permission was dismissed.'
    );
  }

  const reg = (await getActiveSwRegistration(appType)) || (await registerAppServiceWorker(appType, { force: true }));
  if (!reg) {
    throw new Error('Service worker could not be initialized on this device.');
  }
  await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
    });
  }

  const installationId = getOrCreateInstallationId(appType);
  const subJson = subscription.toJSON();
  await api.post('/api/notifications/subscriptions', {
    appType,
    installationId,
    subscription: {
      endpoint: subJson.endpoint,
      keys: subJson.keys,
    },
  });

  return { subscribed: true, installationId };
};

export const unsubscribeFromWebPush = async (appType = getCurrentAppType(), { skipApi = false } = {}) => {
  const installationId = getOrCreateInstallationId(appType);
  let endpoint = '';

  if (isPushSupported()) {
    try {
      const reg = await getActiveSwRegistration(appType);
      const existing = await reg?.pushManager?.getSubscription();
      if (existing) {
        endpoint = existing.endpoint || '';
        await existing.unsubscribe().catch(() => {});
      }
    } catch {
      /* ignore browser unsubscribe failure */
    }
  }

  if (!skipApi) {
    try {
      await api.delete('/api/notifications/subscriptions', {
        data: { appType, installationId, endpoint },
      });
    } catch {
      /* best-effort detach */
    }
  }
  await syncAppBadge(0, appType);
  return { installationId, endpoint };
};

export const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
};
