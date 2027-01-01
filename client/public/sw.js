/* SkillNear Customer Service Worker — Scope: / */
const SHELL_CACHE = 'skillnear-customer-v11';
const CATALOG_CACHE = 'skillnear-catalog-v1';
const ALLOWED_CACHES = [SHELL_CACHE, CATALOG_CACHE];
const SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json?v=4',
  '/logo.svg',
  '/favicon.png?v=4',
  '/icons/splash-mark-256.png?v=4',
  '/icons/icon-customer-192.png?v=4',
  '/icons/icon-customer-512.png?v=4',
  '/icons/icon-customer-maskable-512.png?v=4',
  '/icons/badge-customer-96.png?v=4',
];

const isSafeSameOriginPath = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
    return trimmed.startsWith('/provider-app') ? '/' : trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin && !parsed.pathname.startsWith('/provider-app')) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    /* ignore malformed link */
  }
  return '/';
};

const isPublicCatalogGet = (url) => {
  if (url.pathname.startsWith('/api/catalog/')) return true;
  if (url.pathname === '/api/categories' || url.pathname.startsWith('/api/categories/')) return true;
  return false;
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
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
          .filter((key) => key.startsWith('skillnear-') && !key.startsWith('skillnear-provider-') && !ALLOWED_CACHES.includes(key))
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
  // Never touch provider-app scope or dev HMR modules
  if (url.pathname.startsWith('/provider-app')) return;
  if (url.pathname.startsWith('/socket.io/') || url.pathname.startsWith('/@vite') || url.pathname.startsWith('/src/') || url.pathname.startsWith('/node_modules/')) return;

  // Never cache private API endpoints
  if (url.pathname.startsWith('/api/')) {
    if (isPublicCatalogGet(url)) {
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CATALOG_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => caches.match(request))
      );
    }
    return;
  }

  // Network-first for HTML navigations, manifest, and splash logo so updates propagate without reinstall
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-cache' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  if (
    url.pathname === '/manifest.json' ||
    url.pathname === '/logo.svg' ||
    url.pathname === '/icons/splash-mark-256.png'
  ) {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-cache' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((c) => c || caches.match(url.pathname)))
    );
    return;
  }

  // Cache-first for content-hashed build assets and versioned static app icons
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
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
    payload = { title: 'SkillNear', body: event.data.text() };
  }

  // Enforce strict role/app isolation
  if (payload.appType && payload.appType !== 'CUSTOMER') return;

  const title = String(payload.title || 'SkillNear Update').slice(0, 120);
  const body = String(payload.body || 'Open SkillNear to view your latest update.').slice(0, 240);
  const targetUrl = isSafeSameOriginPath(payload.link || payload.url || '/');
  const tag = String(payload.tag || payload.eventId || 'skillnear-customer');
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
      const customerClients = clientList.filter((c) => {
        try {
          return !new URL(c.url).pathname.startsWith('/provider-app');
        } catch {
          return false;
        }
      });

      const hasVisibleClient = customerClients.some((c) => c.visibilityState === 'visible');
      for (const client of customerClients) {
        client.postMessage({
          type: 'PUSH_EVENT',
          appType: 'CUSTOMER',
          payload: { ...payload, link: targetUrl },
        });
      }

      // Avoid double system notification when customer app is actively visible
      if (hasVisibleClient && !payload.forceSystemBanner) return;

      await self.registration.showNotification(title, {
        body,
        icon: '/icons/icon-customer-192.png?v=4',
        badge: '/icons/badge-customer-96.png?v=4',
        tag,
        renotify: true,
        data: {
          url: targetUrl,
          eventId: payload.eventId || '',
          appType: 'CUSTOMER',
        },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = isSafeSameOriginPath(event.notification?.data?.url || '/');
  const absoluteUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const match = clients.find((c) => {
        try {
          return new URL(c.url).origin === self.location.origin && !new URL(c.url).pathname.startsWith('/provider-app');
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
