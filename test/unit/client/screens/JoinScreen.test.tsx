import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  failSessionCheck,
  keepSessionPending,
  logInAs,
} from "@test/client/authClient.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

type Call = { method: string; path: string; body: unknown };

const potId = "a".repeat(64);
const inviteToken = "invite-token_0123456789";

let calls: Call[];
let inviteResponse: () => Promise<Response>;
let membershipResponse: () => Promise<Response>;
let joinResponse: () => Promise<Response>;

const invite = (override: object = {}) => ({
  potId,
  hostName: "奉行太郎",
  capacity: 4,
  memberCount: 2,
  status: "open",
  ...override,
});

beforeEach(() => {
  calls = [];
  inviteResponse = async () => Response.json(invite());
  membershipResponse = async () => Response.json({ error: "Not Found" }, { status: 404 });
  joinResponse = async () => Response.json({ potId }, { status: 201 });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    calls.push({
      method,
      path: url.pathname,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    if (url.pathname.startsWith("/api/invites/")) {
      return inviteResponse();
    }
    if (method === "POST") {
      return joinResponse();
    }
    if (url.pathname === `/api/pots/${potId}`) {
      return membershipResponse();
    }
    return Response.json({ error: "Not Found" }, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderJoin(path = `/join/${inviteToken}`) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  return router;
}

const joinButton = () => screen.findByRole("button", { name: "参加する" });
const nicknameInput = () => screen.getByRole("textbox", { name: "ニックネーム" });

describe("S-03 参加", () => {
  it("奉行の名前と人数を出す", async () => {
    renderJoin();

    expect(
      await screen.findByText("奉行太郎の鍋に招待されています。（2/4人）"),
    ).toBeInTheDocument();
    expect(calls[0]?.path).toBe(`/api/invites/${inviteToken}`);
  });

  it("読み込み中は、読み込み中と伝える", async () => {
    inviteResponse = () => new Promise(() => {});
    renderJoin();

    expect(await screen.findByRole("status")).toHaveTextContent("読み込み中");
  });

  it.each([
    ["404", 404, "この招待URLは使えません。"],
    ["500", 500, "招待を読み込めませんでした。"],
  ])("招待の取得が %s なら、理由を伝える", async (_name, status, message) => {
    inviteResponse = async () => Response.json({ error: "x" }, { status });
    renderJoin();

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "参加する" })).not.toBeInTheDocument();
  });

  it("招待の取得に失敗したら、もう一度読み込める", async () => {
    inviteResponse = async () => Response.json({ error: "x" }, { status: 500 });
    renderJoin();
    await screen.findByRole("alert");
    inviteResponse = async () => Response.json(invite());

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(await joinButton()).toBeInTheDocument();
  });

  it("参加の画面を開いただけでは、参加しない", async () => {
    renderJoin();
    await joinButton();

    expect(calls.filter((call) => call.method === "POST")).toEqual([]);
  });

  it.each([
    ["full", "この鍋は、人数がいっぱいです。"],
    ["started", "この鍋は、すでに始まっています。"],
  ])("状態が %s なら、参加の入力欄を出さず、理由を伝える", async (status, message) => {
    inviteResponse = async () => Response.json(invite({ status }));
    renderJoin();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "参加する" })).not.toBeInTheDocument();
  });

  it("参加済みなら、参加の入力欄でなく「部屋に戻る」を出す", async () => {
    membershipResponse = async () =>
      Response.json({
        role: "member",
        nickname: "ゲスト花子",
        hostName: "奉行太郎",
        capacity: 4,
        memberCount: 2,
      });
    inviteResponse = async () => Response.json(invite({ status: "full" }));
    renderJoin();

    expect(await screen.findByRole("link", { name: "部屋に戻る" })).toHaveAttribute(
      "href",
      `/pots/${potId}`,
    );
    expect(screen.queryByRole("button", { name: "参加する" })).not.toBeInTheDocument();
  });

  it("参加の判定に失敗したら、もう一度読み込める", async () => {
    membershipResponse = async () => Response.json({ error: "x" }, { status: 500 });
    renderJoin();

    expect(await screen.findByRole("alert")).toHaveTextContent("招待を読み込めませんでした。");
    expect(screen.queryByRole("button", { name: "参加する" })).not.toBeInTheDocument();
  });
});

describe("S-03 参加（規約への同意）", () => {
  it("「参加する」を押すと、利用規約とプライバシーポリシーに同意したものとみなす旨を出す", async () => {
    renderJoin();

    const note = (await screen.findByText(/「参加する」を押すと、/)).closest("p");

    expect(note).toHaveTextContent(
      "「参加する」を押すと、利用規約とプライバシーポリシーに同意したものとみなします。",
    );
  });
});

describe("S-03 参加（ゲスト）", () => {
  it("ニックネームの入力欄と、ログインの選択肢を出す", async () => {
    renderJoin();
    await joinButton();

    expect(nicknameInput()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "GitHub でログイン" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Google でログイン" })).toBeInTheDocument();
  });

  it("ログインの戻り先を、この招待URLにする", async () => {
    renderJoin();
    await joinButton();

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: `/join/${inviteToken}?login=success` }),
    );
  });

  it("ニックネームを送って参加し、鍋の部屋へ移る", async () => {
    const router = renderJoin();
    await joinButton();

    fireEvent.change(nicknameInput(), { target: { value: " ゲスト花子 " } });
    fireEvent.click(await joinButton());

    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));
    expect(calls.find((call) => call.method === "POST")).toEqual({
      method: "POST",
      path: `/api/pots/${potId}/members`,
      body: { inviteToken, nickname: "ゲスト花子" },
    });
  });

  it("参加したあと、戻るボタンで招待URLに戻らない", async () => {
    const router = renderJoin();
    await joinButton();
    fireEvent.change(nicknameInput(), { target: { value: "ゲスト花子" } });

    fireEvent.click(await joinButton());
    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));

    expect(router.history.location.pathname).toBe(`/pots/${potId}`);
    router.history.back();
    expect(router.history.location.pathname).not.toContain("/join/");
  });

  it.each([
    ["空", "", "ニックネームを入力してください。"],
    ["制御文字を含む", "花\u0007子", "ニックネームに、改行や使えない文字が含まれています。"],
    ["21文字", "あ".repeat(21), "ニックネームは20文字以内で入力してください。"],
  ])(
    "ニックネームが不正（%s）なら、送らずに入力欄の隣で伝える",
    async (_name, nickname, message) => {
      renderJoin();
      await joinButton();

      fireEvent.change(nicknameInput(), { target: { value: nickname } });
      fireEvent.click(await joinButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(calls.filter((call) => call.method === "POST")).toEqual([]);
    },
  );

  it("参加の送信中に、もう一度フォームが送られても、参加は1回だけ送る", async () => {
    joinResponse = () => new Promise(() => {});
    renderJoin();
    await joinButton();
    fireEvent.change(nicknameInput(), { target: { value: "ゲスト花子" } });
    const form = (await joinButton()).closest("form");
    if (!form) {
      throw new Error("form がありません");
    }

    // フォームを直接送るのは、押せなくなったボタンを経由せず、自前の submitted の防止だけを確かめるため
    fireEvent.submit(form);
    fireEvent.submit(form);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("入力中に取り直しが失敗しても、入力したニックネームを消さない", async () => {
    renderJoin();
    await joinButton();
    fireEvent.change(nicknameInput(), { target: { value: "ゲスト花子" } });
    inviteResponse = async () => Response.json({ error: "x" }, { status: 500 });
    membershipResponse = async () => Response.json({ error: "x" }, { status: 500 });
    const before = calls.length;

    act(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(nicknameInput()).toHaveValue("ゲスト花子");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    [429, "短い間に参加しようとしすぎています。"],
    [400, "ニックネームを確かめて、もう一度お試しください。"],
    [404, "この招待URLでは参加できません。"],
    [500, "参加できませんでした。もう一度お試しください。"],
  ])("参加が %s で失敗したら、理由を伝え、もう一度試せる", async (status, message) => {
    joinResponse = async () => Response.json({ error: "x" }, { status });
    renderJoin();
    await joinButton();
    fireEvent.change(nicknameInput(), { target: { value: "ゲスト花子" } });

    fireEvent.click(await joinButton());

    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "参加する" })).toBeEnabled());
  });

  it("満員で断られたら、招待を取り直して、満員と伝える", async () => {
    joinResponse = async () => Response.json({ error: "Conflict" }, { status: 409 });
    renderJoin();
    await joinButton();
    fireEvent.change(nicknameInput(), { target: { value: "ゲスト花子" } });
    inviteResponse = async () => Response.json(invite({ status: "full" }));

    fireEvent.click(await joinButton());

    expect(await screen.findByText("この鍋は、人数がいっぱいです。")).toBeInTheDocument();
  });
});

describe("S-03 参加（ログイン中）", () => {
  it("ニックネームを求めず、表示名で参加する", async () => {
    logInAs("Taro");
    const router = renderJoin();

    expect(await screen.findByText("「Taro」として参加します。")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "ニックネーム" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "GitHub でログイン" })).not.toBeInTheDocument();

    fireEvent.click(await joinButton());

    await waitFor(() => expect(router.state.location.pathname).toBe(`/pots/${potId}`));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ inviteToken });
  });

  it("ログイン状態を確かめる間は、参加を押せない", async () => {
    keepSessionPending();
    renderJoin();

    expect(await joinButton()).toBeDisabled();
    expect(screen.queryByRole("textbox", { name: "ニックネーム" })).not.toBeInTheDocument();
  });

  it("ログイン状態を確かめられなければ、ニックネームを求めず、再確認を出す", async () => {
    failSessionCheck();
    renderJoin();

    expect(await screen.findByText("ログイン状態を確認できませんでした。")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "ニックネーム" })).not.toBeInTheDocument();
    expect(await joinButton()).toBeDisabled();
  });
});
