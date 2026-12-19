import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));

  return {
    resolve: {
      alias: {
        "@test": path.join(import.meta.dirname, "test/support"),
        "@": path.join(import.meta.dirname, "src"),
      },
    },
    test: {
      projects: [
        {
          extends: true,
          plugins: [
            cloudflareTest({
              config: true,
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  // .dev.vars・.env・シェルの値に任せないのは、開発用に置いた本物のキーがテストに入るため。
                  // bindings はそのどれよりも優先される
                  OPENAI_API_KEY: "test-dummy",
                  BETTER_AUTH_SECRET: "test-dummy-secret-for-vitest-0123456789",
                  BETTER_AUTH_URL: "http://example.com",
                  GITHUB_CLIENT_ID: "test-github-client-id",
                  GITHUB_CLIENT_SECRET: "test-dummy",
                  GOOGLE_CLIENT_ID: "test-google-client-id",
                  GOOGLE_CLIENT_SECRET: "test-dummy",
                },
              },
            }),
          ],
          test: {
            name: "worker",
            include: [
              "test/unit/worker/**/*.test.ts",
              "test/unit/shared/**/*.test.ts",
              "test/unit/scripts/**/*.test.ts",
            ],
            setupFiles: [
              "./test/support/worker/apply-migrations.ts",
              "./test/support/worker/mock-network.ts",
            ],
          },
        },
        {
          extends: true,
          plugins: [react()],
          test: {
            name: "client",
            include: ["test/unit/client/**/*.test.{ts,tsx}"],
            environment: "jsdom",
            setupFiles: ["./test/support/client/setup.ts"],
          },
        },
      ],
    },
  };
});
