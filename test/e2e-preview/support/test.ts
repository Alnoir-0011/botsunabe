import { test as base } from "../../e2e/support/test.ts";

const googleOrigin =
  /^https:\/\/([^/]+\.)?(googletagmanager\.com|google-analytics\.com|google\.com)\//;

// preview のビルドには、ダミーの測定 ID を入れている。Google へ本物の通信をしないよう、すべての通信を差し替える。
// gtag.js の中身は空にするので、送られる内容は、ページが dataLayer に積んだ値で確かめる
export const test = base.extend<{ googleRequests: string[] }>({
  googleRequests: [
    async ({ context }, use) => {
      const urls: string[] = [];
      await context.route(googleOrigin, (route) => {
        urls.push(route.request().url());
        return route.fulfill({ status: 200, contentType: "text/javascript", body: "" });
      });
      await use(urls);
    },
    { auto: true },
  ],
});
