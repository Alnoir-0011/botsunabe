import { type Browser, expect, type Page } from "@playwright/test";
import { test, uniqueIp } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

async function openPotAsHost(page: Page, capacity: string) {
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("group", { name: "人数" }).getByText(capacity).click();
  await page.getByRole("button", { name: "鍋を開く" }).click();
  const invitation = page.getByRole("textbox", { name: "招待URL" });
  await expect(invitation).toBeVisible();
  return invitation.inputValue();
}

// 別のコンテキストにするのは、Cookie を共有せず、別の端末の参加者として扱うため
async function newGuestPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    extraHTTPHeaders: { "cf-connecting-ip": uniqueIp() },
  });
  return { context, page: await context.newPage() };
}

async function joinAsGuest(page: Page, inviteUrl: string, nickname: string) {
  await page.goto(inviteUrl);
  await page.getByRole("textbox", { name: "ニックネーム" }).fill(nickname);
  await page.getByRole("button", { name: "参加する" }).click();
}

test.describe("招待URLから参加する", () => {
  test("ゲストは、ニックネームだけで参加し、鍋の部屋へ移る", async ({ page, browser, baseURL }) => {
    const inviteUrl = await openPotAsHost(page, "3人");
    const guest = await newGuestPage(browser);

    await guest.page.goto(inviteUrl);
    await expect(guest.page.getByText("奉行太郎の鍋に招待されています。（1/3人）")).toBeVisible();
    await guest.page.getByRole("textbox", { name: "ニックネーム" }).fill("ゲスト花子");
    await guest.page.getByRole("button", { name: "参加する" }).click();

    await expect(guest.page).toHaveURL(new RegExp(`^${baseURL}/pots/[0-9a-f]{64}$`));
    await expect(guest.page.getByRole("listitem").filter({ hasText: "あなた" })).toBeVisible();
    await expect(guest.page.getByRole("textbox", { name: "招待URL" })).toHaveCount(0);
    await guest.context.close();
  });

  test("参加したあと再読み込みしても、同じ参加者として部屋に戻る", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page, "3人");
    const guest = await newGuestPage(browser);
    await joinAsGuest(guest.page, inviteUrl, "ゲスト花子");
    await expect(guest.page.getByRole("listitem").filter({ hasText: "あなた" })).toBeVisible();

    await guest.page.reload();

    await expect(guest.page.getByRole("listitem").filter({ hasText: "あなた" })).toBeVisible();
    await guest.context.close();
  });

  test("参加済みのゲストが招待URLを開き直すと、参加せず「部屋に戻る」が出る", async ({
    page,
    browser,
    baseURL,
  }) => {
    const inviteUrl = await openPotAsHost(page, "3人");
    const guest = await newGuestPage(browser);
    await joinAsGuest(guest.page, inviteUrl, "ゲスト花子");
    await expect(guest.page.getByRole("listitem").filter({ hasText: "あなた" })).toBeVisible();

    await guest.page.goto(inviteUrl);

    await expect(guest.page.getByText("奉行太郎の鍋に招待されています。（2/3人）")).toBeVisible();
    await expect(guest.page.getByRole("button", { name: "参加する" })).toHaveCount(0);
    await guest.page.getByRole("link", { name: "部屋に戻る" }).click();
    await expect(guest.page).toHaveURL(new RegExp(`^${baseURL}/pots/[0-9a-f]{64}$`));
    await guest.context.close();
  });

  test("奉行本人が招待URLを開いても、「部屋に戻る」が出る", async ({ page }) => {
    const inviteUrl = await openPotAsHost(page, "3人");

    await page.goto(inviteUrl);

    await expect(page.getByRole("link", { name: "部屋に戻る" })).toBeVisible();
    await expect(page.getByRole("button", { name: "参加する" })).toHaveCount(0);
  });

  test("定員を超える参加者には、満員と伝え、参加させない", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page, "2人");
    const first = await newGuestPage(browser);
    await joinAsGuest(first.page, inviteUrl, "ゲスト花子");
    await expect(first.page.getByRole("listitem").filter({ hasText: "あなた" })).toBeVisible();
    const second = await newGuestPage(browser);

    await second.page.goto(inviteUrl);

    await expect(second.page.getByText("この鍋は、人数がいっぱいです。")).toBeVisible();
    await expect(second.page.getByRole("button", { name: "参加する" })).toHaveCount(0);
    await first.context.close();
    await second.context.close();
  });

  test("ニックネームを入れないと、参加せずに理由を出す", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page, "3人");
    const guest = await newGuestPage(browser);

    await guest.page.goto(inviteUrl);
    await guest.page.getByRole("button", { name: "参加する" }).click();

    await expect(guest.page.getByText("ニックネームを入力してください。")).toBeVisible();
    await expect(guest.page).toHaveURL(inviteUrl);
    await guest.context.close();
  });

  test("存在しない招待URLは、使えないと伝える", async ({ page }) => {
    await page.goto("/join/0123456789abcdefghijklmnopqrstuvw");

    await expect(page.getByRole("alert")).toContainText("この招待URLは使えません。");
  });

  test("ログインして参加するための選択肢が、ゲストの入力欄の下に出る", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page, "3人");
    const guest = await newGuestPage(browser);

    await guest.page.goto(inviteUrl);

    await expect(guest.page.getByRole("button", { name: "GitHub でログイン" })).toBeVisible();
    await expect(guest.page.getByRole("button", { name: "Google でログイン" })).toBeVisible();
    await guest.context.close();
  });
});
