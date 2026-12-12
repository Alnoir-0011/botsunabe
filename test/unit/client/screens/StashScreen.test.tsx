import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  failSessionCheck,
  finishSessionCheckLoggedOut,
  keepSessionPending,
  logInAs,
  refetchSession,
} from "@test/client/authClient.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "手札置き場" });
  return router;
}

const loginButtons = () => screen.queryAllByRole("button", { name: /でログイン/ });

describe("手札置き場", () => {
  it("未ログインなら、GitHub と Google のログインを選べる", async () => {
    await renderAt("/");

    expect(loginButtons().map((button) => button.textContent)).toEqual([
      "GitHub でログイン",
      "Google でログイン",
    ]);
  });

  it("ログイン中は、ログインのボタンを出さない", async () => {
    logInAs("Taro");

    await renderAt("/");

    expect(loginButtons()).toEqual([]);
  });

  it("ログイン状態を確かめる間は、読み込み中と伝え、ログインのボタンを出さない", async () => {
    keepSessionPending();

    await renderAt("/");

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中…");
    expect(loginButtons()).toEqual([]);
  });

  it("確認が終わって未ログインなら、読み込み中を消してログインを選べる", async () => {
    keepSessionPending();
    await renderAt("/");

    act(() => finishSessionCheckLoggedOut());

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(loginButtons()).toHaveLength(2);
  });

  it("ログイン状態を確かめ直す間は、ログインのボタンを出したままにする", async () => {
    await renderAt("/");

    act(() => keepSessionPending());

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(loginButtons()).toHaveLength(2);
  });

  it("ログインしたら、手札置き場へ戻る", async () => {
    await renderAt("/");

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/",
      errorCallbackURL: "/",
      newUserCallbackURL: "/settings?welcome=true",
    });
  });

  it("失敗して戻ってきたら、そのことを伝える", async () => {
    await renderAt("/?error=state_mismatch");

    expect(screen.getByRole("alert")).toHaveTextContent("ログインできませんでした");
    expect(screen.getByRole("alert")).not.toHaveTextContent("state_mismatch");
  });

  it("同じメールが別の方法で登録されていたら、前回の方法を促す", async () => {
    await renderAt("/?error=account_not_linked");

    expect(screen.getByRole("alert")).toHaveTextContent("前回と同じ方法でログインしてください");
  });

  it("失敗の表示は残したまま、URL の error は消す", async () => {
    const router = await renderAt("/?error=state_mismatch");

    await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    expect(screen.getByRole("alert")).toHaveTextContent("ログインできませんでした");
  });

  it("ログインしたあとにログアウトしても、前の失敗は表示しない", async () => {
    await renderAt("/?error=state_mismatch");

    act(() => logInAs("Taro"));
    act(() => finishSessionCheckLoggedOut());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ログイン状態を確かめられなければ、未ログインとして扱わず、そのことを伝える", async () => {
    failSessionCheck();

    await renderAt("/");

    expect(screen.getByRole("alert")).toHaveTextContent("ログイン状態を確認できませんでした");
    expect(loginButtons()).toEqual([]);
  });

  it("確かめられなかったときは、もう一度確かめられる", async () => {
    failSessionCheck();
    await renderAt("/");

    fireEvent.click(screen.getByRole("button", { name: "もう一度確認する" }));

    expect(refetchSession).toHaveBeenCalled();
  });

  it("未ログインと分かったあとの確認の失敗では、ログインのボタンを出したままにする", async () => {
    await renderAt("/");

    act(() => failSessionCheck());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(loginButtons()).toHaveLength(2);
  });

  it("失敗していなければ、何も伝えない", async () => {
    await renderAt("/");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
