/// <reference types="vitest/config" />
import { defineConfig, type ProxyOptions } from "vite"
import react from "@vitejs/plugin-react"
import { VitePWA } from "vite-plugin-pwa"

// Project Gutenberg sends its EPUBs without CORS headers, so the browser fetches them through this proxy.
// Production hosting needs its own proxy at /gutenberg.
const proxy: Record<string, ProxyOptions> = {
  "/gutenberg": {
    target: "https://www.gutenberg.org",
    changeOrigin: true,
    followRedirects: true,
    rewrite: (path) => path.replace(/^\/gutenberg/, ""),
  },
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script-defer",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Marginalia",
        short_name: "Marginalia",
        description: "A reader for books you argue with.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "icon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
      workbox: {
        clientsClaim: true,
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Book downloads go to the network through the proxy; the books themselves live in IndexedDB.
        navigateFallbackDenylist: [/^\/gutenberg\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === "www.gutenberg.org" && url.pathname.includes("/cache/epub/") && /\.(jpg|png)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "gutenberg-covers", expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 } },
          },
        ],
      },
    }),
  ],
  server: { proxy },
  preview: { proxy },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
})
