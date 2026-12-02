import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Strips sourceMappingURL comments from packages that ship minified bundles
 *  with missing .map files (e.g. @mediapipe/tasks-vision). Removes dev-only
 *  "Failed to load source map" spam without affecting functionality. */
function stripSourcemapUrls(): import('vite').Plugin {
  const shouldStrip = (id: string) => {
    const normalized = id.replace(/\\/g, '/').split('?')[0];
    return (
      normalized.includes('@mediapipe/tasks-vision') || normalized.includes('vision_bundle.mjs')
    );
  };

  return {
    name: 'strip-sourcemap-urls',
    enforce: 'pre',
    // 1) Strip sourceMappingURL from module content so the browser won't request the map.
    load(id) {
      if (!shouldStrip(id)) return;
      try {
        const path = id.replace(/\\/g, '/').split('?')[0];
        const code = readFileSync(path, 'utf-8');
        if (!/sourceMappingURL/.test(code)) return;
        return {
          code: code.replace(/\/\/# sourceMappingURL=.*$/gm, ''),
          map: null,
        };
      } catch {
        // not a real file path; let Vite handle it
      }
    },
    transform(code, id) {
      if (shouldStrip(id) && /sourceMappingURL/.test(code)) {
        return {
          code: code.replace(/\/\/# sourceMappingURL=.*$/gm, ''),
          map: null,
        };
      }
    },
    // 2) As a fallback, serve a valid empty source map if any .map request still gets through.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.endsWith('.js.map') || req.url?.endsWith('.mjs.map')) {
          res.setHeader('Content-Type', 'application/json');
          res.end('{"version":3,"sources":[],"names":[],"mappings":""}');
          return;
        }
        next();
      });
    },
  };
}

/** Prunes web/SEO/PWA-only files and the non-SIMD WASM fallback when building for Tauri desktop. */
function pruneDesktopDist(): import('vite').Plugin {
  return {
    name: 'prune-desktop-dist',
    apply: 'build',
    closeBundle() {
      if (!process.env.TAURI_ENV_PLATFORM) return;
      const distDir = fileURLToPath(new URL('./dist', import.meta.url));
      const targets = [
        'mediapipe/wasm/vision_wasm_nosimd_internal.js',
        'mediapipe/wasm/vision_wasm_nosimd_internal.wasm',
        'og-image.png',
        'robots.txt',
        'sitemap.xml',
        'llms.txt',
        'sw.js',
        'sw-extra.js',
        'manifest.webmanifest',
        'apple-touch-icon.png',
        'giraffe.svg',
        'icon.svg',
      ];
      for (const rel of targets) {
        rmSync(join(distDir, rel), { force: true });
      }
      try {
        for (const entry of readdirSync(distDir)) {
          if (entry.startsWith('workbox-') && entry.endsWith('.js')) {
            rmSync(join(distDir, entry), { force: true });
          }
        }
      } catch {
        /* ignore */
      }
    },
  };
}

export default defineConfig({
  plugins: [
    stripSourcemapUrls(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'giraffe.png',
        'giraffe.svg',
        'icon.svg',
        'favicon.ico',
        'apple-touch-icon.png',
        'og-image.png',
        'robots.txt',
        'sitemap.xml',
        'llms.txt',
        'sw-extra.js',
      ],
      manifest: {
        name: 'Zen Giraffe',
        short_name: 'Zen Giraffe',
        description: 'A private focus and wellbeing companion for healthier screen work',
        theme_color: '#f4f6f1',
        background_color: '#f4f6f1',
        display: 'standalone',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'giraffe.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        // Cache core app shell; MediaPipe WASM + .task models are handled safely in sw-extra.js
        globPatterns: [
          '**/*.{js,css,html,ico,svg,woff2}',
        ],
        globIgnores: ['**/mediapipe/wasm/**'],
        navigateFallbackDenylist: [/^\/mediapipe\//, /^\/models\//],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        importScripts: ['sw-extra.js'],
      },
    }),
    pruneDesktopDist(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  optimizeDeps: {
    exclude: ['@mediapipe/tasks-vision'],
  },
});
