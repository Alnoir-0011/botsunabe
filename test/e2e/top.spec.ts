import { expect, type Page } from "@playwright/test";
import { topHeadingName } from "../support/client/topScreen.ts";
import { stubLoggedInSession } from "./support/stubSession.ts";
import { test } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

const topHeading = (page: Page) => page.getByRole("heading", { level: 1, name: topHeadingName });

async function openTop(page: Page) {
  await page.goto("/");
  await expect(topHeading(page)).toBeVisible();
  await page.evaluate("document.fonts.ready.then(() => true)");
}

async function expectLastStepAboveButtons(page: Page) {
  await page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)");
  const lastStep = await page.getByRole("listitem").last().boundingBox();
  const openPot = await page.getByRole("link", { name: "没鍋を開く" }).boundingBox();

  expect((lastStep?.y ?? 0) + (lastStep?.height ?? 0)).toBeLessThanOrEqual(openPot?.y ?? 0);
}

test.describe("未ログイン", () => {
  test("ログイン画面へ移らず、没鍋を開く、ログインを出す", async ({ page, baseURL }) => {
    await openTop(page);

    await expect(page).toHaveURL(`${baseURL}/`);
    await expect(page.getByRole("link", { name: "没鍋を開く" })).toHaveAttribute(
      "href",
      "/pots/new",
    );
    await expect(page.getByRole("link", { name: "ログイン" })).toHaveAttribute("href", "/login");
    await expect(page.getByRole("link", { name: "札を見る" })).toHaveCount(0);
  });

  test("没鍋を開くを押すと、ログイン画面へ移らず、没鍋を開く画面へ移る", async ({
    page,
    baseURL,
  }) => {
    await openTop(page);

    await page.getByRole("link", { name: "没鍋を開く" }).click();

    await expect(page).toHaveURL(`${baseURL}/pots/new`);
    await expect(page.getByRole("heading", { level: 1, name: "没鍋を開く" })).toBeVisible();
  });

  test("固定のボタンが、最後のステップを覆わない", async ({ page }) => {
    await openTop(page);
    await expect(page.getByRole("link", { name: "ログイン" })).toBeVisible();

    await expectLastStepAboveButtons(page);
  });
});

test.describe("ログイン中", () => {
  test.beforeEach(async ({ page }) => {
    await stubLoggedInSession(page);
  });

  test("没鍋を開く、札を見る、履歴を見るを出す", async ({ page }) => {
    await openTop(page);

    await expect(page.getByRole("link", { name: "札を見る" })).toHaveAttribute("href", "/cards");
    await expect(page.getByRole("link", { name: "履歴を見る" })).toHaveAttribute(
      "href",
      "/history",
    );
    await expect(page.getByRole("link", { name: "ログイン", exact: true })).toHaveCount(0);
  });

  test("固定のボタンが、最後のステップを覆わない", async ({ page }) => {
    await openTop(page);
    await expect(page.getByRole("link", { name: "札を見る" })).toBeVisible();

    await expectLastStepAboveButtons(page);
  });
});

test("鍋のイラストを読み込める", async ({ page }) => {
  await openTop(page);
  const illustration = page.locator('img[src="/top-illustration.svg"]');

  await expect(illustration).toBeVisible();

  expect(
    await page.evaluate(
      "document.querySelector('img[src=\"/top-illustration.svg\"]').naturalWidth",
    ),
  ).toBeGreaterThan(0);
});
