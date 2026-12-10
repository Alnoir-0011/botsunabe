import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "botsunabe",
    compatibilityDate: "2026-12-01",
    entrypoint,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      DB: bindings.d1({ name: "botsunabe" }),
    },
    exports: {
      Pot: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
