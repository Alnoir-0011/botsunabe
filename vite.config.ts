import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { parseSiteUrl } from "./scripts/site-url.ts";
import { parseSiteVerification } from "./scripts/site-verification.ts";

// 本番のビルドで止めるのは、og:image の絶対 URL が未設定のまま公開すると、共有のプレビューに画像が出ないため。
// 開発とテストのビルドは止めない
function requireSiteUrl(): Plugin {
  return {
    name: "require-site-url",
    apply: "build",
    configResolved(config) {
      if (config.mode === "production") {
        parseSiteUrl(config.env.VITE_SITE_URL);
      }
    },
  };
}

// index.html に直接書かず、変数から足すのは、確認コードを Git に入れないため。
// %VITE_...% の置換にしないのは、未設定のときに空の meta が残り、未定義の警告も出るため
function injectSiteVerification(): Plugin {
  let code = "";
  return {
    name: "inject-site-verification",
    configResolved(config) {
      code = parseSiteVerification(config.env.VITE_GOOGLE_SITE_VERIFICATION);
    },
    transformIndexHtml() {
      return code
        ? [
            {
              tag: "meta",
              attrs: { name: "google-site-verification", content: code },
              injectTo: "head",
            },
          ]
        : [];
    },
  };
}

export default defineConfig(({ mode }) => ({
  // 空にするのは、設定のない開発サーバーが、index.html の %VITE_SITE_URL% の未定義の警告を、リクエストのたびに出すため。
  // og:image は相対パスになるが、開発では共有のプレビューを使わない
  define:
    mode !== "production" && !loadEnv(mode, process.cwd(), "VITE_").VITE_SITE_URL
      ? { "import.meta.env.VITE_SITE_URL": JSON.stringify("") }
      : {},
  build: {
    // 小さいアセットを data: で埋め込ませないのは、CSP の default-src 'self' に止められるため
    assetsInlineLimit: 0,
  },
  plugins: [
    requireSiteUrl(),
    injectSiteVerification(),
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
