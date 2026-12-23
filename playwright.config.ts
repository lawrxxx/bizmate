import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const local = "/opt/pw-browsers/chromium";
// Runs the production build against local Supabase, a local Stellar network and
// a scripted stand-in for the AI model. See README, "Tests".
export default defineConfig({
  testDir: "tests/e2e", timeout: 150_000, expect: { timeout: 45_000 }, workers: 1,
  use: { baseURL: "http://localhost:3000", viewport: { width: 1280, height: 900 }, ...(existsSync(local) ? { launchOptions: { executablePath: local } } : {}) },
  webServer: [
    { command: "npx tsx tests/support/llm-fixture.ts", port: 4010, reuseExistingServer: true },
    { command: "npm run start", port: 3000, reuseExistingServer: true },
  ],
});
