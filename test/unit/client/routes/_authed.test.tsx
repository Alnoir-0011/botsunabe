import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  failGetSession,
  finishSessionCheckLoggedOut,
  logInAs,
  rejectGetSession,
} from "@test/client/authClient.ts";
import { logOut } from "@test/client/userMenu.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return router;
}

const settingsHeading = () => screen.queryByRole("heading", { level: 1, name: "設定" });

describe("保護対象の画面（未ログイン）", () => {
  it("/settings を開くと、/login へ移り、戻り先に /settings を持たせる", async () => {
    const router = renderAt("/settings");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
      expect(router.state.location.search).toEqual({ returnTo: "/settings" });
    });
  });

  it("/settings を開いても、設定の中身を描画しない", async () => {
    const router = renderAt("/settings");

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(settingsHeading()).toBeNull();
  });
});

const protectedScreens = [
  { path: "/cards", returnTo: "/cards", heading: "手札置き場" },
  { path: "/settings", returnTo: "/settings", heading: "設定" },
  { path: "/history", returnTo: "/history", heading: "履歴" },
  {
    path: "/history/example?x=1#top",
    returnTo: "/history/example?x=1#top",
    heading: "鍋の記録",
  },
];

const headingByName = (name: string) => screen.queryByRole("heading", { level: 1, name });

describe("保護対象の4画面（未ログイン）", () => {
  it.each(protectedScreens)(
    "$path を開くと、検索とハッシュを保った戻り先を持って /login へ移り、$heading を描画しない",
    async ({ path, returnTo, heading }) => {
      const router = renderAt(path);

      await waitFor(() => {
        expect(router.state.location.pathname).toBe("/login");
        expect(router.state.location.search).toEqual({ returnTo });
      });
      expect(headingByName(heading)).toBeNull();
    },
  );
});

describe("保護対象の4画面（ログイン中）", () => {
  it.each(protectedScreens)(
    "$path を開くと、/login へ移らず $heading をそのまま表示する",
    async ({ path, heading }) => {
      logInAs("Taro");
      const router = renderAt(path);

      expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(path.split(/[?#]/)[0]);
    },
  );
});

const sessionCheckFailures = [
  { kind: "error を持つ結果", fail: failGetSession },
  { kind: "例外", fail: rejectGetSession },
];

const guardedScreens = [
  { path: "/settings", heading: "設定" },
  { path: "/history/example", heading: "鍋の記録" },
];

const cases = sessionCheckFailures.flatMap((failure) =>
  guardedScreens.map((screenCase) => ({ ...failure, ...screenCase })),
);

const retryButton = () => screen.findByRole("button", { name: "もう一度確認する" });

describe("保護対象の画面（ログイン状態の確認に失敗）", () => {
  it.each(cases)(
    "getSession が $kind で失敗して $path を開くと、/login へ移らず、確認失敗の alert と再試行を出し、$heading を描画しない",
    async ({ fail, path, heading }) => {
      fail();
      const router = renderAt(path);

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "ログイン状態を確認できませんでした。",
      );
      expect(await retryButton()).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(path);
      expect(headingByName(heading)).toBeNull();
    },
  );

  it.each(cases)(
    "$path で確認に失敗（$kind）した後、再試行の getSession がログイン済みを返すと、$heading を表示する",
    async ({ fail, path, heading }) => {
      fail();
      const router = renderAt(path);
      const button = await retryButton();
      authClient.getSession.mockResolvedValueOnce({
        data: { user: { id: "Taro", name: "Taro" } },
        error: null,
      });
      act(() => logInAs("Taro"));
      fireEvent.click(button);

      expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(path);
    },
  );

  it.each(cases)(
    "$path で確認に失敗（$kind）した後、再試行の getSession が未ログインを返すと、元の href を戻り先にして /login へ移る",
    async ({ fail, path }) => {
      fail();
      const router = renderAt(path);
      const button = await retryButton();
      authClient.getSession.mockResolvedValueOnce({ data: null, error: null });
      fireEvent.click(button);

      await waitFor(() => {
        expect(router.state.location.pathname).toBe("/login");
        expect(router.state.location.search).toEqual({ returnTo: path });
      });
    },
  );
});

describe("保護対象外の画面（未ログイン）", () => {
  it.each([
    { path: "/join/example", heading: "参加" },
    { path: "/pots/example", heading: "待合" },
    { path: "/pots/example/register", heading: "登録の案内" },
  ])("$path を開くと、/login へ移らず $heading をそのまま表示する", async ({ path, heading }) => {
    const router = renderAt(path);

    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
  });
});

describe("保護対象の画面を開いたまま、ログイン状態が変わったとき", () => {
  it.each([
    { path: "/settings", heading: "設定" },
    { path: "/history/example?x=1#top", heading: "鍋の記録" },
  ])(
    "$path で未ログインに変わると、元の href を戻り先にして /login へ移る",
    async ({ path, heading }) => {
      logInAs("Taro");
      const router = renderAt(path);
      await screen.findByRole("heading", { level: 1, name: heading });

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => {
        expect(router.state.location.pathname).toBe("/login");
        expect(router.state.location.search).toEqual({ returnTo: path });
      });
    },
  );
});

describe("自分でログアウトしたとき", () => {
  it("戻り先を付けずに /login へ移る", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    logInAs("Taro");
    authClient.signOut.mockImplementation(async () => {
      finishSessionCheckLoggedOut();
      return { error: null };
    });
    const router = renderAt("/history/example");
    await screen.findByRole("heading", { level: 1, name: "鍋の記録" });

    await logOut();

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toEqual({});
    vi.restoreAllMocks();
  });
});

describe("没鍋を開く画面（S-02）", () => {
  it("未ログインでも、/login へ移らず、そのまま表示する", async () => {
    const router = renderAt("/pots/new");

    expect(
      await screen.findByRole("heading", { level: 1, name: "没鍋を開く" }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/pots/new");
  });
});
