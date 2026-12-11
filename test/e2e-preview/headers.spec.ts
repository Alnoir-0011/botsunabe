import { expect, test } from "@playwright/test";

const securityHeaders = {
  "content-security-policy":
    "default-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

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
  await page.addInitScript(`
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.violations.push(event.violatedDirective + " " + event.blockedURI.slice(0, 40));
    });
  `);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "手札置き場" })).toBeVisible();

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

test("API をブラウザで直接開くと、画面ではなく API が応答する", async ({ page }) => {
  const response = await page.goto("/api/health");

  expect(await response?.json()).toEqual({ ok: true });
});
