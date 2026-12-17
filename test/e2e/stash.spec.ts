import { expect } from "@playwright/test";
import { stubLoggedInSession } from "./support/stubSession.ts";
import { test } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

const cards = Array.from({ length: 8 }, (_, index) => ({
  id: `card-${index}`,
  title: `札${index}`,
  description: "説明",
  reason: "理由",
}));

test.beforeEach(async ({ page }) => {
  await stubLoggedInSession(page);
  await page.route(/\/api\/cards(\?.*)?$/, (route) =>
    route.fulfill({ json: { cards, nextCursor: null, total: cards.length } }),
  );
  await page.goto("/cards");
  await expect(page.getByRole("heading", { level: 1, name: "手札置き場" })).toBeVisible();
  await page.evaluate("document.fonts.ready.then(() => true)");
});

test("鍋のイラストを読み込める", async ({ page }) => {
  await expect(page.locator('img[src="/pot.svg"]')).toBeVisible();

  const width = await page.evaluate("document.querySelector('img[src=\"/pot.svg\"]').naturalWidth");

  expect(width).toBeGreaterThan(0);
});

test("「没鍋を開く」は、スクロールしても画面の下に見えている", async ({ page }) => {
  await page.evaluate("window.scrollTo(0, 0)");
  const link = page.getByRole("link", { name: "没鍋を開く" });

  const before = await link.boundingBox();
  await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");
  const after = await link.boundingBox();

  expect(before?.y).toBe(after?.y);
  expect((after?.y ?? 0) + (after?.height ?? 0)).toBeLessThanOrEqual(640);
});

test("一番下までスクロールすると、最後の札が「没鍋を開く」に隠れない", async ({ page }) => {
  await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");

  const last = await page.getByRole("heading", { name: "札7" }).locator("xpath=..").boundingBox();
  const link = await page.getByRole("link", { name: "没鍋を開く" }).boundingBox();

  expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(link?.y ?? 0);
});
