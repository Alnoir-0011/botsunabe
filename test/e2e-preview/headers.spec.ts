import { expect, type Page } from "@playwright/test";
import { test } from "./support/test.ts";

const securityHeaders = {
  "content-security-policy":
    "default-src 'self'; script-src 'self' https://www.googletagmanager.com; connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com; img-src 'self' https://www.googletagmanager.com https://*.google-analytics.com; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

async function collectCspViolations(page: Page) {
  await page.addInitScript(`
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.violations.push(event.violatedDirective + " " + event.blockedURI.slice(0, 40));
    });
  `);
}

for (const path of ["/", "/pots/example", "/join/example"]) {
  test(`${path} の HTML にセキュリティヘッダーが付く`, async ({ request }) => {
    const response = await request.get(path);

    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
    expect(response.headers()).toMatchObject(securityHeaders);
  });
}

test("画面の JavaScript にもセキュリティヘッダーが付く", async ({ request }) => {
  const html = await (await request.get("/")).text();
  const [, script = ""] = html.match(/<script[^>]* src="([^"]+)"/) ?? [];

  const response = await request.get(script);

  expect(response.headers()["content-type"]).toContain("javascript");
  expect(response.headers()).toMatchObject(securityHeaders);
});

test("すべてのフォントとロゴを、CSP に違反せず読み込める", async ({ page }) => {
  await collectCspViolations(page);
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1, name: "ログイン" })).toBeVisible();

  const families = await page.evaluate(`
    Promise.all(Array.from(document.fonts, (face) => face.load().catch(() => face)))
      .then((faces) => [...new Set(faces.map((face) =>
        face.family.replaceAll('"', "") + " " + face.weight + " " + face.status))])
  `);

  await expect(page.locator('img[src="/github-mark.svg"]')).toHaveJSProperty("naturalWidth", 98);
  await expect(page.locator('img[src="/google-g.png"]')).toHaveJSProperty("naturalWidth", 80);
  expect(await page.evaluate("window.violations")).toEqual([]);
  expect(families).toEqual([
    "Dela Gothic One 400 loaded",
    "Zen Kaku Gothic New 400 loaded",
    "Zen Kaku Gothic New 700 loaded",
    "Google Sans 500 loaded",
  ]);
});

test("トーストを表示しても、CSP に違反せず、画面の右上に固定で表示される", async ({ page }) => {
  await collectCspViolations(page);
  await page.goto("/login?error=state_mismatch");
  const region = page.getByRole("region", { name: "通知" });

  await expect(region.getByText("ログインできませんでした")).toBeVisible();

  const position = await page.evaluate(
    `getComputedStyle(document.querySelector('[aria-label="通知"]')).position`,
  );
  const box = await region.boundingBox();
  const viewportWidth = page.viewportSize()?.width ?? 0;
  const viewportHeight = page.viewportSize()?.height ?? 0;
  expect(await page.evaluate("window.violations")).toEqual([]);
  expect(position).toBe("fixed");
  expect(box?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(viewportHeight / 4);
  expect(viewportWidth - ((box?.x ?? 0) + (box?.width ?? 0))).toBeLessThanOrEqual(32);
  expect(box?.x ?? 0).toBeGreaterThan(viewportWidth / 2);
});

test("API をブラウザで直接開くと、画面ではなく API が応答する", async ({ page }) => {
  const response = await page.goto("/api/health");

  expect(await response?.json()).toEqual({ ok: true });
});

// 本物のログインを経由しないのは、OAuth の認可画面へ通信せずに、ログイン中の画面を作るため。
// test/e2e/toast.spec.ts と別の設定・別のディレクトリなので、import せずに必要な分だけ写している
async function mockLoggedInSession(page: Page) {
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
          name: "テストユーザー",
          email: "e2e-user@example.com",
          emailVerified: true,
          image: null,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

test("成功のトーストを表示しても、CSP に違反しない", async ({ page }) => {
  await collectCspViolations(page);
  await mockLoggedInSession(page);
  await page.goto("/?login=success");
  const region = page.getByRole("region", { name: "通知" });

  await expect(region.getByText("ログインしました。")).toBeVisible();

  expect(await page.evaluate("window.violations")).toEqual([]);
});

test("成功のトーストが自動で消えたあとも、CSP に違反しない", async ({ page }) => {
  // 時計を進めるのは、6秒の自動で消える時間を実時間で待たないため
  await page.clock.install();
  await collectCspViolations(page);
  await mockLoggedInSession(page);
  await page.goto("/?login=success");
  const region = page.getByRole("region", { name: "通知" });
  await expect(region.getByText("ログインしました。")).toBeVisible();

  await page.clock.runFor(7000);

  await expect(region.getByText("ログインしました。")).toBeHidden();
  expect(await page.evaluate("window.violations")).toEqual([]);
});

test("札のモーダルを開いても、CSP に違反せず、幅360px の画面に収まる", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await collectCspViolations(page);
  await mockLoggedInSession(page);
  await page.route(/\/api\/cards/, (route) =>
    route.fulfill({
      json: {
        cards: [{ id: "card-1", title: "没鍋", description: "煮込む", reason: "時間がなかった" }],
        nextCursor: null,
      },
    }),
  );
  await page.goto("/cards");

  await page.getByRole("button", { name: "没鍋を編集" }).click();

  const dialog = page.getByRole("dialog", { name: "札を編集" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  expect(await page.evaluate("window.violations")).toEqual([]);
});

test("手札置き場の鍋のイラストを、CSP に違反せず読み込める", async ({ page }) => {
  await collectCspViolations(page);
  await mockLoggedInSession(page);
  await page.route(/\/api\/cards/, (route) =>
    route.fulfill({ json: { cards: [], nextCursor: null, total: 0 } }),
  );
  await page.goto("/cards");

  await expect(page.locator('img[src="/pot.svg"]')).toBeVisible();

  expect(
    await page.evaluate("document.querySelector('img[src=\"/pot.svg\"]').naturalWidth"),
  ).toBeGreaterThan(0);
  expect(await page.evaluate("window.violations")).toEqual([]);
});

test("トップの鍋のイラストを、CSP に違反せず読み込める", async ({ page }) => {
  await collectCspViolations(page);
  await page.goto("/");

  await expect(page.locator('img[src="/top-illustration.svg"]')).toBeVisible();

  expect(
    await page.evaluate(
      "document.querySelector('img[src=\"/top-illustration.svg\"]').naturalWidth",
    ),
  ).toBeGreaterThan(0);
  expect(await page.evaluate("window.violations")).toEqual([]);
});

test("待合で WebSocket に接続しても、CSP に違反しない", async ({ page }) => {
  await collectCspViolations(page);
  await page.goto("/pots/new");
  await page.getByRole("textbox", { name: "ニックネーム" }).fill("奉行太郎");
  await page.getByRole("button", { name: "鍋を開く" }).click();

  // 参加者の一覧は、WebSocket で受け取った状態から描かれる。接続が CSP に止められると出ない
  await expect(page.getByRole("list", { name: "参加者" })).toBeVisible();

  expect(await page.evaluate("window.violations")).toEqual([]);
});
