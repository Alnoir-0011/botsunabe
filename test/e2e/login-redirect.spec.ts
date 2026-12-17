import { expect, type Page } from "@playwright/test";
import { topHeadingName } from "../support/client/topScreen.ts";
import { stubLoggedInSession, stubSessionCheckFailure } from "./support/stubSession.ts";
import { test } from "./support/test.ts";

const loginHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "ログイン" });

test.describe("未ログイン", () => {
  for (const path of ["/cards", "/settings", "/history", "/history/example"]) {
    test(`${path} を開くと、ログイン画面へ移り、戻り先に元のパスを持つ`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(path);

      await expect(loginHeading(page)).toBeVisible();
      await expect(page).toHaveURL(`${baseURL}/login?returnTo=${encodeURIComponent(path)}`);
    });
  }

  test("検索とハッシュも、戻り先に残る", async ({ page, baseURL }) => {
    await page.goto("/history/example?x=1#top");

    await expect(loginHeading(page)).toBeVisible();
    await expect(page).toHaveURL(
      `${baseURL}/login?returnTo=${encodeURIComponent("/history/example?x=1#top")}`,
    );
  });

  for (const path of ["/join/example", "/pots/new", "/pots/example", "/pots/example/register"]) {
    test(`${path} は、ログイン画面へ移らない`, async ({ page, baseURL }) => {
      await page.goto(path);

      await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("ログイン");
      await expect(page).toHaveURL(`${baseURL}${path}`);
    });
  }

  test("不正な戻り先は、無視してログイン画面を出す", async ({ page }) => {
    await page.goto("/login?returnTo=%2F%2Fevil.example");

    await expect(loginHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "GitHub でログイン" })).toBeVisible();
  });
});

test.describe("ログイン中", () => {
  test("保護対象の画面が表示される", async ({ page, baseURL }) => {
    await stubLoggedInSession(page);

    await page.goto("/settings");

    await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/settings`);
  });

  test("ログイン画面を開くと、戻り先へ移る", async ({ page, baseURL }) => {
    await stubLoggedInSession(page);

    await page.goto("/login?returnTo=%2Fhistory%2Fexample%3Fx%3D1");

    await expect(page.getByRole("heading", { level: 1, name: "鍋の記録" })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/history/example?x=1`);
  });

  test("ログイン画面を戻り先なしで開くと、トップへ移る", async ({ page, baseURL }) => {
    await stubLoggedInSession(page);

    await page.goto("/login");

    await expect(page.getByRole("heading", { level: 1, name: topHeadingName })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/`);
  });

  test("不正な戻り先は、外部へ移らずトップへ移る", async ({ page, baseURL }) => {
    await stubLoggedInSession(page);

    await page.goto("/login?returnTo=%2F%2Fevil.example");

    await expect(page.getByRole("heading", { level: 1, name: topHeadingName })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/`);
  });
});

test.describe("ログイン状態を確認できない", () => {
  test("保護対象の画面では、ログイン画面へ移さず、再試行を出す", async ({ page, baseURL }) => {
    await stubSessionCheckFailure(page);

    await page.goto("/settings");

    await expect(page.getByRole("alert")).toContainText("ログイン状態を確認できませんでした。");
    await expect(page.getByRole("button", { name: "もう一度確認する" })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/settings`);
  });

  test("ログイン画面は、ログインのボタンを出す", async ({ page }) => {
    await stubSessionCheckFailure(page);

    await page.goto("/login");

    await expect(loginHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "GitHub でログイン" })).toBeVisible();
  });
});
