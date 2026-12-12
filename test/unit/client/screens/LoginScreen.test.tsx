import { createMemoryHistory } from "@tanstack/react-router";
import { authClient, finishSessionCheckLoggedOut, logInAs } from "@test/client/authClient.ts";
import { findToast } from "@test/client/toast.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "ログイン" });
  return router;
}

const loginButtons = () => screen.queryAllByRole("button", { name: /でログイン/ });

describe("ログイン", () => {
  it("未ログインなら、GitHub と Google のログインを選べる", async () => {
    await renderAt("/login");

    expect(loginButtons().map((button) => button.textContent)).toEqual([
      "GitHub でログイン",
      "Google でログイン",
    ]);
  });

  it("未ログインなら、ログインを選べ、入力欄は出さない", async () => {
    await renderAt("/login");

    expect(loginButtons()).toHaveLength(2);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("ログインしたら、手札置き場へ戻る", async () => {
    await renderAt("/login");

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "github",
        callbackURL: "/?login=success",
        newUserCallbackURL: "/settings?welcome=true&login=success",
      }),
    );
  });

  it.each([
    ["/login?returnTo=%2Fsettings", "/settings?login=success", "/login?returnTo=%2Fsettings"],
    [
      "/login?returnTo=%2Fhistory%2Fx%3Fa%3D1",
      "/history/x?a=1&login=success",
      "/login?returnTo=%2Fhistory%2Fx%3Fa%3D1",
    ],
    ["/login", "/?login=success", "/login"],
    ["/login?returnTo=%2F%2Fevil.example", "/?login=success", "/login"],
  ])(
    "「%s」を開いてログインを始めると、成功は「%s」へ、失敗は「%s」へ戻す",
    async (path, callbackURL, errorCallbackURL) => {
      await renderAt(path);

      fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

      expect(authClient.signIn.social).toHaveBeenCalledWith(
        expect.objectContaining({ provider: "github", callbackURL, errorCallbackURL }),
      );
    },
  );

  it("失敗して戻ってきたら、そのことをトーストで伝える", async () => {
    await renderAt("/login?error=state_mismatch");

    const toast = await findToast(/ログインできませんでした/);
    expect(toast).not.toHaveTextContent("state_mismatch");
  });

  it("同じメールが別の方法で登録されていたら、前回の方法を促すトーストを出す", async () => {
    await renderAt("/login?error=account_not_linked");

    expect(await findToast(/前回と同じ方法でログインしてください/)).toBeInTheDocument();
  });

  it("トーストは残したまま、URL の error は消す", async () => {
    const router = await renderAt("/login?error=state_mismatch");

    await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    expect(await findToast(/ログインできませんでした/)).toBeInTheDocument();
  });

  it("ログインしたあとにログアウトしても、前の失敗のトーストは表示しない", async () => {
    await renderAt("/login?error=state_mismatch");
    await findToast(/ログインできませんでした/);

    act(() => logInAs("Taro"));
    act(() => finishSessionCheckLoggedOut());

    await waitFor(() =>
      expect(screen.queryByText(/ログインできませんでした/)).not.toBeInTheDocument(),
    );
  });

  it("ログインのボタンの近く（main の中）には、ログイン失敗の表示を出さない", async () => {
    await renderAt("/login?error=state_mismatch");
    await findToast(/ログインできませんでした/);

    const main = within(screen.getByRole("main"));
    expect(main.queryByRole("alert")).not.toBeInTheDocument();
    expect(main.queryByText(/ログインできませんでした/)).not.toBeInTheDocument();
  });
});
