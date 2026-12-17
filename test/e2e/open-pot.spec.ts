import { expect } from "@playwright/test";
import { test, uniqueIp } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

test.describe("未ログインで鍋を開く", () => {
  test("ニックネームを入れて開くと、鍋の部屋に招待URLが出る", async ({ page, baseURL }) => {
    await page.goto("/pots/new");
    await page.getByRole("textbox", { name: "ニックネーム" }).fill("ゲスト太郎");
    await page.getByRole("group", { name: "人数" }).getByText("3人").click();

    await page.getByRole("button", { name: "鍋を開く" }).click();

    await expect(page).toHaveURL(new RegExp(`^${baseURL}/pots/[0-9a-f]{64}$`));
    await expect(page.getByRole("heading", { level: 1, name: "待合" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "招待URL" })).toHaveValue(
      new RegExp(`^${baseURL}/join/[\\w-]{33}$`),
    );
  });

  test("再読み込みしても、ゲストの奉行として招待URLが出る", async ({ page, baseURL }) => {
    await page.goto("/pots/new");
    await page.getByRole("textbox", { name: "ニックネーム" }).fill("ゲスト太郎");
    await page.getByRole("button", { name: "鍋を開く" }).click();
    await expect(page.getByRole("textbox", { name: "招待URL" })).toBeVisible();

    await page.reload();

    await expect(page.getByRole("textbox", { name: "招待URL" })).toHaveValue(
      new RegExp(`^${baseURL}/join/[\\w-]{33}$`),
    );
  });

  test("別のブラウザ（Cookie なし）では、招待URLを表示できない", async ({ page, browser }) => {
    await page.goto("/pots/new");
    await page.getByRole("textbox", { name: "ニックネーム" }).fill("ゲスト太郎");
    await page.getByRole("button", { name: "鍋を開く" }).click();
    await expect(page.getByRole("textbox", { name: "招待URL" })).toBeVisible();
    const other = await browser.newContext({
      extraHTTPHeaders: { "cf-connecting-ip": uniqueIp() },
    });
    const otherPage = await other.newPage();

    await otherPage.goto(page.url());

    await expect(otherPage.getByRole("alert")).toContainText("この鍋を表示できません");
    await other.close();
  });

  test("ニックネームを入れないと、鍋を開かずに理由を出す", async ({ page, baseURL }) => {
    await page.goto("/pots/new");

    await page.getByRole("button", { name: "鍋を開く" }).click();

    await expect(page.getByText("ニックネームを入力してください。")).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/pots/new`);
  });
});
