import { expect, type Page } from "@playwright/test";
import { stubLoggedInSession } from "./support/stubSession.ts";
import { test } from "./support/test.ts";

const publicPaths = [
  "/",
  "/login",
  "/join/example",
  "/pots/new",
  "/pots/example",
  "/pots/example/register",
  "/terms",
  "/privacy",
  "/unknown",
];
const protectedPaths = ["/cards", "/history", "/history/example", "/settings"];

test.use({ viewport: { width: 360, height: 640 } });

async function expectNoHorizontalScroll(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate("document.fonts.ready.then(() => true)");

  const scrollWidth = await page.evaluate("document.documentElement.scrollWidth");

  expect(scrollWidth).toBeLessThanOrEqual(360);
}

for (const path of publicPaths) {
  test(`幅360px の ${path} で横スクロールが出ない`, async ({ page }) => {
    await expectNoHorizontalScroll(page, path);
  });
}

// ログイン中で確かめるのは、未ログインでは /login へ移り、画面そのもののレイアウトを検査できないため
for (const path of protectedPaths) {
  test(`幅360px のログイン中の ${path} で横スクロールが出ない`, async ({ page, baseURL }) => {
    await stubLoggedInSession(page);

    await expectNoHorizontalScroll(page, path);
    await expect(page).toHaveURL(`${baseURL}${path}`);
  });
}

test.describe("配色は、端末の設定に従う", () => {
  async function backgroundOf(page: Page) {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    return page.evaluate("getComputedStyle(document.querySelector('#root > div')).backgroundColor");
  }

  test("ライトの設定なら、明るい背景になる", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });

    expect(await backgroundOf(page)).toBe("rgb(253, 248, 240)");
  });

  test("ダークの設定なら、暗い背景になる", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });

    expect(await backgroundOf(page)).toBe("rgb(36, 27, 22)");
  });
});
