import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BACKEND_ASSETS_MODULE = resolve(__dirname, '..', 'backend', 'utils', 'projectAssets.js');

/**
 * Keeps the stable-ID asset registry and client/public/project-assets automatically
 * synchronized on startup, build, and whenever files/folders are renamed or moved
 * during development (zero manual sync, zero Vite import-analysis crashes).
 */
function skillNearAssetSyncPlugin() {
  let watcherHandle = null;

  const runInitialSync = async () => {
    if (!fs.existsSync(BACKEND_ASSETS_MODULE)) return null;
    const mod = await import(`file://${BACKEND_ASSETS_MODULE.replace(/\\/g, '/')}`);
    const result = mod.syncProjectAssets();
    if (result.missingCount > 0 || result.ambiguousCount > 0) {
      console.warn(
        `[SkillNear Assets] Warning: ${result.missingCount} missing, ${result.ambiguousCount} ambiguous managed asset(s). Check Admin -> Media / Project Assets.`
      );
    }
    return mod;
  };

  return {
    name: 'skillnear-asset-sync',
    async buildStart() {
      await runInitialSync();
    },
    async configureServer(server) {
      const mod = await runInitialSync();
      if (!mod?.startProjectAssetsWatcher) return;
      server.middlewares.use((req, res, next) => {
        const target = mod.resolveLocalAssetAlias(req.url);
        if (!target) return next();
        res.writeHead(302, { Location: target });
        res.end();
      });
      watcherHandle = mod.startProjectAssetsWatcher({
        debounceMs: 180,
        onSync(result) {
          if (result.reconciledMoves.length > 0) {
            console.info(
              `[SkillNear Assets] Reconciled ${result.reconciledMoves.length} renamed/moved asset(s).`
            );
          }
          if (result.replacedInPlace.length > 0) {
            console.info(
              `[SkillNear Assets] Updated ${result.replacedInPlace.length} replaced asset(s) with new cache hash.`
            );
          }
          if (result.missingCount > 0 || result.ambiguousCount > 0) {
            console.warn(
              `[SkillNear Assets] ${result.missingCount} missing, ${result.ambiguousCount} ambiguous asset(s) flagged.`
            );
          }
          // Trigger immediate reload of generated registry module in Vite
          const regPath = resolve(__dirname, 'src', 'generated', 'assetRegistry.json');
          const modNode = server.moduleGraph.getModuleById(regPath);
          if (modNode) {
            server.moduleGraph.invalidateModule(modNode);
          }
        },
      });
      server.httpServer?.once('close', () => {
        watcherHandle?.close();
        watcherHandle = null;
      });
    },
    closeBundle() {
      watcherHandle?.close();
      watcherHandle = null;
    },
  };
}

/**
 * Serves /provider-app/* SPA routes using provider-app/index.html during dev & preview
 * so both PWAs preserve distinct HTML documents, manifests, and service worker scopes.
 */
function dualPwaSpaPlugin() {
  const rewriteProviderPath = (req, _res, next) => {
    const rawUrl = String(req.url || '');
    const pathname = rawUrl.split('?')[0];
    const hasExtension = /\.[a-z0-9]+$/i.test(pathname);
    if (
      (pathname === '/provider-app' || pathname.startsWith('/provider-app/')) &&
      !hasExtension
    ) {
      req.url = '/provider-app/index.html';
    }
    next();
  };

  return {
    name: 'skillnear-dual-pwa-spa',
    configureServer(server) {
      server.middlewares.use(rewriteProviderPath);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteProviderPath);
    },
  };
}

export default defineConfig({
  plugins: [react(), skillNearAssetSyncPlugin(), dualPwaSpaPlugin()],
  server: {
    host: true,
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.io', '.ngrok.app'],
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        provider: resolve(__dirname, 'provider-app/index.html'),
      },
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'leaflet-vendor': ['leaflet', 'react-leaflet'],
          'realtime-vendor': ['socket.io-client', 'axios', 'zustand'],
          'stream-vendor': ['stream-chat'],
        },
      },
    },
  },
});
