import { expect, type Page } from "@playwright/test";
import { test } from "./support/test.ts";

const origin = "http://localhost:4174";

async function collectCspViolations(page: Page) {
  await page.addInitScript(`
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.violations.push(event.violatedDirective + " " + event.blockedURI.slice(0, 80));
    });
  `);
}

function metaContent(page: Page, selector: string) {
  return page.locator(`head meta${selector}`).getAttribute("content");
}

test.describe("メタデータとアイコン", () => {
  test("トップの head に、説明、テーマ色、アイコン、OGP が揃っている", async ({ page }) => {
    await page.goto("/");

    expect(await metaContent(page, '[name="description"]')).toContain("没ネタ闇鍋アプリ");
    await expect(page.locator('head meta[name="theme-color"]')).toHaveCount(2);
    expect(await metaContent(page, '[name="theme-color"][media*="light"]')).toBe("#fdf8f0");
    expect(await metaContent(page, '[name="theme-color"][media*="dark"]')).toBe("#241b16");
    await expect(page.locator('head link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="icon"][href="/favicon-32x32.png"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="apple-touch-icon"]')).toHaveAttribute(
      "href",
      "/apple-touch-icon.png",
    );
    expect(await metaContent(page, '[property="og:image"]')).toBe(`${origin}/og-image.png`);
    expect(await metaContent(page, '[property="og:image:width"]')).toBe("1200");
    expect(await metaContent(page, '[property="og:image:height"]')).toBe("630");
    expect(await metaContent(page, '[name="twitter:card"]')).toBe("summary_large_image");
    expect(await metaContent(page, '[property="og:title"]')).toContain("没鍋");
  });

  test("Search Console の確認コードが、head の meta に出る", async ({ page }) => {
    await page.goto("/");

    expect(await metaContent(page, '[name="google-site-verification"]')).toBe(
      "e2e-site-verification-code-0123",
    );
  });

  test("HTML に、置換されていない %VITE_ の記述が残らない", async ({ request }) => {
    const html = await (await request.get("/")).text();

    expect(html).not.toContain("%VITE_");
  });

  for (const [path, type] of [
    ["/favicon.ico", "image/"],
    ["/favicon-32x32.png", "image/png"],
    ["/apple-touch-icon.png", "image/png"],
    ["/og-image.png", "image/png"],
  ] as const) {
    test(`${path} は、HTML でなく画像を返す`, async ({ request }) => {
      const response = await request.get(path);

      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain(type);
      expect((await response.body()).length).toBeGreaterThan(100);
    });
  }

  test("画面ごとに、<title> が1つだけで、画面に合った題名になる", async ({ page }) => {
    for (const [path, title] of [
      ["/", "没鍋"],
      ["/login", "ログイン - 没鍋"],
      ["/terms", "利用規約 - 没鍋"],
      ["/privacy", "プライバシーポリシー - 没鍋"],
      ["/join/example", "鍋に参加 - 没鍋"],
    ] as const) {
      await page.goto(path);
      await expect(page).toHaveTitle(title);
      await expect(page.locator("head title")).toHaveCount(1);
    }
  });
});

test.describe("検索エンジンへの公開", () => {
  test("robots.txt は、API だけを拒否する", async ({ request }) => {
    const response = await request.get("/robots.txt");

    expect(response.headers()["content-type"]).toContain("text/plain");
    expect(await response.text()).toBe("User-agent: *\nDisallow: /api/\n");
  });

  for (const path of [
    "/join/example",
    "/pots/new",
    "/pots/example",
    "/pots/example/register",
    "/cards",
    "/history",
    "/history/example",
    "/settings",
    "/login",
  ]) {
    test(`${path} には noindex を付ける`, async ({ request }) => {
      const response = await request.get(path);

      expect(response.headers()["x-robots-tag"]).toBe("noindex");
    });
  }

  for (const path of ["/", "/terms", "/privacy"]) {
    test(`${path} には noindex を付けない`, async ({ request }) => {
      const response = await request.get(path);

      expect(response.status()).toBe(200);
      expect(response.headers()["x-robots-tag"]).toBeUndefined();
    });
  }
});

test.describe("規約とプライバシーポリシー", () => {
  test("トップのフッターから、規約のページを開ける", async ({ page }) => {
    await page.goto("/");

    await page
      .getByRole("navigation", { name: "規約とポリシー" })
      .getByRole("link", { name: "利用規約" })
      .click();

    await expect(page).toHaveURL(`${origin}/terms`);
    await expect(page.getByRole("heading", { level: 1, name: "利用規約" })).toBeVisible();
  });

  test("コピーライト表記を、幅360px でも、プライバシーポリシーの右の同じ行に出す", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");

    const privacy = await page.getByRole("link", { name: "プライバシーポリシー" }).boundingBox();
    const copyright = await page.getByText("© botsunabe").boundingBox();

    expect(privacy).not.toBeNull();
    expect(copyright).not.toBeNull();
    expect(copyright?.x ?? 0).toBeGreaterThan((privacy?.x ?? 0) + (privacy?.width ?? 0));
    expect(Math.abs((copyright?.y ?? 0) - (privacy?.y ?? 0))).toBeLessThan(8);
  });

  test("ログイン画面から、別のタブで規約のページを開ける", async ({ page, context }) => {
    await page.goto("/login");

    const [opened] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("link", { name: "プライバシーポリシー" }).click(),
    ]);

    await expect(opened).toHaveURL(`${origin}/privacy`);
    await expect(
      opened.getByRole("heading", { level: 1, name: "プライバシーポリシー" }),
    ).toBeVisible();
  });
});

test.describe("Google アナリティクス", () => {
  type Command = unknown[];

  async function dataLayer(page: Page): Promise<Command[]> {
    return page.evaluate("(window.dataLayer ?? []).map((entry) => Array.from(entry))") as Promise<
      Command[]
    >;
  }

  test("CSP に止められず Google のスクリプトを読み込み、測定 ID つきで設定する", async ({
    page,
    googleRequests,
  }) => {
    await collectCspViolations(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect
      .poll(() => googleRequests)
      .toContain("https://www.googletagmanager.com/gtag/js?id=G-E2ETEST000");
    expect(await page.evaluate("window.violations")).toEqual([]);
    expect(await dataLayer(page)).toContainEqual([
      "config",
      "G-E2ETEST000",
      {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      },
    ]);
  });

  test("最初の画面と、画面を移った先のページビューを、経路の型で送る。実際の URL は送らない", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1, name: "ログイン" })).toBeVisible();

    // 招待トークンを含む URL へ、画面の中で移る
    await page.evaluate(`
      window.history.pushState({}, "", "/join/secret-invite-token?x=1#frag");
      window.dispatchEvent(new PopStateEvent("popstate"));
    `);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect
      .poll(async () => (await dataLayer(page)).filter((c) => c[0] === "event").length)
      .toBe(2);
    const commands = await dataLayer(page);
    const locations = commands
      .filter((c) => c[0] === "set")
      .map((c) => (c[1] as { page_location: string }).page_location);
    expect(locations).toEqual([`${origin}/login`, `${origin}/join/:inviteToken`]);
    expect(JSON.stringify(commands)).not.toContain("secret-invite-token");
  });
});
