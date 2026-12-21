import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: { manifest: true },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Terafolio',
        short_name: 'Terafolio',
        lang: 'ro',
        display: 'standalone',
        start_url: '/',
        theme_color: '#1b342d',
        background_color: '#f7f6f2',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // The first SPA visit must be controlled as soon as precaching finishes.
        // Subsequent versions still wait for the user to confirm the update.
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,pdf,woff2,ttf,wasm}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api(?:\/|$)/,
          /^\/(?:sitemap\.xml|robots\.txt|llms\.txt)(?:\?|$)/,
        ],
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
