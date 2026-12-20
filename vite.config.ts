/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { readFileSync } from "node:fs";

// The cache is named after the runtime version, so a phone never reuses a runtime it cached before.
const SOUND_RUNTIME_VERSION: string = JSON.parse(readFileSync("node_modules/@mediapipe/tasks-audio/package.json", "utf8")).version;

// GitHub Pages serves the site from https://<user>.github.io/spectrogram/
const BASE_PATH = "/spectrogram/";

export default defineConfig({
  base: BASE_PATH,
  define: { __SOUND_RUNTIME_VERSION__: JSON.stringify(SOUND_RUNTIME_VERSION) },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: {
        name: "Spectrogram",
        short_name: "Spectrogram",
        description: "Record sound and see its frequencies as a spectrogram.",
        start_url: BASE_PATH,
        scope: BASE_PATH,
        display: "standalone",
        orientation: "any",
        background_color: "#0b0b12",
        theme_color: "#0b0b12",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,webmanifest}"],
        // The sound model (about 11 MB with its runtime) is fetched only when the user first asks to
        // identify sounds, then kept for offline use instead of slowing down every install.
        globIgnores: ["sound-model/**"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith(`${BASE_PATH}sound-model/`),
            handler: "CacheFirst",
            options: { cacheName: `sound-model-${SOUND_RUNTIME_VERSION}`, expiration: { maxEntries: 8 } },
          },
        ],
        navigateFallback: `${BASE_PATH}index.html`,
        // Activate a new version right away instead of waiting for every open copy of the app to close.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
