import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  build: {
    // 小さいアセットを data: で埋め込ませないのは、CSP の default-src 'self' に止められるため
    assetsInlineLimit: 0,
  },
  plugins: [
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/client/routes",
      generatedRouteTree: "./src/client/routeTree.gen.ts",
    }),
    react(),
    tailwindcss(),
    cloudflare({
      // E2E で保存しない設定にしないのは、保存しない DB には cf d1 migrations apply を当てられないため
      persistState: mode === "e2e" ? { path: ".cloudflare/state-e2e" } : true,
    }),
  ],
}));
