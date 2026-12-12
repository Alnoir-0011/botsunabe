import { expect, type Page, test } from "@playwright/test";

const githubAuthorizeUrl = "https://github.com/login/oauth/authorize";

// 本物の認可画面を開かないのは、テストから GitHub へ通信しないため
async function openAuthorizePageFromSettings(page: Page) {
  await page.route(`${githubAuthorizeUrl}**`, (route) =>
    route.fulfill({ body: "認可画面の代わり" }),
  );
  await page.goto("/settings");
  await page.getByRole("button", { name: "GitHub でログイン" }).click();
  await page.waitForURL(`${githubAuthorizeUrl}**`);
  return new URL(page.url());
}

function toastRegion(page: Page) {
  return page.getByRole("region", { name: "通知" });
}

test("画面を移動しても、トーストが残る", async ({ page, baseURL }) => {
  const url = await openAuthorizePageFromSettings(page);
  const state = url.searchParams.get("state") ?? "";

  await page.goto(`/api/auth/callback/github?error=access_denied&state=${state}`);

  await expect(page).toHaveURL(`${baseURL}/settings`);
  await expect(toastRegion(page)).toContainText("ログインできませんでした");

  await page.getByRole("link", { name: "手札置き場へ" }).click();

  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(page.getByRole("heading", { level: 1, name: "手札置き場" })).toBeVisible();
  await expect(toastRegion(page)).toContainText("ログインできませんでした");
});

test("キーボードだけで、トーストを閉じられる", async ({ page }) => {
  await page.goto("/?error=state_mismatch");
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
  await page.goto("/?error=state_mismatch");
  const toast = toastRegion(page).locator('[role="alertdialog"]');
  await expect(toast).toBeVisible();

  const duration = await page.evaluate(
    `getComputedStyle(document.querySelector('[role="alertdialog"]')).transitionDuration`,
  );

  expect(duration).toBe("0s");
});

test("動きを減らさない設定のときは、トーストの出入りに時間をかける", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?error=state_mismatch");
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
  await page.goto("/?login=success");

  // URL が変わるのはセッションの確認が済んだあとなので、そのあとに確かめないと、出ないことの確認が空振りする
  await expect(page).toHaveURL(`${baseURL}/`);
  expect(new URL(page.url()).searchParams.has("login")).toBe(false);
  await expect(toastRegion(page).getByText("ログインしました")).toHaveCount(0);
});

test("未ログインで welcome と login=success を開くと、トーストは出ず、URL から login だけが消える", async ({
  page,
  baseURL,
}) => {
  await page.goto("/settings?welcome=true&login=success");

  await expect(page).toHaveURL(`${baseURL}/settings?welcome=true`);
  await expect(page.getByText("設定を変えるには、ログインしてください。")).toBeVisible();
  await expect(toastRegion(page).getByText("ログインしました")).toHaveCount(0);
});

test.describe("幅360px", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test("トーストの表示中も、横スクロールが出ない", async ({ page }) => {
    await page.goto("/?error=state_mismatch");
    await expect(toastRegion(page)).toContainText("ログインできませんでした");
    await page.evaluate("document.fonts.ready.then(() => true)");

    const scrollWidth = await page.evaluate("document.documentElement.scrollWidth");

    expect(scrollWidth).toBeLessThanOrEqual(360);
  });

  test("トーストの領域が、画面の内側に収まる", async ({ page }) => {
    await page.goto("/?error=state_mismatch");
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
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
  await page.evaluate("document.fonts.ready.then(() => true)");
}

async function failToLogOut(page: Page) {
  await page.getByRole("button", { name: "ログアウト" }).click();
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

  test("ログアウトのボタンが、画面の内側に見えて、押せる", async ({ page }) => {
    await openAsLoggedInUserWithFailingSignOut(page);

    const button = page.getByRole("button", { name: "ログアウト" });
    const box = await button.boundingBox();

    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  });
});
