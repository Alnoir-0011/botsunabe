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
      // 名前だけで紐付けないのは、cf d1 migrations apply --local がローカルでも UUID を必須にするため。
      // 本物の D1 を作るまではローカル用の UUID を置く（package.json の db:migrate:local と同じ値）
      DB: bindings.d1({ name: "botsunabe", id: "00000000-0000-4000-8000-000000000000" }),
    },
    exports: {
      Pot: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
