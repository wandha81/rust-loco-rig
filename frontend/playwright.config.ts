import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  // Write-journey mockups remain opt-in and keep their existing behavior.
  testIgnore: process.env.RIMORA_E2E_MOCKUPS === "1" ? [] : ["**/*.mockup.spec.ts"],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node --conditions=react-server --import ./scripts/register-app-loader.mjs scripts/e2e-server.mjs",
    url: "http://127.0.0.1:3100/login",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      WORKSPACE_INITIAL_PASSWORD: "e2e-workspace-password-not-for-production",
      WORKSPACE_OPERATOR_USERNAME: "operator",
      EMPLOYEE_VIEW_ENABLED: "false",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
