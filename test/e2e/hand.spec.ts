import { type Browser, expect, type Page } from "@playwright/test";
import { test, uniqueIp } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

async function openPotAsHost(page: Page) {
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("button", { name: "鍋を開く" }).click();
  const invitation = page.getByRole("textbox", { name: "招待URL" });
  await expect(invitation).toBeVisible();
  return invitation.inputValue();
}

// 別のコンテキストにするのは、Cookie を共有せず、別の端末の参加者として扱うため
async function joinAsGuest(browser: Browser, inviteUrl: string, nickname: string) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    extraHTTPHeaders: { "cf-connecting-ip": uniqueIp() },
  });
  const page = await context.newPage();
  await page.goto(inviteUrl);
  await page.getByRole("textbox", { name: "ニックネーム" }).fill(nickname);
  await page.getByRole("button", { name: "参加する" }).click();
  await expect(page.getByRole("list", { name: "参加者" })).toBeVisible();
  return { context, page };
}

async function createCard(page: Page, title: string) {
  await page.getByRole("button", { name: "札を作る" }).click();
  const dialog = page.getByRole("dialog", { name: "札を作る" });
  await dialog.getByLabel("タイトル").fill(title);
  await dialog.getByLabel("一言説明").fill(`${title}の説明`);
  await dialog.getByLabel("没になった理由").fill(`${title}の理由`);
  await dialog.getByRole("button", { name: "保存する" }).click();
  await expect(dialog).toBeHidden();
}

const myHand = (page: Page) => page.getByRole("list", { name: "自分の手札" });

test.describe("手札の持ち込み（ゲスト）", () => {
  test("ゲストは札を作って手札に持ち込め、手札置き場から選ぶ入口は出ない", async ({ page }) => {
    await openPotAsHost(page);

    await expect(page.getByRole("button", { name: "手札置き場から選ぶ" })).toHaveCount(0);
    await createCard(page, "ゲストの札");

    await expect(myHand(page)).toContainText("ゲストの札");
    await expect(page.getByText("自分の手札 1 / 3枚")).toBeVisible();
  });

  test("持ち込んだ札の中身は自分にだけ見え、他の参加者には枚数だけが届く", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");

    await createCard(guest.page, "花子だけの札");

    await expect(guest.page.getByText("自分の手札 1 / 3枚")).toBeVisible();
    await expect(page.getByRole("list", { name: "参加者" })).toContainText("1 / 3枚");
    await expect(page.getByText("花子だけの札")).toHaveCount(0);
    await expect(page.getByText("花子だけの札の説明")).toHaveCount(0);
    await guest.context.close();
  });

  test("再読み込みしても、持ち込んだ手札が残る", async ({ page }) => {
    await openPotAsHost(page);
    await createCard(page, "残る札");

    await page.reload();

    await expect(myHand(page)).toContainText("残る札");
  });

  test("手札を編集すると、自分の手札が更新され、再読み込みしても残る", async ({ page }) => {
    await openPotAsHost(page);
    await createCard(page, "直す前");

    await page.getByRole("button", { name: "直す前を編集" }).click();
    const dialog = page.getByRole("dialog", { name: "札を編集" });
    await expect(dialog.getByLabel("タイトル")).toHaveValue("直す前");
    await dialog.getByLabel("タイトル").fill("直した後");
    await dialog.getByRole("button", { name: "保存する" }).click();
    await expect(dialog).toBeHidden();

    await expect(myHand(page)).toContainText("直した後");
    await page.reload();
    await expect(myHand(page)).toContainText("直した後");
    await expect(myHand(page).getByRole("heading", { name: "直す前" })).toHaveCount(0);
  });

  test("手札を外すと、枚数が戻り、他の参加者の画面にも反映される", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    await createCard(guest.page, "外す札");
    await expect(page.getByRole("list", { name: "参加者" })).toContainText("1 / 3枚");

    await guest.page.getByRole("button", { name: "外す札を外す" }).click();

    await expect(guest.page.getByText("自分の手札 0 / 3枚")).toBeVisible();
    await expect(myHand(guest.page)).toHaveCount(0);
    await expect(page.getByRole("list", { name: "参加者" })).not.toContainText("1 / 3枚");
    await guest.context.close();
  });

  test("自分の手札がそろうと、そろっていることが伝わり、札を作れなくなる", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    for (const title of ["一枚目", "二枚目", "三枚目"]) {
      await createCard(guest.page, title);
    }

    await expect(guest.page.getByText("手札がそろっています。")).toBeVisible();
    await expect(guest.page.getByRole("button", { name: "札を作る" })).toBeDisabled();
    await expect(page.getByRole("list", { name: "参加者" })).toContainText("3 / 3枚");
    await guest.context.close();
  });
});
