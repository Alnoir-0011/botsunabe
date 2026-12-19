import { createMemoryHistory } from "@tanstack/react-router";
import {
  failSessionCheck,
  keepSessionPending,
  logInAs,
  refetchSession,
} from "@test/client/authClient.ts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

type Call = { method: string; path: string; body: unknown };

let calls: Call[];
let openResponse: () => Promise<Response>;

const potId = "a".repeat(64);

beforeEach(() => {
  calls = [];
  openResponse = async () => Response.json({ potId }, { status: 201 });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    calls.push({
      method,
      path: url.pathname,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    if (method === "POST") {
      return openResponse();
    }
    return Response.json({
      capacity: 4,
      rounds: 3,
      handSize: 3,
      drawnCards: "keep",
      role: "host",
      inviteToken: "invite-token",
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderScreen() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/pots/new"] }));
  render(<App router={router} />);
  return router;
}

const group = (name: string) => screen.findByRole("group", { name });

async function choose(groupName: string, optionName: string | RegExp) {
  fireEvent.click(within(await group(groupName)).getByRole("radio", { name: optionName }));
}

const submitButton = () => screen.getByRole("button", { name: "鍋を開く" });

const nicknameInput = () => screen.queryByRole("textbox", { name: "ニックネーム" });

const openCalls = () => calls.filter((call) => call.method === "POST");

describe("S-02 没鍋を開く（規約への同意）", () => {
  it("「鍋を開く」を押すと、利用規約とプライバシーポリシーに同意したものとみなす旨を、別のタブで開けるリンクつきで出す", async () => {
    renderScreen();

    const note = (await screen.findByText(/「鍋を開く」を押すと、/)).closest("p");

    expect(note).toHaveTextContent(
      "「鍋を開く」を押すと、利用規約とプライバシーポリシーに同意したものとみなします。",
    );
    expect(within(note as HTMLElement).getByRole("link", { name: "利用規約" })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(
      within(note as HTMLElement).getByRole("link", { name: "プライバシーポリシー" }),
    ).toHaveAttribute("href", "/privacy");
  });
});

describe("S-02 没鍋を開く（設定）", () => {
  it("人数4、ラウンド数3、持ち込み枚数3、引かれた札を残す、を選んだ状態で開く", async () => {
    renderScreen();

    expect(within(await group("人数")).getByRole("radio", { name: "4人" })).toBeChecked();
    expect(within(await group("ラウンド数")).getByRole("radio", { name: "3" })).toBeChecked();
    expect(within(await group("持ち込み枚数")).getByRole("radio", { name: "3枚" })).toBeChecked();
    expect(
      within(await group("引かれた札の扱い")).getByRole("radio", { name: /^残す/ }),
    ).toBeChecked();
  });

  it("人数は2〜4人、ラウンド数は1〜5から選べる", async () => {
    renderScreen();

    const capacity = within(await group("人数")).getAllByRole("radio");
    const rounds = within(await group("ラウンド数")).getAllByRole("radio");

    expect(capacity.map((radio) => radio.closest("label")?.textContent)).toEqual([
      "2人",
      "3人",
      "4人",
    ]);
    expect(rounds.map((radio) => radio.closest("label")?.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
  });

  it("持ち込み枚数は、ラウンド数〜7枚から選べる", async () => {
    renderScreen();
    await choose("ラウンド数", "5");

    const options = within(await group("持ち込み枚数")).getAllByRole("radio");

    expect(options.map((radio) => radio.closest("label")?.textContent)).toEqual([
      "5枚",
      "6枚",
      "7枚",
    ]);
  });

  it("ラウンド数を持ち込み枚数より多くすると、枚数をラウンド数に引き上げる", async () => {
    renderScreen();
    await choose("ラウンド数", "5");

    expect(within(await group("持ち込み枚数")).getByRole("radio", { name: "5枚" })).toBeChecked();
  });

  it("ラウンド数を減らしても、選んだ持ち込み枚数は変えない", async () => {
    renderScreen();
    await choose("持ち込み枚数", "6枚");
    await choose("ラウンド数", "1");

    expect(within(await group("持ち込み枚数")).getByRole("radio", { name: "6枚" })).toBeChecked();
  });

  it("手札置き場の札が消えないことを書いている", async () => {
    renderScreen();

    expect(await screen.findByText("どちらでも、手札置き場の札は消えません。")).toBeInTheDocument();
  });
});

describe("S-02 没鍋を開く（奉行の名前）", () => {
  it("未ログインのときは、ニックネームの入力欄を出す", async () => {
    renderScreen();

    expect(await screen.findByRole("textbox", { name: "ニックネーム" })).toBeInTheDocument();
  });

  it("ログイン中は、ニックネームの入力欄を出さない", async () => {
    logInAs("Taro");
    renderScreen();
    await group("人数");

    expect(nicknameInput()).not.toBeInTheDocument();
  });

  it("ログイン状態を確かめられなかったら、ニックネーム欄を出さず、再確認を促す", async () => {
    failSessionCheck();
    renderScreen();
    await group("人数");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ログイン状態を確認できませんでした。",
    );
    expect(nicknameInput()).not.toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "もう一度確認する" }));
    expect(refetchSession).toHaveBeenCalled();
  });

  it("ログイン状態を確かめている間は、鍋を開けない", async () => {
    keepSessionPending();
    renderScreen();
    await group("人数");

    expect(submitButton()).toBeDisabled();
  });
});

describe("S-02 没鍋を開く（送信）", () => {
  it("未ログインでは、設定とニックネームを送り、鍋の部屋へ移る", async () => {
    const router = renderScreen();
    await choose("人数", "3人");
    await choose("ラウンド数", "2");
    await choose("持ち込み枚数", "4枚");
    await choose("引かれた札の扱い", /^消す/);
    fireEvent.change(await screen.findByRole("textbox", { name: "ニックネーム" }), {
      target: { value: "  ゲスト太郎  " },
    });

    fireEvent.click(submitButton());

    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));
    expect(openCalls()).toEqual([
      {
        method: "POST",
        path: "/api/pots",
        body: {
          capacity: 3,
          rounds: 2,
          handSize: 4,
          drawnCards: "remove",
          nickname: "ゲスト太郎",
        },
      },
    ]);
  });

  it("ログイン中は、ニックネームを送らない", async () => {
    logInAs("Taro");
    const router = renderScreen();
    await group("人数");

    fireEvent.click(submitButton());

    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));
    expect(openCalls()[0]?.body).toEqual({
      capacity: 4,
      rounds: 3,
      handSize: 3,
      drawnCards: "keep",
    });
  });

  it("開き終えたら、戻るボタンで設定の画面へ戻れないよう、履歴を置き換える", async () => {
    logInAs("Taro");
    const history = createMemoryHistory({ initialEntries: ["/", "/pots/new"] });
    const router = createAppRouter(history);
    render(<App router={router} />);
    await group("人数");

    fireEvent.click(submitButton());
    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));
    history.back();

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it.each([
    ["空", ""],
    ["空白だけ", "   "],
    ["21文字", "あ".repeat(21)],
    ["制御文字を含む", "ゲスト\u0007太郎"],
  ])("ニックネームが不正（%s）なら、送らずに入力欄の近くに理由を出す", async (_name, nickname) => {
    renderScreen();
    fireEvent.change(await screen.findByRole("textbox", { name: "ニックネーム" }), {
      target: { value: nickname },
    });

    fireEvent.click(submitButton());

    const input = screen.getByRole("textbox", { name: "ニックネーム" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/ニックネーム/);
    expect(within(screen.getByRole("main")).getByRole("alert")).toHaveTextContent(/ニックネーム/);
    expect(openCalls()).toEqual([]);
  });

  it("通信している間は、二重に送れない", async () => {
    let finish: (response: Response) => void = () => {};
    openResponse = () => new Promise((resolve) => (finish = resolve));
    logInAs("Taro");
    renderScreen();
    await group("人数");

    fireEvent.click(submitButton());
    fireEvent.click(submitButton());

    await waitFor(() => expect(submitButton()).toBeDisabled());
    expect(openCalls()).toHaveLength(1);
    finish(Response.json({ potId }, { status: 201 }));
  });

  it.each([
    [429, "短い間に鍋を開きすぎています。しばらく待ってから、もう一度お試しください。"],
    [400, "設定かニックネームを確かめて、もう一度お試しください。"],
    [500, "鍋を開けませんでした。もう一度お試しください。"],
  ])("%i が返ったら、画面内に固定の文言を出して、移らない", async (status, message) => {
    openResponse = async () => Response.json({ error: "x" }, { status });
    logInAs("Taro");
    const router = renderScreen();
    await group("人数");

    fireEvent.click(submitButton());

    expect(await within(screen.getByRole("main")).findByRole("alert")).toHaveTextContent(message);
    expect(router.state.location.pathname).toBe("/pots/new");
    expect(submitButton()).toBeEnabled();
  });

  it("通信に失敗したら、画面内に文言を出して、入力を残す", async () => {
    openResponse = async () => {
      throw new TypeError("network");
    };
    renderScreen();
    fireEvent.change(await screen.findByRole("textbox", { name: "ニックネーム" }), {
      target: { value: "ゲスト太郎" },
    });

    fireEvent.click(submitButton());

    expect(await within(screen.getByRole("main")).findByRole("alert")).toHaveTextContent(
      "鍋を開けませんでした。もう一度お試しください。",
    );
    expect(screen.getByRole("textbox", { name: "ニックネーム" })).toHaveValue("ゲスト太郎");
  });
});
