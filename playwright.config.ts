import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { databaseTarget } from "./lib/database";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (process.env.SCHEDULE_ENV !== "test")
  throw new Error("Browser tests require the isolated test environment.");
databaseTarget();

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3137",
    timezoneId: "America/Los_Angeles",
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    env: {
      STAFF_DATABASE_URL: databaseTarget().connectionString,
      SUPABASE_URL: "http://127.0.0.1:3138",
      SUPABASE_PUBLISHABLE_KEY: "test-auth-key",
      REFEREE_AUTH_EMAIL: "referee@mdvt.test",
    },
    command: "npm run start -- --hostname 127.0.0.1 --port 3137",
    url: "http://127.0.0.1:3137",
    reuseExistingServer: false,
  },
});
