import { expect } from "@playwright/test";
import { test } from "./support/test.ts";

test("測定 ID を設定していない開発サーバーでは、Google への通信も、dataLayer も作らない", async ({
  page,
}) => {
  const googleRequests: string[] = [];
  page.on("request", (request) => {
    if (/google(tagmanager|-analytics)?\.com/.test(new URL(request.url()).hostname)) {
      googleRequests.push(request.url());
    }
  });

  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1, name: "ログイン" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  expect(googleRequests).toEqual([]);
  expect(await page.evaluate("typeof window.dataLayer")).toBe("undefined");
});
