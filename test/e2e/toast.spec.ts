import { expect, type Page } from "@playwright/test";
import { test } from "./support/test.ts";

function toastRegion(page: Page) {
  return page.getByRole("region", { name: "通知" });
}

test("キーボードだけで、トーストを閉じられる", async ({ page }) => {
  await page.goto("/login?error=state_mismatch");
  const region = toastRegion(page);
  await expect(region).toContainText("ログインできませんでした");

  await page.keyboard.press("F6");
  await expect(region).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(region.getByRole("alertdialog")).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(region.getByRole("button", { name: "閉じる" })).toBeFocused();

  await page.keyboard.press("Enter");

  await expect(region.getByText("ログインできませんでした")).toHaveCount(0);
});

test("動きを減らす設定のときは、トーストの出入りに時間をかけない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login?error=state_mismatch");
  const toast = toastRegion(page).locator('[role="alertdialog"]');
  await expect(toast).toBeVisible();

  const duration = await page.evaluate(
    `getComputedStyle(document.querySelector('[role="alertdialog"]')).transitionDuration`,
  );

  expect(duration).toBe("0s");
});

test("動きを減らさない設定のときは、トーストの出入りに時間をかける", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/login?error=state_mismatch");
  const toast = toastRegion(page).locator('[role="alertdialog"]');
  await expect(toast).toBeVisible();

  const duration = await page.evaluate(
    `getComputedStyle(document.querySelector('[role="alertdialog"]')).transitionDuration`,
  );

  expect(duration).toBe("0.2s");
});

test("未ログインで login=success の目印つきの URL を開いても、トーストは出ず、URL から login が消える", async ({
  page,
  baseURL,
}) => {
  await page.goto("/login?login=success");

  // URL が変わるのはセッションの確認が済んだあとなので、そのあとに確かめないと、出ないことの確認が空振りする
  await expect(page).toHaveURL(`${baseURL}/login`);
  expect(new URL(page.url()).searchParams.has("login")).toBe(false);
  await expect(toastRegion(page).getByText("ログインしました")).toHaveCount(0);
});

test("未ログインで welcome と login=success を開くと、トーストは出ず、URL から login だけが消える", async ({
  page,
  baseURL,
}) => {
  await page.goto("/join/example?welcome=true&login=success");

  await expect(page).toHaveURL(`${baseURL}/join/example?welcome=true`);
  await expect(toastRegion(page).getByText("ログインしました")).toHaveCount(0);
});

test.describe("幅360px", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test("トーストの表示中も、横スクロールが出ない", async ({ page }) => {
    await page.goto("/login?error=state_mismatch");
    await expect(toastRegion(page)).toContainText("ログインできませんでした");
    await page.evaluate("document.fonts.ready.then(() => true)");

    const scrollWidth = await page.evaluate("document.documentElement.scrollWidth");

    expect(scrollWidth).toBeLessThanOrEqual(360);
  });

  test("トーストの領域が、画面の内側に収まる", async ({ page }) => {
    await page.goto("/login?error=state_mismatch");
    const region = toastRegion(page);
    await expect(region).toContainText("ログインできませんでした");

    const box = await region.boundingBox();

    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  });
});

const longUserName = "あ".repeat(20);

// 本物のログインを経由しないのは、OAuth の認可画面へ通信せずに、ログイン中の画面を作るため
async function openAsLoggedInUserWithFailingSignOut(page: Page) {
  const now = new Date().toISOString();
  await page.route(/\/api\/auth\/get-session/, (route) =>
    route.fulfill({
      json: {
        session: {
          id: "e2e-session-id",
          token: "e2e-session-token",
          userId: "e2e-user-id",
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: now,
          updatedAt: now,
          ipAddress: null,
          userAgent: null,
        },
        user: {
          id: "e2e-user-id",
          name: longUserName,
          email: "e2e-user@example.com",
          emailVerified: true,
          image: null,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(/\/api\/auth\/sign-out/, (route) =>
    route.fulfill({ status: 500, json: { error: "Internal Server Error" } }),
  );
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/");
  await expect(userMenuTrigger(page)).toBeVisible();
  await page.evaluate("document.fonts.ready.then(() => true)");
}

function userMenuTrigger(page: Page) {
  return page.getByRole("banner").getByRole("button");
}

async function failToLogOut(page: Page) {
  await userMenuTrigger(page).click();
  await page.getByRole("menuitem", { name: "ログアウト" }).click();
  await expect(toastRegion(page)).toContainText("ログアウトできませんでした");
}

test.describe("幅360px で、ログイン中の表示名が長い", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test("ヘッダーは1行のままである", async ({ page }) => {
    await openAsLoggedInUserWithFailingSignOut(page);

    const header = await page.locator("header").boundingBox();

    expect(header?.height).toBeLessThan(60);
  });

  test("ログアウトの失敗のトーストが、ヘッダーに重ならない", async ({ page }) => {
    await openAsLoggedInUserWithFailingSignOut(page);
    await failToLogOut(page);

    const header = await page.locator("header").boundingBox();
    const region = await toastRegion(page).boundingBox();

    expect(region?.y).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
  });

  test("横スクロールが出ない", async ({ page }) => {
    await openAsLoggedInUserWithFailingSignOut(page);
    await failToLogOut(page);

    const scrollWidth = await page.evaluate("document.documentElement.scrollWidth");

    expect(scrollWidth).toBeLessThanOrEqual(360);
  });

  test("ユーザーメニューのトリガーと、開いたメニューの「ログアウト」が、画面の内側に見えて、押せる", async ({
    page,
  }) => {
    await openAsLoggedInUserWithFailingSignOut(page);
    const trigger = userMenuTrigger(page);
    const triggerBox = await trigger.boundingBox();

    await trigger.click();
    const item = page.getByRole("menuitem", { name: "ログアウト" });
    const itemBox = await item.boundingBox();

    await expect(trigger).toBeEnabled();
    await expect(item).toBeVisible();
    await expect(item).toBeEnabled();
    for (const box of [triggerBox, itemBox]) {
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    }
  });
});
