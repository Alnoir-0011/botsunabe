import { expect, type Page } from "@playwright/test";
import { test } from "./support/test.ts";

const github = {
  name: "GitHub",
  id: "github",
  authorizeUrl: "https://github.com/login/oauth/authorize",
};
const google = {
  name: "Google",
  id: "google",
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
};
const providers = [github, google];

// 本物の認可画面は開かない。移動先の URL だけを受け取る
async function openAuthorizePage(page: Page, name: string, authorizeUrl: string, from = "/login") {
  await page.route(`${authorizeUrl}**`, (route) => route.fulfill({ body: "認可画面の代わり" }));
  await page.goto(from);
  await page.getByRole("button", { name: `${name} でログイン` }).click();
  await page.waitForURL(`${authorizeUrl}**`);
  return new URL(page.url());
}

for (const { name, id, authorizeUrl } of providers) {
  test(`「${name} でログイン」を押すと、認可画面へ移動する`, async ({ page, baseURL }) => {
    const url = await openAuthorizePage(page, name, authorizeUrl);

    expect(url.searchParams.get("client_id")).toBe(`e2e-${id}-client-id`);
    expect(url.searchParams.get("redirect_uri")).toBe(`${baseURL}/api/auth/callback/${id}`);
  });

  test(`${name} の認可画面でキャンセルすると、ログイン画面に失敗が表示される`, async ({
    page,
    baseURL,
  }) => {
    const url = await openAuthorizePage(page, name, authorizeUrl);
    const state = url.searchParams.get("state") ?? "";

    const callback = page.waitForResponse((response) =>
      response.url().includes(`/api/auth/callback/${id}`),
    );
    await page.goto(`/api/auth/callback/${id}?error=access_denied&state=${state}`);

    // state の Cookie が届かなければ、access_denied ではなく state_mismatch になる
    expect((await callback).headers().location).toContain("error=access_denied");
    await expect(page).toHaveURL(`${baseURL}/login`);
    await expect(page.getByRole("region", { name: "通知" })).toContainText(
      "ログインできませんでした",
    );
    await expect(page.getByRole("button", { name: `${name} でログイン` })).toBeVisible();
  });
}

test("保護対象の画面から始めて失敗すると、戻り先を持ったままログイン画面に戻る", async ({
  page,
  baseURL,
}) => {
  const { name, id, authorizeUrl } = github;
  const url = await openAuthorizePage(page, name, authorizeUrl, "/settings");
  const state = url.searchParams.get("state") ?? "";

  await page.goto(`/api/auth/callback/${id}?error=access_denied&state=${state}`);

  await expect(page).toHaveURL(`${baseURL}/login?returnTo=%2Fsettings`);
  await expect(page.getByRole("region", { name: "通知" })).toContainText(
    "ログインできませんでした",
  );
});

test("身に覚えのないコールバックを開いても、ログインされない", async ({ page }) => {
  // goto の前に待ち始めるのは、応答が先に済んでいると、ボタンが無い理由を、ログインされていないからと言い切れないため
  const sessionResponse = page.waitForResponse(/\/api\/auth\/get-session/);
  await page.goto("/api/auth/callback/github?code=forged&state=forged");

  await expect(page.getByRole("region", { name: "通知" })).toContainText(
    "ログインできませんでした",
  );
  expect(await (await sessionResponse).json()).toBeNull();
  await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
});
