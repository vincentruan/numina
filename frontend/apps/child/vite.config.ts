import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import Components from 'unplugin-vue-components/vite'
import { VantResolver } from '@vant/auto-import-resolver'
import { createSvgIconsPlugin } from 'vite-plugin-svg-icons-ng'
import { VitePWA } from 'vite-plugin-pwa'
import { numinaIcons } from './vite-plugin-numina-icons'

export default defineConfig({
  base: '/child/',
  plugins: [
    numinaIcons(),
    vue(),
    Components({
      // importStyle: false — main.ts already loads the full Vant stylesheet.
      // Leaving it on injects every component's CSS a second time, after
      // clay.css, which silently wins the cascade over our dark tokens.
      resolvers: [VantResolver({ importStyle: false })]
    }),
    createSvgIconsPlugin({
      iconDirs: [path.resolve(import.meta.dirname, 'src/icons/svg')],
      symbolId: 'icon-[name]',
    }),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      manifest: {
        name: 'Numina Kids',
        short_name: 'Numina Kids',
        theme_color: '#e8b94a',
        background_color: '#fffaf0',
        display: 'standalone',
        start_url: '/child/',
        scope: '/child/',
        icons: [
          { src: '/child/pwa-icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/child/pwa-icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/child/pwa-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/child/pwa-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,svg,png,woff2}'],
        globIgnores: ['**/three-runtime-**', '**/rapier-runtime-**', '**/motion-runtime-**'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MiB — exceeds default 2 MiB
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three/') || id.includes('node_modules/@types/three/')) {
            return 'three-runtime'
          }
          if (id.includes('node_modules/@dimforge/rapier3d-compat/')) {
            return 'rapier-runtime'
          }
          if (id.includes('node_modules/animejs/')) {
            return 'motion-runtime'
          }
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src')
    },
    dedupe: ['vue', 'pinia', '@vue/runtime-dom', '@vue/runtime-core', 'vue-i18n', '@intlify/core-base', '@intlify/shared', 'vant', '@vant/use']
  },
  // TODO: Temporary workaround for Vite 8 rolldown bug — fails to resolve
  // ESM re-exports from @intlify/core-base (CORE_WARN_CODES_EXTEND_POINT,
  // CORE_ERROR_CODES_EXTEND_POINT). Remove once rolldown fixes this.
  optimizeDeps: {
    exclude: ['vue-i18n', '@intlify/core-base', '@intlify/shared'],
    include: ['cytoscape', 'cytoscape-dagre'],
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: {
      allow: [
        path.resolve(import.meta.dirname, '../..'),
        // pnpm symlink resolves to real path in root node_modules/.pnpm
        path.resolve(import.meta.dirname, '../../../node_modules/.pnpm'),
      ]
    },
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://localhost:8000',
        changeOrigin: true
      },
      // Avatar picker 3D thumbnails live in the main app's public directory.
      // Proxy them in dev so the child app can use the same absolute URLs as production.
      '/icons': {
        target: 'http://localhost:5173',
        changeOrigin: true
      }
    }
  }
})
