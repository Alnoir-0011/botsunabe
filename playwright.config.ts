import { defineConfig, devices } from "@playwright/test";

const port = 5174;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec vite --mode e2e --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
