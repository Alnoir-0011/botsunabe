import { type Browser, expect, type Page, type WebSocketRoute } from "@playwright/test";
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

const memberNames = (page: Page) =>
  page.getByRole("list", { name: "参加者" }).getByRole("listitem");

test.describe("待合のリアルタイム表示", () => {
  test("ゲストが参加すると、奉行の画面に、再読み込みなしで反映される", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    await expect(memberNames(page)).toHaveCount(1);

    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");

    await expect(memberNames(page)).toHaveCount(2);
    await expect(memberNames(page).filter({ hasText: "ゲスト花子" })).toHaveCount(1);
    await expect(page.getByText("2 / 4人")).toBeVisible();
    await guest.context.close();
  });

  test("参加者は、先にいた人と自分を、それぞれの視点で見る", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page);

    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");

    await expect(memberNames(guest.page).nth(0)).toContainText("奉行太郎（奉行）");
    await expect(memberNames(guest.page).nth(1)).toContainText("あなた");
    await expect(memberNames(page).nth(1)).toContainText("あなた（奉行）");
    await guest.context.close();
  });

  test("開始のボタンは、奉行にだけ出る", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page);

    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");

    await expect(page.getByRole("button", { name: "開始" })).toBeDisabled();
    await expect(guest.page.getByRole("button", { name: "開始" })).toHaveCount(0);
    await guest.context.close();
  });

  test("再読み込みしても、同じ参加者として、同じ状態に戻る", async ({ page, browser }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");

    await guest.page.reload();

    await expect(memberNames(guest.page)).toHaveCount(2);
    await expect(memberNames(guest.page).nth(1)).toContainText("あなた");
    await guest.context.close();
  });

  test("接続が切れても、自動でつなぎ直し、切れている間の参加も反映される", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const first = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    const routes: WebSocketRoute[] = [];
    await first.page.routeWebSocket(/\/ws$/, (route) => {
      route.connectToServer();
      routes.push(route);
    });
    await first.page.reload();
    await expect(memberNames(first.page)).toHaveCount(2);
    expect(routes).toHaveLength(1);

    await routes[0]?.close();
    const second = await joinAsGuest(browser, inviteUrl, "ゲスト次郎");

    await expect(memberNames(first.page)).toHaveCount(3, { timeout: 10_000 });
    expect(routes).toHaveLength(2);
    await first.context.close();
    await second.context.close();
  });

  test("他のサイトの Origin では、WebSocket に接続できない", async ({ page, request }) => {
    await openPotAsHost(page);
    const potId = new URL(page.url()).pathname.split("/").pop();

    const response = await request.get(`/api/pots/${potId}/ws`, {
      headers: {
        Upgrade: "websocket",
        Connection: "Upgrade",
        Origin: "http://evil.example.com",
        "cf-connecting-ip": uniqueIp(),
      },
    });

    expect(response.status()).toBe(403);
  });
});
