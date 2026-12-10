import { expect, test } from "@playwright/test";

const paths = [
  "/",
  "/pots/new",
  "/join/example",
  "/pots/example",
  "/pots/example/register",
  "/history",
  "/history/example",
  "/unknown",
];

test.use({ viewport: { width: 360, height: 640 } });

for (const path of paths) {
  test(`幅360px の ${path} で横スクロールが出ない`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate("document.fonts.ready.then(() => true)");

    const scrollWidth = await page.evaluate("document.documentElement.scrollWidth");

    expect(scrollWidth).toBeLessThanOrEqual(360);
  });
}
