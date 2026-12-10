import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));

  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              config: true,
              miniflare: {
                bindings: { TEST_MIGRATIONS: migrations },
              },
            }),
          ],
          test: {
            name: "worker",
            include: ["src/worker/**/*.test.ts"],
            setupFiles: ["./test/worker/apply-migrations.ts", "./test/worker/mock-network.ts"],
          },
        },
        {
          plugins: [react()],
          test: {
            name: "client",
            include: ["src/client/**/*.test.{ts,tsx}"],
            environment: "jsdom",
            setupFiles: ["./test/client/setup.ts"],
          },
        },
      ],
    },
  };
});
