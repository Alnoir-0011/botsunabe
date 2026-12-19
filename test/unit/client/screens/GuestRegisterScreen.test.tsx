import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  failSessionCheck,
  keepSessionPending,
  logInAs,
  refetchSession,
} from "@test/client/authClient.ts";
import { FakeWebSocket } from "@test/client/fakeWebSocket.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

type Call = { method: string; path: string };

const potId = "a".repeat(64);

let calls: Call[];
let handoverResponse: () => Promise<Response>;
let claimResponse: () => Promise<Response>;
let deleteResponse: () => Promise<Response>;

const cardsOf = (...titles: string[]) => ({ cards: titles.map((title) => ({ title })) });

beforeEach(() => {
  FakeWebSocket.install();
  calls = [];
  handoverResponse = async () =>
    Response.json(
      cardsOf(
        "押すと遠ざかるボタン",
        "天気を外す天気予報",
        "寝るほど増える目覚まし",
        "四枚目",
        "五枚目",
      ),
    );
  claimResponse = async () => Response.json({ count: 5 });
  deleteResponse = async () => new Response(null, { status: 204 });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    calls.push({ method, path: url.pathname });
    if (url.pathname === `/api/pots/${potId}/guest-session`) {
      return deleteResponse();
    }
    if (url.pathname === `/api/pots/${potId}/handover`) {
      return method === "POST" ? claimResponse() : handoverResponse();
    }
    return Response.json({ error: "Not Found" }, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderRegister() {
  const router = createAppRouter(
    createMemoryHistory({ initialEntries: [`/pots/${potId}/register`] }),
  );
  render(<App router={router} />);
  return router;
}

describe("S-08 登録の案内（ゲスト）", () => {
  it("引き継がれる札の枚数と、先頭3枚のタイトル、残りの枚数を出す", async () => {
    renderRegister();

    expect(await screen.findByText("引き継がれる札 5枚")).toBeInTheDocument();
    const titles = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(titles).toEqual([
      "押すと遠ざかるボタン",
      "天気を外す天気予報",
      "寝るほど増える目覚まし",
    ]);
    expect(screen.getByText("ほか2枚")).toBeInTheDocument();
  });

  it("3枚以下のときは「ほか」を出さない", async () => {
    handoverResponse = async () => Response.json(cardsOf("一枚目", "二枚目"));

    renderRegister();

    expect(await screen.findByText("引き継がれる札 2枚")).toBeInTheDocument();
    expect(screen.queryByText(/^ほか/)).not.toBeInTheDocument();
  });

  it("GitHub と Google のログインボタンを出し、押すと S-08 へ戻し、新規ユーザーも設定画面を経由しない", async () => {
    renderRegister();
    await screen.findByText("引き継がれる札 5枚");

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: `/pots/${potId}/register?login=success`,
      errorCallbackURL: `/login?returnTo=${encodeURIComponent(`/pots/${potId}/register`)}`,
      newUserCallbackURL: `/pots/${potId}/register?login=success`,
    });
  });

  it("札が消える旨の注記を出す", async () => {
    renderRegister();

    expect(await screen.findByText("登録しない札は、鍋が閉じると消えます。")).toBeInTheDocument();
  });

  it("「登録せずに終わる」は、ゲストの Cookie を消してから、トップへ移る", async () => {
    const router = renderRegister();
    fireEvent.click(await screen.findByRole("button", { name: "登録せずに終わる" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(calls).toContainEqual({ method: "DELETE", path: `/api/pots/${potId}/guest-session` });
  });

  it("Cookie を消せなくても、トップへ移る", async () => {
    deleteResponse = async () => {
      throw new Error("offline");
    };
    const router = renderRegister();

    fireEvent.click(await screen.findByRole("button", { name: "登録せずに終わる" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("開いただけでは、引き継がない", async () => {
    renderRegister();
    await screen.findByText("引き継がれる札 5枚");

    expect(calls.filter(({ method }) => method === "POST")).toEqual([]);
  });

  it("ログイン状態の確認中は、札を取りに行かない", async () => {
    keepSessionPending();

    renderRegister();

    expect(await screen.findByRole("status")).toHaveTextContent("読み込み中");
    expect(calls.filter(({ path }) => path.endsWith("/handover"))).toEqual([]);
  });

  it("ログイン状態を確かめられなかったときは、未ログインとみなさず、再確認を出す", async () => {
    failSessionCheck();

    renderRegister();

    expect(await screen.findByText("ログイン状態を確認できませんでした。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "GitHub でログイン" })).not.toBeInTheDocument();
  });

  it.each([
    ["404", 404, "札を引き継げません。"],
    ["409", 409, "まだ引き継げません。"],
    ["500", 500, "引き継げる札を読み込めませんでした。"],
  ])("札の取得が %s なら、理由を伝え、ログインボタンは出さない", async (_name, status, message) => {
    handoverResponse = async () => Response.json({ error: "x" }, { status });

    renderRegister();

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "GitHub でログイン" })).not.toBeInTheDocument();
  });

  it("札の取得に失敗したら、もう一度読み込める", async () => {
    handoverResponse = async () => Response.json({ error: "x" }, { status: 500 });
    renderRegister();
    await screen.findByRole("alert");
    handoverResponse = async () => Response.json(cardsOf("一枚目"));

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(await screen.findByText("引き継がれる札 1枚")).toBeInTheDocument();
  });
});

describe("S-08 登録の案内（登録して戻ったあと）", () => {
  beforeEach(() => logInAs("太郎"));

  it("ログインボタンの代わりに、引き継ぐボタンを出す", async () => {
    renderRegister();

    expect(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "GitHub でログイン" })).not.toBeInTheDocument();
  });

  it("ボタンを押すと引き継ぎ、枚数と手札置き場へのリンクを出す", async () => {
    renderRegister();

    fireEvent.click(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));

    expect(await screen.findByText("5枚の札を、手札置き場に引き継ぎました。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "手札置き場へ" })).toHaveAttribute("href", "/cards");
    expect(calls.filter(({ method }) => method === "POST")).toEqual([
      { method: "POST", path: `/api/pots/${potId}/handover` },
    ]);
  });

  it("引き継いだあとに、札を取り直さない（取り直すと 404 になり、成功の表示が消える）", async () => {
    renderRegister();
    fireEvent.click(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));
    await screen.findByText("5枚の札を、手札置き場に引き継ぎました。");
    handoverResponse = async () => Response.json({ error: "Not Found" }, { status: 404 });

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(screen.getByText("5枚の札を、手札置き場に引き継ぎました。")).toBeInTheDocument();
  });

  it("素早く2回押しても、1回しか送らない", async () => {
    claimResponse = () => new Promise(() => {});
    renderRegister();
    const button = await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(calls.filter(({ method }) => method === "POST")).toHaveLength(1));
  });

  it.each([
    ["401", 401, "ログインが切れました。"],
    ["404", 404, "引き継げませんでした。この端末のゲストではない"],
    ["409", 409, "すでにこのアカウントで参加しています。"],
    ["429", 429, "操作が多すぎます。"],
    ["500", 500, "うまくいきませんでした。"],
  ])("引き継ぎが %s なら、理由を伝え、押し直せる", async (_name, status, message) => {
    claimResponse = async () => Response.json({ error: "x" }, { status });
    renderRegister();

    fireEvent.click(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "5枚を手札置き場に引き継ぐ" })).toBeEnabled();
  });
  it("引き継ぎ先のアカウント名を、押す前に出す", async () => {
    renderRegister();

    expect(await screen.findByText("「太郎」のアカウントに引き継ぎます。")).toBeInTheDocument();
  });

  it("成功したら、手札置き場の一覧を取り直し、鍋との接続をつなぎ直す", async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderRegister();
    await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" });
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
    const before = FakeWebSocket.instances.length;

    fireEvent.click(screen.getByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));

    await screen.findByText("5枚の札を、手札置き場に引き継ぎました。");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["cards"] });
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(before));
  });

  it("引き継ぎの通信中に回線が復帰して、札の取得が 404 になっても、成功を出し、後処理も行う", async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    let finishClaim: () => void = () => {};
    claimResponse = () =>
      new Promise((resolve) => {
        finishClaim = () => resolve(Response.json({ count: 5 }));
      });
    renderRegister();
    fireEvent.click(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));
    handoverResponse = async () => Response.json({ error: "Not Found" }, { status: 404 });

    await waitFor(() => expect(calls.some(({ method }) => method === "POST")).toBe(true));
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => finishClaim());

    expect(await screen.findByText("5枚の札を、手札置き場に引き継ぎました。")).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["cards"] });
  });

  it("引き継ぎが 401 のときは、ログイン状態を取り直す", async () => {
    refetchSession.mockClear();
    claimResponse = async () => Response.json({ error: "Unauthorized" }, { status: 401 });
    renderRegister();

    fireEvent.click(await screen.findByRole("button", { name: "5枚を手札置き場に引き継ぐ" }));

    await screen.findByRole("alert");
    expect(refetchSession).toHaveBeenCalled();
  });
});
