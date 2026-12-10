import { expect, test } from "@playwright/test";

test("トップ画面にアプリ名が表示される", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "没鍋" })).toBeVisible();
});

test("API 以外のパスを直接開いても画面が表示される", async ({ page }) => {
  await page.goto("/pots/example");

  await expect(page.getByRole("heading", { level: 1, name: "没鍋" })).toBeVisible();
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
