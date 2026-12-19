import { type Browser, expect, type Page } from "@playwright/test";
import { uniqueIp } from "./test.ts";

const handSize = 3;

export async function openPotAsHost(page: Page, options: { rounds?: number } = {}) {
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("group", { name: "人数" }).getByText("2人").click();
  if (options.rounds !== undefined) {
    await page
      .getByRole("group", { name: "ラウンド数" })
      .getByText(String(options.rounds), { exact: true })
      .click();
  }
  await page.getByRole("button", { name: "鍋を開く" }).click();
  const invitation = page.getByRole("textbox", { name: "招待URL" });
  await expect(invitation).toBeVisible();
  return invitation.inputValue();
}

// 別のコンテキストにするのは、Cookie を共有せず、別の端末の参加者として扱うため
export async function joinAsGuest(browser: Browser, inviteUrl: string, nickname: string) {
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

export async function bringCards(page: Page, owner: string) {
  for (let index = 0; index < handSize; index++) {
    await page.getByRole("button", { name: "札を作る" }).click();
    const dialog = page.getByRole("dialog", { name: "札を作る" });
    await dialog.getByLabel("タイトル").fill(`${owner}の札${index}`);
    await dialog.getByLabel("一言説明").fill("説明");
    await dialog.getByLabel("没になった理由").fill("理由");
    await dialog.getByRole("button", { name: "保存する" }).click();
    await expect(dialog).toBeHidden();
  }
}

export async function drawFirstCard(page: Page) {
  await page.getByRole("button", { name: "裏向きの札 1" }).click();
  await page.getByRole("button", { name: "この札を引く" }).click();
}
