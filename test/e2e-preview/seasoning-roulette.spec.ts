import { type Browser, expect, type Page } from "@playwright/test";
import { uniqueIp } from "../e2e/support/test.ts";
import { test } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

const handSize = 3;

// ルーレットの回転は style プロップ（CSSOM）で設定する。CSP が効くのは preview だけなので、ここで違反しないことを確かめる
async function collectCspViolations(page: Page) {
  await page.addInitScript(`
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.violations.push(event.violatedDirective + " " + event.blockedURI.slice(0, 40));
    });
  `);
}

async function bringCards(page: Page, owner: string) {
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

async function drawFirstCard(page: Page) {
  await page.getByRole("button", { name: "裏向きの札 1" }).click();
  await page.getByRole("button", { name: "この札を引く" }).click();
}

async function joinAsGuest(browser: Browser, inviteUrl: string) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    extraHTTPHeaders: { "cf-connecting-ip": uniqueIp() },
  });
  const page = await context.newPage();
  await collectCspViolations(page);
  await page.goto(inviteUrl);
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("ゲスト花子");
  await page.getByRole("button", { name: "参加する" }).click();
  await expect(page.getByRole("list", { name: "参加者" })).toBeVisible();
  return { context, page };
}

test("同率1位のルーレットと投票結果を、CSP に違反せずに表示できる", async ({ page, browser }) => {
  await collectCspViolations(page);
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("group", { name: "人数" }).getByText("2人").click();
  await page.getByRole("button", { name: "鍋を開く" }).click();
  const invitation = page.getByRole("textbox", { name: "招待URL" });
  await expect(invitation).toBeVisible();
  const guest = await joinAsGuest(browser, await invitation.inputValue());
  await bringCards(page, "奉行");
  await bringCards(guest.page, "花子");
  await page.getByRole("button", { name: "開始" }).click();
  await drawFirstCard(page);
  await drawFirstCard(guest.page);
  await expect(page.getByRole("heading", { name: "味付けを選ぶ" })).toBeVisible();

  await page.getByRole("button", { name: "クソアプリ", exact: true }).click();
  await page.getByRole("button", { name: "この味付けに投票" }).click();
  await guest.page.getByRole("button", { name: "ツール", exact: true }).click();
  await guest.page.getByRole("button", { name: "この味付けに投票" }).click();

  await expect(page.getByText("同率1位のため、ルーレットで決めます")).toBeVisible();
  await expect(page.getByTestId("roulette-wheel")).toBeVisible({ timeout: 5000 });
  const style = await page.getByTestId("roulette-wheel").getAttribute("style");
  await expect(page.getByText(/^味付け：/)).toBeVisible({ timeout: 10_000 });

  expect(style).toMatch(/rotate\(/);
  for (const screen of [page, guest.page]) {
    expect(await screen.evaluate("window.violations")).toEqual([]);
  }
  await guest.context.close();
});
