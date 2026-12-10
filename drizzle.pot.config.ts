import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  driver: "durable-sqlite",
  schema: "./src/worker/pot/schema.ts",
  out: "./src/worker/pot/migrations",
});
