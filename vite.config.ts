import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    cloudflare({
      // E2E で保存しない設定にしないのは、保存しない DB には cf d1 migrations apply を当てられないため
      persistState: mode === "e2e" ? { path: ".cloudflare/state-e2e" } : true,
    }),
  ],
}));
