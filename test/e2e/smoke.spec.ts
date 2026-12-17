import { expect } from "@playwright/test";
import { topHeadingName } from "../support/client/topScreen.ts";
import { test } from "./support/test.ts";

test("未ログインでトップ画面を開くと、ログイン画面へ移らず、トップが表示される", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: topHeadingName })).toBeVisible();
});

test("API 以外のパスを直接開いても、その経路の画面が表示される", async ({ page }) => {
  await page.goto("/pots/example");

  await expect(page.getByRole("heading", { level: 1, name: "待合" })).toBeVisible();
});

test("API をブラウザで直接開くと、画面ではなく API が応答する", async ({ page }) => {
  const response = await page.goto("/api/health");

  expect(await response?.json()).toEqual({ ok: true });
});

test("API が稼働している", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ ok: true });
});

test("未定義の API は画面ではなく 404 を返す", async ({ request }) => {
  const response = await request.get("/api/unknown");

  expect(response.status()).toBe(404);
});
