import { type Browser, expect, type Page } from "@playwright/test";
import { test, uniqueIp } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

const handSize = 3;

async function openPotAsHost(page: Page) {
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("group", { name: "人数" }).getByText("2人").click();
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

test.describe("開始", () => {
  test("奉行が開始すると、全員の画面が、再読み込みなしで札を引く段階に切り替わる", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    await bringCards(page, "奉行");
    await bringCards(guest.page, "花子");
    await expect(page.getByRole("button", { name: "開始" })).toBeEnabled();

    await page.getByRole("button", { name: "開始" }).click();

    for (const screen of [page, guest.page]) {
      await expect(screen.getByText(/ラウンド 1 \/ \d/)).toBeVisible();
      await expect(screen.getByRole("heading", { level: 1, name: "待合" })).toHaveCount(0);
    }
    await guest.context.close();
  });
});

test.describe("札を引く", () => {
  test("札を選んで「この札を引く」で引く。選んでいる間は相手に「選択中」が出て、引くと引き終わりの印が付く", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    await bringCards(page, "奉行");
    await bringCards(guest.page, "花子");
    await page.getByRole("button", { name: "開始" }).click();
    for (const screen of [page, guest.page]) {
      await expect(screen.getByRole("button", { name: /^裏向きの札/ })).toHaveCount(handSize);
      await expect(screen.getByText("0 / 2人が引き終わった")).toBeVisible();
      await expect(screen.getByRole("heading", { name: "裏向きの札から1枚選ぶ" })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "この札を引く" })).toBeDisabled();

    await page.getByRole("button", { name: "裏向きの札 2" }).click();

    await expect(page.getByRole("button", { name: "この札を引く" })).toBeEnabled();
    await expect(guest.page.getByText("選択中")).toBeVisible();
    await page.getByRole("button", { name: "この札を引く" }).click();

    await expect(page.getByText("引きました。ほかの人を待っています。")).toBeVisible();
    await expect(page.getByRole("button", { name: /^裏向きの札/ })).toHaveCount(0);
    await expect(guest.page.getByText("1 / 2人が引き終わった")).toBeVisible();
    await expect(guest.page.getByText("選択中")).toHaveCount(0);
    await expect(
      guest.page.getByRole("list", { name: "参加者" }).getByText("、引き終わった"),
    ).toHaveCount(1);
    await expect(guest.page.getByRole("button", { name: /^裏向きの札/ })).toHaveCount(handSize);

    await guest.page.getByRole("button", { name: "裏向きの札 1" }).click();
    await guest.page.getByRole("button", { name: "この札を引く" }).click();

    for (const screen of [page, guest.page]) {
      await expect(screen.getByRole("heading", { name: "味付けを選ぶ" })).toBeVisible();
      await expect(screen.getByText("0 / 2人が投票した")).toBeVisible();
    }
    await guest.context.close();
  });

  test("幅360pxで、「この札を引く」が固定され、札を覆わず、横スクロールが出ない", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page);
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    await bringCards(page, "奉行");
    await bringCards(guest.page, "花子");
    await page.getByRole("button", { name: "開始" }).click();
    const cards = page.getByRole("button", { name: /^裏向きの札/ });
    await expect(cards).toHaveCount(handSize);

    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");

    const lastCard = await cards.last().boundingBox();
    const action = await page.getByRole("button", { name: "この札を引く" }).boundingBox();
    expect((lastCard?.y ?? 0) + (lastCard?.height ?? 0)).toBeLessThanOrEqual(action?.y ?? 0);
    expect(await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")).toBe(
      true,
    );
    await guest.context.close();
  });
});
