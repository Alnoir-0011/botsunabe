import { bindings, defineConfig, exports } from "cf/config";
import { LOCAL_D1_ID } from "./scripts/local-d1.ts";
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
      // 名前だけで紐付けないのは、cf d1 migrations apply --local がローカルでも UUID を必須にするため
      DB: bindings.d1({ name: "botsunabe", id: LOCAL_D1_ID }),
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
    },
    exports: {
      Pot: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
