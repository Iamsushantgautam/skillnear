import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './styles/components.css';
import ProviderApp from './provider-app/ProviderApp.jsx';

if (typeof window !== 'undefined') {
  window.__SKILLNEAR_APP_TYPE__ = 'PROVIDER';
  // Prevent accidental wheel-scroll value changes on focused numeric inputs without blocking scrolling
  window.addEventListener(
    'wheel',
    () => {
      const active = document.activeElement;
      if (active && active.tagName === 'INPUT' && active.type === 'number') {
        active.blur();
      }
    },
    { passive: true }
  );
  // Recover once if a freshly deployed build replaced a lazy-loaded JS chunk
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const key = 'sn-chunk-reload-at';
      const last = Number(window.sessionStorage?.getItem(key) || 0);
      if (Date.now() - last > 30000) {
        window.sessionStorage?.setItem(key, String(Date.now()));
        event.preventDefault();
        window.location.reload();
      }
    } catch {
      /* allow default error boundary fallback */
    }
  });
}

createRoot(document.getElementById('provider-root')).render(
  <StrictMode>
    <ProviderApp />
  </StrictMode>
);
