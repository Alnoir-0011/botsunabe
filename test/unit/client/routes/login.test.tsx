import { createMemoryHistory } from "@tanstack/react-router";
import { failGetSession, logInAs, rejectGetSession } from "@test/client/authClient.ts";
import { topHeadingName } from "@test/client/topScreen.ts";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return router;
}

const headingByName = (name: string) => screen.queryByRole("heading", { level: 1, name });

describe("/login（ログイン状態の確認に失敗）", () => {
  it.each([
    { kind: "error を持つ結果", fail: failGetSession },
    { kind: "例外", fail: rejectGetSession },
  ])(
    "getSession が$kindで失敗しても、/login から移らず、ログインの見出しと2つのログインボタンを出す",
    async ({ fail }) => {
      fail();
      const router = renderAt("/login");

      expect(
        await screen.findByRole("heading", { level: 1, name: "ログイン" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "GitHub でログイン" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Google でログイン" })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/login");
    },
  );
});

describe("/login（ログイン済み）", () => {
  it("returnTo が /settings なら、/settings へ移り、設定の見出しを出して、ログインの見出しは出さない", async () => {
    logInAs("Taro");
    const router = renderAt("/login?returnTo=%2Fsettings");

    expect(await screen.findByRole("heading", { level: 1, name: "設定" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings");
    expect(headingByName("ログイン")).toBeNull();
  });

  it("returnTo が検索とハッシュを持つなら、それらを保って移る", async () => {
    logInAs("Taro");
    const router = renderAt("/login?returnTo=%2Fhistory%2Fexample%3Fx%3D1%23top");

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/history/example");
      expect(router.state.location.href).toBe("/history/example?x=1#top");
    });
  });

  it("returnTo がなければ、/ へ移り、トップの見出しを出す", async () => {
    logInAs("Taro");
    const router = renderAt("/login");

    expect(
      await screen.findByRole("heading", { level: 1, name: topHeadingName }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it.each([
    { returnTo: "//evil.example", encoded: "%2F%2Fevil.example" },
    { returnTo: "https://evil.example", encoded: "https%3A%2F%2Fevil.example" },
    { returnTo: "/login", encoded: "%2Flogin" },
    { returnTo: "/api/auth/get-session", encoded: "%2Fapi%2Fauth%2Fget-session" },
  ])(
    "returnTo が不正な値 $returnTo なら、外部へは移らず / へ移り、トップの見出しを出す",
    async ({ encoded }) => {
      logInAs("Taro");
      const router = renderAt(`/login?returnTo=${encoded}`);

      expect(
        await screen.findByRole("heading", { level: 1, name: topHeadingName }),
      ).toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/");
    },
  );
});
