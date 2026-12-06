/// <reference types="vitest/config" />
import { defineConfig, type ProxyOptions } from "vite"
import react from "@vitejs/plugin-react"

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
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
})
