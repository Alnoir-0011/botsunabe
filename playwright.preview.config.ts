import { defineConfig, devices } from "@playwright/test";
import { E2E_OPENAI_STUB_PORT } from "./scripts/e2e-openai-stub.ts";

const port = 4174;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./test/e2e-preview",
  use: { baseURL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `node test/e2e/support/openai-stub.ts --port ${E2E_OPENAI_STUB_PORT}`,
      url: `http://127.0.0.1:${E2E_OPENAI_STUB_PORT}/__calls`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm run e2e:preview-server --port ${port} --strictPort`,
      url: baseURL,
      reuseExistingServer: false,
    },
  ],
});
