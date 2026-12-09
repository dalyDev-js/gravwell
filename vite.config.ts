import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Gravwell',
        short_name: 'Gravwell',
        description: 'One-touch gravity slingshot game',
        theme_color: '#05041a',
        background_color: '#05041a',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,mp3}'],
        globIgnores: ['**/music-*.mp3'],
        runtimeCaching: [{
          // soundtrack streams on demand, then stays cached for offline play
          urlPattern: /\/audio\/music-.*\.mp3$/,
          handler: 'CacheFirst',
          options: { cacheName: 'gravwell-music', rangeRequests: true, cacheableResponse: { statuses: [0, 200] } },
        }],
      },
    }),
  ],
  worker: { format: 'es' },
})
