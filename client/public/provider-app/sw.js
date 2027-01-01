/* SkillNear Provider Service Worker — Scope: /provider-app/ */
const PROVIDER_CACHE = 'skillnear-provider-v8';
const SHELL_URLS = [
  '/provider-app/',
  '/provider-app/index.html',
  '/provider-app/manifest.json?v=4',
  '/logo.svg',
  '/favicon.png?v=4',
  '/icons/splash-mark-256.png?v=4',
  '/icons/icon-provider-192.png?v=4',
  '/icons/icon-provider-512.png?v=4',
  '/icons/icon-provider-maskable-512.png?v=4',
  '/icons/badge-provider-96.png?v=4',
];

const isSafeProviderPath = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '/provider-app/';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/provider-app') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin && parsed.pathname.startsWith('/provider-app')) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    /* ignore malformed link */
  }
  return '/provider-app/';
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PROVIDER_CACHE).then((cache) =>
      Promise.allSettled(
        SHELL_URLS.map((url) =>
          fetch(new Request(url, { cache: 'reload' })).then((res) => {
            if (res.ok) return cache.put(url, res);
            return null;
          })
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('skillnear-provider-') && key !== PROVIDER_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'SET_BADGE' && 'setAppBadge' in self.navigator) {
    const count = Number(data.count || 0);
    if (count > 0) {
      self.navigator.setAppBadge(Math.min(count, 99)).catch(() => {});
    } else if ('clearAppBadge' in self.navigator) {
      self.navigator.clearAppBadge().catch(() => {});
    }
  } else if (data.type === 'CLEAR_BADGE' && 'clearAppBadge' in self.navigator) {
    self.navigator.clearAppBadge().catch(() => {});
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache private APIs, bookings, identity docs, payments, or dev modules
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  if (request.mode === 'navigate' && url.pathname.startsWith('/provider-app')) {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-cache' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(PROVIDER_CACHE).then((cache) => cache.put('/provider-app/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/provider-app/'))
    );
    return;
  }

  if (
    url.pathname === '/provider-app/manifest.json' ||
    url.pathname === '/logo.svg' ||
    url.pathname === '/icons/splash-mark-256.png'
  ) {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-cache' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(PROVIDER_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((c) => c || caches.match(url.pathname)))
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(PROVIDER_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'SkillNear Provider', body: event.data.text() };
  }

  // Strictly reject non-provider notifications inside the partner SW
  if (payload.appType && payload.appType !== 'PROVIDER') return;

  // Never display an expired booking request offer notification
  if (
    payload.type === 'booking_request' &&
    payload.expiresAt &&
    Number(payload.expiresAt) <= Date.now()
  ) {
    return;
  }

  const title = String(payload.title || 'New Provider Update').slice(0, 120);
  const body = String(payload.body || 'Open SkillNear Provider to view details.').slice(0, 240);
  const targetUrl = isSafeProviderPath(payload.link || payload.url || '/provider-app/');
  const tag = String(payload.tag || payload.eventId || 'skillnear-provider');
  const unreadCount = Number.isFinite(Number(payload.unreadCount)) ? Number(payload.unreadCount) : null;

  event.waitUntil(
    (async () => {
      if (unreadCount !== null && 'setAppBadge' in self.navigator) {
        try {
          if (unreadCount > 0) await self.navigator.setAppBadge(Math.min(unreadCount, 99));
          else if ('clearAppBadge' in self.navigator) await self.navigator.clearAppBadge();
        } catch {
          /* ignore unsupported badge error */
        }
      }

      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const providerClients = clientList.filter((c) => {
        try {
          return new URL(c.url).pathname.startsWith('/provider-app');
        } catch {
          return false;
        }
      });

      const hasVisibleClient = providerClients.some((c) => c.visibilityState === 'visible');
      for (const client of providerClients) {
        client.postMessage({
          type: 'PUSH_EVENT',
          appType: 'PROVIDER',
          payload: { ...payload, link: targetUrl },
        });
      }

      if (hasVisibleClient && !payload.forceSystemBanner) return;

      await self.registration.showNotification(title, {
        body,
        icon: '/icons/icon-provider-192.png?v=4',
        badge: '/icons/badge-provider-96.png?v=4',
        tag,
        renotify: true,
        requireInteraction: payload.type === 'booking_request',
        data: {
          url: targetUrl,
          eventId: payload.eventId || '',
          appType: 'PROVIDER',
        },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = isSafeProviderPath(event.notification?.data?.url || '/provider-app/');
  const absoluteUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const match = clients.find((c) => {
        try {
          return new URL(c.url).origin === self.location.origin && new URL(c.url).pathname.startsWith('/provider-app');
        } catch {
          return false;
        }
      });
      if (match) {
        if ('navigate' in match) match.navigate(absoluteUrl).catch(() => {});
        return match.focus();
      }
      return self.clients.openWindow(absoluteUrl);
    })
  );
});
