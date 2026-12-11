import { defineConfig, devices } from "@playwright/test";

const port = 4174;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./test/e2e-preview",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm run e2e:preview-server --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
