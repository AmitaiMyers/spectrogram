import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}/spectrogram/`,
    permissions: ["microphone"],
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // iPhone screen size and touch, driven by Chromium because only it offers a fake microphone.
    {
      name: "iphone",
      use: {
        ...devices["iPhone 14"],
        browserName: "chromium",
        defaultBrowserType: "chromium",
      },
    },
    // Safari's engine, for features that differ from Chromium (the sound model). No fake microphone,
    // so it runs only the tests tagged @webkit, which use audio files.
    {
      name: "webkit",
      use: {
        ...devices["iPhone 14"],
        launchOptions: { args: [] },
        permissions: [],
      },
      grep: /@webkit/,
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/spectrogram/`,
    reuseExistingServer: false,
  },
});
