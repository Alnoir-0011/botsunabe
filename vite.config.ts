import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    cloudflare({
      // E2E 用に別の保存先を用意しないのは、前回の実行で残ったデータが次の E2E の結果を変えるため
      persistState: mode !== "e2e",
    }),
  ],
}));
