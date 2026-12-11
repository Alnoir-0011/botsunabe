import { defineConfig, devices } from "@playwright/test";

const port = 5174;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./test/e2e",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm run e2e:server --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
