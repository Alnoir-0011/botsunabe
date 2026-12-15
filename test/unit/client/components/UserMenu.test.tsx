import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { chooseMenuItem, openUserMenu } from "@test/client/userMenu.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UserMenu } from "@/client/components/UserMenu.tsx";

async function renderUserMenu() {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <header>
          <UserMenu />
        </header>
        <Outlet />
      </>
    ),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>最初の画面</p>,
  });
  // 移動先を "/settings" にするのは、Link の to が実アプリの経路で型付けされ、存在しない経路を書くと型チェックが通らないため
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => <p>設定の画面</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, settingsRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("最初の画面");
  return router;
}

const trigger = () => within(screen.getByRole("banner")).getByRole("button");

describe("ユーザーメニューのトリガー", () => {
  it("未ログインなら、何も出さない", async () => {
    await renderUserMenu();

    expect(screen.getByRole("banner")).toBeEmptyDOMElement();
  });

  it("トリガーの名前は表示名だけで、アバターの頭文字を重ねて読み上げない", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(screen.getByRole("button", { name: "Taro" })).toBeInTheDocument();
  });

  it("アバターに、表示名の先頭の1文字を入れる", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(within(trigger()).getByText("T")).toBeInTheDocument();
  });

  it.each([
    ["絵文字", "🍲なべ", "🍲"],
    ["サロゲートペアの漢字", "𠮷野家", "𠮷"],
  ])("先頭が%sでも、壊さず1文字をアバターに入れる", async (_kind, name, initial) => {
    logInAs(name);

    await renderUserMenu();

    expect(within(trigger()).getByText(initial)).toBeInTheDocument();
  });

  it.each([
    [
      "ZWJ でつないだ家族の絵文字",
      "\u{1F468}‍\u{1F469}‍\u{1F467}野郎",
      "\u{1F468}‍\u{1F469}‍\u{1F467}",
    ],
    ["国旗（regional indicator 2つ）", "\u{1F1EF}\u{1F1F5}日本", "\u{1F1EF}\u{1F1F5}"],
    ["結合アクセント付きの文字（NFD）", "éx", "é"],
  ])("先頭が%sなら、結合した全体を1文字としてアバターに入れる", async (_kind, name, initial) => {
    logInAs(name);

    await renderUserMenu();

    expect(within(trigger()).getByText(initial)).toBeInTheDocument();
  });

  it("アバターは装飾なので、支援技術から隠す", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(within(trigger()).getByText("T")).toHaveAttribute("aria-hidden", "true");
  });

  it("メニューを開くまでは、設定の項目を出さない", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(screen.queryByRole("menuitem", { name: "設定" })).not.toBeInTheDocument();
  });

  it("メニューを開くまでは、ログアウトの項目を出さない", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(screen.queryByRole("menuitem", { name: "ログアウト" })).not.toBeInTheDocument();
  });

  it("名前のリンクを常時は出さない", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(screen.queryByRole("link", { name: "Taro（設定）" })).not.toBeInTheDocument();
  });

  it("独立したログアウトのボタンを常時は出さない", async () => {
    logInAs("Taro");

    await renderUserMenu();

    expect(screen.queryByRole("button", { name: "ログアウト" })).not.toBeInTheDocument();
  });
});

describe("ユーザーメニューを開いたとき", () => {
  it("設定の項目を出す", async () => {
    logInAs("Taro");
    await renderUserMenu();

    await openUserMenu();

    expect(screen.getByRole("menuitem", { name: "設定" })).toBeInTheDocument();
  });

  it("ログアウトの項目を出す", async () => {
    logInAs("Taro");
    await renderUserMenu();

    await openUserMenu();

    expect(screen.getByRole("menuitem", { name: "ログアウト" })).toBeInTheDocument();
  });

  it("設定の項目は、/settings へのリンクになっている", async () => {
    logInAs("Taro");
    await renderUserMenu();

    await openUserMenu();

    expect(screen.getByRole("menuitem", { name: "設定" })).toHaveAttribute("href", "/settings");
  });

  it("設定を選ぶと、設定の画面へ移る", async () => {
    logInAs("Taro");
    const router = await renderUserMenu();
    await openUserMenu();

    chooseMenuItem("設定");

    expect(await screen.findByText("設定の画面")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("設定を選ぶと、メニューを閉じる", async () => {
    logInAs("Taro");
    await renderUserMenu();
    await openUserMenu();

    chooseMenuItem("設定");

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });
});
