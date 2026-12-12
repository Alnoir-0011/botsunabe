import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  finishSessionCheckLoggedOut,
  keepSessionPending,
  logInAs,
  refetchSession,
} from "@test/client/authClient.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderAt(path: string, title = "設定") {
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  await screen.findByRole("heading", { level: 1, name: title });
}

const nameInput = () => screen.getByRole("textbox", { name: "表示名" });
const saveButton = () => screen.getByRole("button", { name: "保存する" });

function save(name: string) {
  fireEvent.change(nameInput(), { target: { value: name } });
  fireEvent.click(saveButton());
}

describe("設定", () => {
  it("ヘッダーの名前から開ける", async () => {
    logInAs("Taro");
    await renderAt("/", "手札置き場");

    fireEvent.click(within(screen.getByRole("banner")).getByRole("link", { name: "Taro（設定）" }));

    expect(await screen.findByRole("heading", { level: 1, name: "設定" })).toBeInTheDocument();
  });

  it("手札置き場へ戻れる", async () => {
    logInAs("Taro");
    await renderAt("/settings");

    expect(screen.getByRole("link", { name: "手札置き場へ" })).toHaveAttribute("href", "/");
  });

  it("未ログインなら、ログインを選べ、入力欄は出さない", async () => {
    await renderAt("/settings");

    expect(screen.getByText("設定を変えるには、ログインしてください。")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /でログイン/ })).toHaveLength(2);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("ログインしたら、設定へ戻る", async () => {
    await renderAt("/settings");

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/settings",
      errorCallbackURL: "/settings",
      newUserCallbackURL: "/settings?welcome=true",
    });
  });

  it("ログインに失敗して戻ってきたら、そのことを伝え、URL の error は消す", async () => {
    const router = createAppRouter(
      createMemoryHistory({ initialEntries: ["/settings?error=state_mismatch"] }),
    );
    render(<App router={router} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("ログインできませんでした");
    await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    expect(screen.getByRole("alert")).toHaveTextContent("ログインできませんでした");
  });

  it("ログイン状態を確かめる間は、読み込み中と伝える", async () => {
    keepSessionPending();

    await renderAt("/settings");

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中…");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("今の表示名を入力欄に出す", async () => {
    logInAs("Taro");

    await renderAt("/settings");

    expect(nameInput()).toHaveValue("Taro");
  });

  it("前後の空白を除いて保存し、そのことを伝える", async () => {
    logInAs("Taro");
    await renderAt("/settings");

    save("　 Jiro ");

    expect(authClient.updateUser).toHaveBeenCalledWith({ name: "Jiro" });
    expect(await screen.findByRole("status")).toHaveTextContent("保存しました");
    expect(nameInput()).toHaveValue("Jiro");
  });

  it("入力し直したら、保存したという表示を消す", async () => {
    logInAs("Taro");
    await renderAt("/settings");
    save("Jiro");
    await screen.findByRole("status");

    fireEvent.change(nameInput(), { target: { value: "Saburo" } });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([
    ["空白だけ", "   ", "表示名を入力してください"],
    [
      "21文字",
      "a".repeat(21),
      "表示名は20文字以内で入力してください。絵文字などは、複数の文字に数えることがあります。",
    ],
    ["使えない文字", "Ta\u202Ero", "表示名に使えない文字が含まれています"],
  ])("%sは、送らずに理由を伝える", async (_case, name, message) => {
    logInAs("Taro");
    await renderAt("/settings");

    save(name);

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(authClient.updateUser).not.toHaveBeenCalled();
  });

  it.each([
    [
      "サーバーが拒否した",
      () => authClient.updateUser.mockResolvedValue({ error: { status: 500 } }),
    ],
    [
      "通信できない",
      () => authClient.updateUser.mockRejectedValue(new TypeError("Failed to fetch")),
    ],
  ])("%sときは、保存できなかったと伝え、入力は残す", async (_case, fail) => {
    fail();
    logInAs("Taro");
    await renderAt("/settings");

    save("Jiro");

    expect(await screen.findByRole("alert")).toHaveTextContent("保存できませんでした");
    expect(nameInput()).toHaveValue("Jiro");
    expect(saveButton()).toBeEnabled();
  });

  it("保存している間は、続けて押せず、入力も変えられない", async () => {
    authClient.updateUser.mockReturnValue(new Promise(() => {}));
    logInAs("Taro");
    await renderAt("/settings");

    save("Jiro");

    expect(saveButton()).toBeDisabled();
    expect(nameInput()).toHaveAttribute("readonly");
  });

  it("ログインが切れていたら、そのことを伝え、ログイン状態を確かめ直す", async () => {
    authClient.updateUser.mockResolvedValue({ error: { status: 401 } });
    logInAs("Taro");
    await renderAt("/settings");

    save("Jiro");

    expect(await screen.findByRole("alert")).toHaveTextContent("ログインが切れました");
    expect(refetchSession).toHaveBeenCalled();
  });

  it("別のユーザーに切り替わったら、その人の表示名にする", async () => {
    logInAs("Taro");
    await renderAt("/settings");
    fireEvent.change(nameInput(), { target: { value: "書きかけ" } });

    act(() => logInAs("Hanako"));

    expect(nameInput()).toHaveValue("Hanako");
  });

  it("ログインが切れたら、入力欄を出さない", async () => {
    logInAs("Taro");
    await renderAt("/settings");

    act(() => finishSessionCheckLoggedOut());

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("初回のログインで開いたら、表示名の確認を促す", async () => {
    logInAs("Taro");

    await renderAt("/settings?welcome=true");

    expect(screen.getByText(/表示名を確認してください/)).toBeInTheDocument();
  });

  it("あとから開いたときは、確認を促さない", async () => {
    logInAs("Taro");

    await renderAt("/settings");

    expect(screen.queryByText(/表示名を確認してください/)).not.toBeInTheDocument();
  });
});
