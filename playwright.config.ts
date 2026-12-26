import { defineConfig } from "@playwright/test";
import { APP_URL, env } from "./test/browser/world";

export default defineConfig({
  testDir: "test/browser",
  globalSetup: "./test/browser/world.ts",
  // All tests share one network, so they take turns.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: APP_URL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx next build && npx next start --port ${new URL(APP_URL).port}`,
    url: APP_URL,
    timeout: 180_000,
    env,
  },
});
