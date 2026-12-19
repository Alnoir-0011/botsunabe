import { expect } from "@playwright/test";
import { bringCards, drawFirstCard, joinAsGuest, openPotAsHost } from "./support/pot.ts";
import { test } from "./support/test.ts";

test.use({ viewport: { width: 360, height: 640 } });

test.describe("ラウンドの進行と結果", () => {
  test("最終ラウンドの実食から、奉行が結果へ進めると、全員に完成品一覧が出て、それぞれがトップへ離れられる", async ({
    page,
    browser,
  }) => {
    const inviteUrl = await openPotAsHost(page, { rounds: 1 });
    const guest = await joinAsGuest(browser, inviteUrl, "ゲスト花子");
    await bringCards(page, "奉行");
    await bringCards(guest.page, "花子");
    await page.getByRole("button", { name: "開始" }).click();
    await drawFirstCard(page);
    await drawFirstCard(guest.page);
    for (const screen of [page, guest.page]) {
      await screen.getByRole("button", { name: "子ども向け", exact: true }).click();
      await screen.getByRole("button", { name: "この味付けに投票" }).click();
    }
    for (const screen of [page, guest.page]) {
      await expect(screen.getByRole("region", { name: "今回の一品" })).toContainText(
        "寝落ち会議室",
        { timeout: 15_000 },
      );
    }
    await expect(guest.page.getByRole("button", { name: "結果を見る" })).toHaveCount(0);

    await page.getByRole("button", { name: "結果を見る" }).click();

    for (const screen of [page, guest.page]) {
      await expect(screen.getByRole("heading", { level: 2, name: "完成品一覧" })).toBeVisible();
      await expect(screen.getByRole("list", { name: "全ラウンドの一品" })).toContainText(
        "寝落ち会議室",
      );
      await expect(screen.getByText("全員がこの画面を離れると、鍋は閉じます。")).toBeVisible();
    }
    await expect(page.getByRole("region", { name: "使われたあなたの札" })).toContainText(
      "奉行の札",
    );
    await expect(guest.page.getByRole("region", { name: "使われたあなたの札" })).toContainText(
      "花子の札",
    );
    await expect(guest.page.getByRole("link", { name: "履歴" })).toHaveCount(0);

    await guest.page.getByRole("link", { name: "トップへ" }).click();

    await expect(guest.page).toHaveURL("/");
    await expect(page.getByRole("heading", { level: 2, name: "完成品一覧" })).toBeVisible();
    await page.getByRole("link", { name: "トップへ" }).click();
    await expect(page).toHaveURL("/");
    await guest.context.close();
  });
});
