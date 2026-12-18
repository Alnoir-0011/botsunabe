import { type Browser, expect, type Page } from "@playwright/test";
import { E2E_OPENAI_STUB_PORT } from "../../scripts/e2e-openai-stub.ts";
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

async function drawFirstCard(page: Page) {
  await page.getByRole("button", { name: "裏向きの札 1" }).click();
  await page.getByRole("button", { name: "この札を引く" }).click();
}

// 全員が引き終わって、味付けの投票になった2人の鍋
async function drawnPot(page: Page, browser: Browser) {
  const inviteUrl = await openPotAsHost(page);
  const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
  await bringCards(page, "奉行");
  await bringCards(guest.page, "花子");
  await page.getByRole("button", { name: "開始" }).click();
  await drawFirstCard(page);
  await drawFirstCard(guest.page);
  for (const screen of [page, guest.page]) {
    await expect(screen.getByRole("heading", { name: "味付けを選ぶ" })).toBeVisible();
  }
  return guest;
}

// 決まった味付けは、煮込み中の画面（S-06）の「味付け：…」に出る
const decidedSeasoning = (page: Page) => page.getByText(/^味付け：/);

const openAiStubUrl = `http://localhost:${E2E_OPENAI_STUB_PORT}/__calls`;

async function vote(page: Page, seasoning: string) {
  await page.getByRole("button", { name: seasoning, exact: true }).click();
  await page.getByRole("button", { name: "この味付けに投票" }).click();
}

test.describe("味付けの投票", () => {
  test("投票すると、相手の画面に投票済みの印と人数が出て、自分には待っていると出る。味付けの名前は相手に出ない", async ({
    page,
    browser,
  }) => {
    const guest = await drawnPot(page, browser);
    await expect(page.getByRole("button", { name: "この味付けに投票" })).toBeDisabled();

    await vote(page, "子ども向け");

    await expect(page.getByText("投票しました。ほかの人を待っています。")).toBeVisible();
    await expect(guest.page.getByText("1 / 2人が投票した")).toBeVisible();
    await expect(
      guest.page.getByRole("list", { name: "参加者" }).getByText("、投票した"),
    ).toHaveCount(1);
    await expect(guest.page.getByRole("list", { name: "味付け" })).toBeVisible();
    await expect(guest.page.getByText("味付けが決まりました")).toHaveCount(0);
    await guest.context.close();
  });

  test("同じ味付けに投票すると、ルーレットなしで、その味付けに決まり、全員が煮込み中になる", async ({
    page,
    browser,
    request,
  }) => {
    const guest = await drawnPot(page, browser);

    await vote(page, "子ども向け");
    await vote(guest.page, "子ども向け");

    for (const screen of [page, guest.page]) {
      await expect(decidedSeasoning(screen)).toHaveText("味付け：子ども向け");
      await expect(screen.getByRole("status")).toHaveText("煮込み中…");
      await expect(screen.getByTestId("roulette-wheel")).toHaveCount(0);
      await expect(screen.getByText(/ルーレットで決まりました/)).toHaveCount(0);
    }
    // Worker が、OpenAI の代わりのスタブを呼び、生成と Moderation まで進んだことを確かめる
    await expect
      .poll(async () => (await (await request.get(openAiStubUrl)).json()).moderations, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    // 一品ができると、全員が実食になる。割り当ては出ず、使われた札は持ち主本人の画面にだけ、自分の札が出る
    for (const screen of [page, guest.page]) {
      const dish = screen.getByRole("region", { name: "今回の一品" });
      await expect(dish).toContainText("寝落ち会議室", { timeout: 10_000 });
      await expect(dish).toContainText("一番偉い人の画面から先に暗くなる");
      await expect(screen.getByText("煮込み上がりました")).toBeVisible();
      await expect(screen.getByText("煮込み中…")).toHaveCount(0);
      await expect(screen.getByText(/割り当て/)).toHaveCount(0);
      await expect(screen.getByText("札1の使い方")).toHaveCount(0);
    }
    await expect(page.getByRole("button", { name: "次のラウンドへ" })).toBeDisabled();
    await expect(guest.page.getByRole("button", { name: "次のラウンドへ" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "使われたあなたの札" })).toContainText(
      "奉行の札",
    );
    await expect(guest.page.getByRole("region", { name: "使われたあなたの札" })).toContainText(
      "花子の札",
    );
    await guest.context.close();
  });

  test("同率1位なら、投票結果とルーレットで決める旨を見せてから、ルーレットが回り、全員が同じ味付けに決まる。再読み込みでは回らない", async ({
    page,
    browser,
  }) => {
    const guest = await drawnPot(page, browser);

    await vote(page, "クソアプリ");
    await vote(guest.page, "ツール");

    for (const screen of [page, guest.page]) {
      await expect(screen.getByText("同率1位のため、ルーレットで決めます")).toBeVisible();
      const results = screen.getByRole("list", { name: "投票結果" });
      await expect(results).toContainText("クソアプリ同率1位1票");
      await expect(results).toContainText("ツール同率1位1票");
      await expect(results).toContainText("子ども向け0票");
      await expect(screen.getByTestId("roulette-wheel")).toHaveCount(0);
    }
    for (const screen of [page, guest.page]) {
      await expect(screen.getByTestId("roulette-wheel")).toBeVisible({ timeout: 5000 });
      await expect(screen.getByText("ルーレットで決めています…")).toBeVisible();
    }
    for (const screen of [page, guest.page]) {
      await expect(decidedSeasoning(screen)).toBeVisible({ timeout: 10_000 });
      await expect(screen.getByTestId("roulette-wheel")).toHaveCount(0);
    }
    const result = await decidedSeasoning(page).textContent();
    expect(["味付け：クソアプリ", "味付け：ツール"]).toContain(result);
    await expect(decidedSeasoning(guest.page)).toHaveText(result ?? "");

    await page.reload();

    await expect(decidedSeasoning(page)).toHaveText(result ?? "");
    await expect(page.getByTestId("roulette-wheel")).toHaveCount(0);
    await guest.context.close();
  });

  test("幅360pxで、「この味付けに投票」が固定され、味付けを覆わず、横スクロールが出ない", async ({
    page,
    browser,
  }) => {
    const guest = await drawnPot(page, browser);
    const options = page.getByRole("list", { name: "味付け" }).getByRole("button");

    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");

    const last = await options.last().boundingBox();
    const action = await page.getByRole("button", { name: "この味付けに投票" }).boundingBox();
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(action?.y ?? 0);
    expect(await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")).toBe(
      true,
    );
    await guest.context.close();
  });
});
