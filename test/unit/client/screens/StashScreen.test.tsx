import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs, refetchSession } from "@test/client/authClient.ts";
import { findToast } from "@test/client/toast.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { App } from "@/client/App.tsx";
import type { Card } from "@/client/lib/cardsApi.ts";
import { createAppRouter } from "@/client/router.ts";

const pageSize = 20;

let stored: Card[];
let failWith: number | "network" | undefined;
let failReadsWith: number | undefined;
let failWritesWith: number | "network" | undefined;
let confirmSpy: MockInstance<typeof window.confirm>;
let holdWrites: Promise<void> | undefined;
let holdReads: Promise<void> | undefined;
let calls: { method: string; path: string; body: unknown }[];

function makeCard(index: number): Card {
  return {
    id: `id-${index}`,
    title: `札${index}`,
    description: `説明${index}`,
    reason: `理由${index}`,
  };
}

function respond(init: { status: number; body?: unknown }) {
  return new Response(init.body === undefined ? null : JSON.stringify(init.body), {
    status: init.status,
  });
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  calls.push({ method, path: url.pathname + url.search, body });
  if (failWith === "network") {
    throw new TypeError("network");
  }
  if (failWith !== undefined) {
    return respond({ status: failWith });
  }
  const id = url.pathname.split("/")[3];
  if (method === "GET" && failReadsWith !== undefined) {
    return respond({ status: failReadsWith });
  }
  if (method !== "GET" && failWritesWith !== undefined) {
    if (failWritesWith === "network") {
      throw new TypeError("network");
    }
    return respond({ status: failWritesWith });
  }
  if (method !== "GET") {
    await holdWrites;
  }
  if (method === "GET") {
    await holdReads;
    const start = Number(url.searchParams.get("cursor") ?? 0);
    const page = stored.slice(start, start + pageSize);
    const next = start + pageSize;
    return respond({
      status: 200,
      body: {
        cards: page,
        nextCursor: next < stored.length ? String(next) : null,
        total: stored.length,
      },
    });
  }
  if (method === "POST") {
    stored = [{ id: `new-${stored.length}`, ...body }, ...stored];
    return respond({ status: 201, body: {} });
  }
  if (method === "PUT") {
    stored = stored.map((card) => (card.id === id ? { id, ...body } : card));
    return respond({ status: 200, body: {} });
  }
  stored = stored.filter((card) => card.id !== id);
  return respond({ status: 204 });
}

beforeEach(() => {
  stored = [];
  failWith = undefined;
  failReadsWith = undefined;
  failWritesWith = undefined;
  holdWrites = undefined;
  holdReads = undefined;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
  logInAs("Taro");
});

afterEach(() => {
  confirmSpy.mockRestore();
  vi.unstubAllGlobals();
});

async function renderStash() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/cards"] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "手札置き場" });
  return router;
}

const main = () => within(screen.getByRole("main"));
const dialog = (name: string) => screen.findByRole("dialog", { name });
const writes = () => calls.filter((call) => call.method !== "GET");

function fill(scope: ReturnType<typeof within>, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(scope.getByLabelText(label), { target: { value } });
  }
}

async function openCreate() {
  fireEvent.click(await main().findByRole("button", { name: "札を作る" }));
  return within(await dialog("札を作る"));
}

describe("手札置き場の一覧", () => {
  it("ログイン中は、ログインのボタンを出さない", async () => {
    await renderStash();
    await main().findByText(/まだ札がありません/);

    expect(screen.queryAllByRole("button", { name: /でログイン/ })).toEqual([]);
  });

  it("失敗していなければ、何も伝えない", async () => {
    stored = [makeCard(1)];

    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札1" });

    expect(main().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("履歴への入口がある", async () => {
    await renderStash();

    expect(screen.getByRole("link", { name: "履歴を見る →" })).toHaveAttribute("href", "/history");
  });

  it("「札を作る」の装飾の「＋」は、読み上げの名前に含めない", async () => {
    await renderStash();

    const button = main().getByRole("button", { name: "札を作る" });

    expect(button).toHaveTextContent("＋");
    expect(button).toHaveAccessibleName("札を作る");
  });

  it("札の内容が OpenAI に送られる注記を、「札を作る」の下に常に出す", async () => {
    await renderStash();

    const button = main().getByRole("button", { name: "札を作る" });
    const note = await main().findByText("札の内容は、煮込むときにOpenAIへ送られます");

    expect(button.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("読み込みに失敗していても、OpenAI に送られる注記を出す", async () => {
    failWith = 500;

    await renderStash();
    await main().findByRole("alert");

    expect(main().getByText("札の内容は、煮込むときにOpenAIへ送られます")).toBeInTheDocument();
  });

  it("貯めてある札の枚数を、見出しの下に出す", async () => {
    stored = [makeCard(1), makeCard(2), makeCard(3)];

    await renderStash();

    expect(await main().findByText("貯めてある札 3枚")).toBeInTheDocument();
  });

  it("札が0枚でも、枚数を出す", async () => {
    await renderStash();

    expect(await main().findByText("貯めてある札 0枚")).toBeInTheDocument();
  });

  it("最初の読み込みが終わるまでは、枚数を出さない", async () => {
    stored = [makeCard(1)];
    let release: () => void = () => {};
    holdReads = new Promise((resolve) => {
      release = resolve;
    });

    await renderStash();

    expect(main().queryByText(/貯めてある札/)).not.toBeInTheDocument();
    release();
    expect(await main().findByText("貯めてある札 1枚")).toBeInTheDocument();
  });

  it("読み込みに失敗して一覧が無いときは、枚数を出さない", async () => {
    stored = [makeCard(1)];
    failWith = 500;

    await renderStash();
    await main().findByRole("alert");

    expect(main().queryByText(/貯めてある札/)).not.toBeInTheDocument();
  });

  it("札を作ると、枚数が増える", async () => {
    stored = [makeCard(1)];
    await renderStash();
    await main().findByText("貯めてある札 1枚");
    const form = await openCreate();

    fill(form, { タイトル: "a", 一言説明: "b", 没になった理由: "c" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(main().getByText("貯めてある札 2枚")).toBeInTheDocument());
  });

  it("札を削除すると、枚数が減る", async () => {
    stored = [makeCard(1), makeCard(2)];
    await renderStash();
    await main().findByText("貯めてある札 2枚");

    fireEvent.click(main().getByRole("button", { name: "札1を削除" }));

    await waitFor(() => expect(main().getByText("貯めてある札 1枚")).toBeInTheDocument());
  });

  it("複数ページ読み込んだあとは、最新のページの枚数を使う", async () => {
    stored = Array.from({ length: 25 }, (_, i) => makeCard(i));
    await renderStash();
    await main().findByText("貯めてある札 25枚");
    stored = [...stored, makeCard(25)];

    fireEvent.click(main().getByRole("button", { name: "もっと見る" }));

    expect(await main().findByText("貯めてある札 26枚")).toBeInTheDocument();
  });

  it("札がないときは、その旨を伝える", async () => {
    await renderStash();

    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
  });

  it("札のタイトルと一言説明を出す", async () => {
    stored = [makeCard(1)];

    await renderStash();

    expect(await main().findByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
    expect(main().getByText("説明1")).toBeInTheDocument();
  });

  it("カードに、没になった理由の本文を出さない", async () => {
    stored = [makeCard(1)];

    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札1" });

    expect(main().queryByText("理由1")).not.toBeInTheDocument();
  });

  it("カードに、「没になった理由」の見出しを出さない", async () => {
    stored = [makeCard(1)];

    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札1" });

    expect(main().queryByText("没になった理由")).not.toBeInTheDocument();
  });

  it("カードのボタンは、「編集」と「削除」の2つだけ", async () => {
    stored = [makeCard(1)];

    await renderStash();
    const card = within(await main().findByRole("listitem"));

    expect(card.getAllByRole("button")).toHaveLength(2);
    expect(card.getByRole("button", { name: "札1を編集" })).toHaveTextContent("編集");
    expect(card.getByRole("button", { name: "札1を削除" })).toHaveTextContent("削除");
  });

  it("札の文に HTML があっても、そのまま文字として出す", async () => {
    stored = [{ ...makeCard(1), description: "<img src=x alt=injected>" }];

    await renderStash();

    expect(await main().findByText("<img src=x alt=injected>")).toBeInTheDocument();
    expect(screen.queryByAltText("injected")).not.toBeInTheDocument();
  });

  it("20件ずつ読み込み、「もっと見る」で続きを足す", async () => {
    stored = Array.from({ length: 25 }, (_, i) => makeCard(i));

    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札0" });

    expect(main().getAllByRole("heading", { level: 2 })).toHaveLength(20);
    fireEvent.click(main().getByRole("button", { name: "もっと見る" }));
    await main().findByRole("heading", { level: 2, name: "札24" });
    expect(main().getAllByRole("heading", { level: 2 })).toHaveLength(25);
    expect(main().queryByRole("button", { name: "もっと見る" })).not.toBeInTheDocument();
  });

  it("20件ちょうどなら「もっと見る」を出さない", async () => {
    stored = Array.from({ length: 20 }, (_, i) => makeCard(i));

    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札0" });

    expect(main().queryByRole("button", { name: "もっと見る" })).not.toBeInTheDocument();
  });

  it("ログインが切れていたら、その旨を伝えてセッションを取り直す", async () => {
    failReadsWith = 401;

    await renderStash();

    expect(await main().findByRole("alert")).toHaveTextContent("ログインが切れました。");
    expect(refetchSession).toHaveBeenCalled();
  });

  it("保存のあとの取り直しに失敗したら、古い一覧を残したまま伝える", async () => {
    stored = [makeCard(1)];
    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札1" });
    const form = await openCreate();
    fill(form, { タイトル: "a", 一言説明: "b", 没になった理由: "c" });
    failReadsWith = 500;

    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    // waitFor にするのは、モーダルが開いている間は、main が支援技術から隠されているため
    await waitFor(() =>
      expect(main().getByRole("alert")).toHaveTextContent("最新の札を読み込めませんでした。"),
    );
    expect(main().getByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
  });

  it("読み込みに失敗したら伝え、もう一度読み込める", async () => {
    stored = [makeCard(1)];
    failWith = 500;
    await renderStash();
    expect(await main().findByRole("alert")).toHaveTextContent("札を読み込めませんでした。");

    failWith = undefined;
    fireEvent.click(main().getByRole("button", { name: "もう一度読み込む" }));

    expect(await main().findByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
  });
});

describe("没鍋を開く入口", () => {
  const openPotLink = () => main().getByRole("link", { name: "没鍋を開く" });

  it("札が0枚でも、没鍋を開くリンクを出す", async () => {
    await renderStash();
    await main().findByText(/まだ札がありません/);

    expect(openPotLink()).toHaveAttribute("href", "/pots/new");
  });

  it("読み込み中も、没鍋を開くリンクを出す", async () => {
    let release: () => void = () => {};
    holdReads = new Promise((resolve) => {
      release = resolve;
    });

    await renderStash();

    expect(main().getByRole("status")).toBeInTheDocument();
    expect(openPotLink()).toHaveAttribute("href", "/pots/new");
    release();
    await main().findByText(/まだ札がありません/);
  });

  it("読み込みに失敗していても、没鍋を開くリンクを出す", async () => {
    failWith = 500;

    await renderStash();
    await main().findByRole("alert");

    expect(openPotLink()).toHaveAttribute("href", "/pots/new");
  });

  it("札の一覧より後ろに、没鍋を開くリンクを置く", async () => {
    stored = [makeCard(1)];

    await renderStash();
    const list = await main().findByRole("list");

    expect(
      list.compareDocumentPosition(openPotLink()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("「もっと見る」より後ろに、没鍋を開くリンクを置く", async () => {
    stored = Array.from({ length: 25 }, (_, i) => makeCard(i));

    await renderStash();
    const more = await main().findByRole("button", { name: "もっと見る" });

    expect(
      more.compareDocumentPosition(openPotLink()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("札の作成", () => {
  it("札が OpenAI に送られることを、作成画面に書く", async () => {
    await renderStash();

    const form = await openCreate();

    expect(form.getByText(/OpenAI に送られます/)).toBeInTheDocument();
  });

  it("保存すると、閉じて、一覧に出し、トーストで伝える", async () => {
    await renderStash();
    const form = await openCreate();

    fill(form, { タイトル: " 没鍋 ", 一言説明: "煮込む", 没になった理由: "時間" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await findToast("保存しました。")).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/api/cards",
        body: { title: "没鍋", description: "煮込む", reason: "時間" },
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を作る" })).not.toBeInTheDocument(),
    );
    expect(await main().findByRole("heading", { level: 2, name: "没鍋" })).toBeInTheDocument();
  });

  it("空の項目は、入力欄の隣に伝え、送らない", async () => {
    await renderStash();
    const form = await openCreate();

    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByText("タイトルを入力してください。")).toBeInTheDocument();
    expect(form.getByText("一言説明を入力してください。")).toBeInTheDocument();
    expect(form.getByText("没になった理由を入力してください。")).toBeInTheDocument();
    expect(form.getByLabelText("タイトル")).toHaveAccessibleDescription(
      "タイトルを入力してください。",
    );
    expect(writes()).toEqual([]);
  });

  it("文字数を超えた項目は、送らない", async () => {
    await renderStash();
    const form = await openCreate();

    fill(form, { タイトル: "あ".repeat(41), 一言説明: "説明", 没になった理由: "理由" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByText(/タイトルは40文字以内/)).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("タイトルの使えない文字は、改行も含めて伝える", async () => {
    await renderStash();
    const form = await openCreate();

    // 改行でなくタブにするのは、jsdom の input が値から改行を取り除くため
    fill(form, { タイトル: "a\tb", 一言説明: "説明", 没になった理由: "理由" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByText(/タイトルに、改行や使えない文字/)).toBeInTheDocument();
  });

  it("入力した文字数を出す", async () => {
    await renderStash();
    const form = await openCreate();

    fill(form, { タイトル: "🍲🍲" });

    expect(form.getByText("2 / 40")).toBeInTheDocument();
  });

  it("保存に失敗したら、画面の中に伝え、閉じない", async () => {
    await renderStash();
    const form = await openCreate();
    failWith = 500;

    fill(form, { タイトル: "a", 一言説明: "b", 没になった理由: "c" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("保存できませんでした。");
    expect(screen.getByRole("dialog", { name: "札を作る" })).toBeInTheDocument();
  });

  it("ログインが切れていたら、その旨を伝えてセッションを取り直す", async () => {
    await renderStash();
    const form = await openCreate();
    failWith = 401;

    fill(form, { タイトル: "a", 一言説明: "b", 没になった理由: "c" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("ログインが切れました。");
    expect(refetchSession).toHaveBeenCalled();
  });

  it("文字数のカウンターは、前後の空白を除いて数える", async () => {
    await renderStash();
    const form = await openCreate();

    fill(form, { タイトル: "  ab  " });

    expect(form.getByText("2 / 40")).toBeInTheDocument();
  });

  it("保存中に閉じて別の札を開いても、前の保存の完了で閉じられない", async () => {
    stored = [makeCard(1), makeCard(2)];
    let release: () => void = () => {};
    holdWrites = new Promise((resolve) => {
      release = resolve;
    });
    await renderStash();
    fireEvent.click(await main().findByRole("button", { name: "札1を編集" }));
    const first = within(await dialog("札を編集"));
    fireEvent.click(first.getByRole("button", { name: "保存する" }));
    fireEvent.keyDown(first.getByLabelText("タイトル"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "札を編集" })).toBeNull());
    fireEvent.click(main().getByRole("button", { name: "札2を編集" }));
    await dialog("札を編集");

    release();

    expect(await findToast("保存しました。")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "札を編集" })).toBeInTheDocument();
    expect(screen.getByLabelText("タイトル")).toHaveValue("札2");
  });

  it("ユーザーが直接入れ替わったら、前の人の札が入ったモーダルを閉じる", async () => {
    stored = [makeCard(1)];
    await renderStash();
    fireEvent.click(await main().findByRole("button", { name: "札1を編集" }));
    await dialog("札を編集");

    act(() => logInAs("Hanako"));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "札を編集" })).toBeNull());
  });

  it("キャンセルすると、送らずに閉じる", async () => {
    await renderStash();
    const form = await openCreate();

    fireEvent.click(form.getByRole("button", { name: "キャンセル" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を作る" })).not.toBeInTheDocument(),
    );
    expect(writes()).toEqual([]);
  });

  it("作成の画面には、削除を出さない", async () => {
    await renderStash();

    const form = await openCreate();

    expect(form.queryByRole("button", { name: "削除する" })).not.toBeInTheDocument();
  });
});

describe("札の編集", () => {
  async function openEdit() {
    stored = [makeCard(1)];
    await renderStash();
    fireEvent.click(await main().findByRole("button", { name: "札1を編集" }));
    return within(await dialog("札を編集"));
  }

  it("今の中身を入れた状態で開く", async () => {
    const form = await openEdit();

    expect(form.getByLabelText("タイトル")).toHaveValue("札1");
    expect(form.getByLabelText("一言説明")).toHaveValue("説明1");
    expect(form.getByLabelText("没になった理由")).toHaveValue("理由1");
  });

  it("保存すると、その札を書き換える", async () => {
    const form = await openEdit();

    fill(form, { タイトル: "新しい札" });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await findToast("保存しました。")).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "PUT",
        path: "/api/cards/id-1",
        body: { title: "新しい札", description: "説明1", reason: "理由1" },
      },
    ]);
    expect(await main().findByRole("heading", { level: 2, name: "新しい札" })).toBeInTheDocument();
  });

  it("編集の画面には、削除を出さない", async () => {
    const form = await openEdit();

    expect(form.queryByRole("button", { name: /削除/ })).not.toBeInTheDocument();
  });

  it("札が見つからないときは、その旨を伝える", async () => {
    const form = await openEdit();
    failWith = 404;

    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("この札は見つかりませんでした。");
  });
});

describe("札の削除", () => {
  async function renderWithCard() {
    stored = [makeCard(1)];
    await renderStash();
    await main().findByRole("heading", { level: 2, name: "札1" });
  }

  const deleteButton = () => main().getByRole("button", { name: "札1を削除" });

  it("押すと、札のタイトルを入れて確認する", async () => {
    await renderWithCard();

    fireEvent.click(deleteButton());

    expect(confirmSpy).toHaveBeenCalledWith("「札1」を削除しますか？");
  });

  it("確認で OK なら、その札を削除して、トーストで伝え、一覧から消す", async () => {
    await renderWithCard();

    fireEvent.click(deleteButton());

    expect(await findToast("削除しました。")).toBeInTheDocument();
    expect(writes()).toEqual([{ method: "DELETE", path: "/api/cards/id-1", body: undefined }]);
    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
  });

  it("確認でキャンセルなら、送らずに札を残す", async () => {
    await renderWithCard();
    confirmSpy.mockReturnValue(false);

    fireEvent.click(deleteButton());

    expect(writes()).toEqual([]);
    expect(main().getByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
    expect(screen.queryByText("削除しました。")).not.toBeInTheDocument();
  });

  it("削除のトーストは、一覧の取り直しを待たずに出す", async () => {
    await renderWithCard();
    let release: () => void = () => {};
    holdReads = new Promise((resolve) => {
      release = resolve;
    });

    fireEvent.click(deleteButton());

    expect(await findToast("削除しました。")).toBeInTheDocument();
    expect(main().getByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
    release();
    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
  });

  it("削除の対象がすでに無くても、削除できたものとして扱い、一覧を取り直す", async () => {
    await renderWithCard();
    stored = [];
    failWritesWith = 404;

    fireEvent.click(deleteButton());

    expect(await findToast("削除しました。")).toBeInTheDocument();
    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
    expect(main().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("削除に失敗したら、画面の中に伝え、札を残す", async () => {
    await renderWithCard();
    failWritesWith = 500;

    fireEvent.click(deleteButton());

    expect(await main().findByRole("alert")).toHaveTextContent("削除できませんでした。");
    expect(main().getByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
    expect(screen.queryByText("削除しました。")).not.toBeInTheDocument();
  });

  it("通信が失敗したときも、画面の中に伝える", async () => {
    await renderWithCard();
    failWritesWith = "network";

    fireEvent.click(deleteButton());

    expect(await main().findByRole("alert")).toHaveTextContent("削除できませんでした。");
  });

  it("ログインが切れていたら、その旨を伝えてセッションを取り直す", async () => {
    await renderWithCard();
    failWritesWith = 401;

    fireEvent.click(deleteButton());

    expect(await main().findByRole("alert")).toHaveTextContent("ログインが切れました。");
    expect(refetchSession).toHaveBeenCalled();
  });

  it("失敗のあとでもう一度削除して成功したら、失敗の表示を消す", async () => {
    await renderWithCard();
    failWritesWith = 500;
    fireEvent.click(deleteButton());
    await main().findByRole("alert");
    failWritesWith = undefined;

    fireEvent.click(deleteButton());

    expect(await findToast("削除しました。")).toBeInTheDocument();
    await waitFor(() => expect(main().queryByRole("alert")).not.toBeInTheDocument());
  });

  it("削除している間は、同じカードの「削除」を続けて押せない", async () => {
    await renderWithCard();
    let release: () => void = () => {};
    holdWrites = new Promise((resolve) => {
      release = resolve;
    });

    fireEvent.click(deleteButton());

    await waitFor(() => expect(deleteButton()).toBeDisabled());
    fireEvent.click(deleteButton());
    release();
    expect(await findToast("削除しました。")).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });

  describe("2枚の札があるとき", () => {
    async function renderWithTwoCards() {
      stored = [makeCard(1), makeCard(2)];
      await renderStash();
      await main().findByRole("heading", { level: 2, name: "札2" });
    }

    const deleteButtonOf = (title: string) =>
      main().getByRole("button", { name: `${title}を削除` });

    it("削除している間は、ほかの札の「削除」も押せず、送らず、確認も出さない", async () => {
      await renderWithTwoCards();
      let release: () => void = () => {};
      holdWrites = new Promise((resolve) => {
        release = resolve;
      });

      fireEvent.click(deleteButtonOf("札1"));

      await waitFor(() => expect(deleteButtonOf("札1")).toBeDisabled());
      expect(deleteButtonOf("札2")).toBeDisabled();
      fireEvent.click(deleteButtonOf("札2"));
      release();
      expect(await findToast("削除しました。")).toBeInTheDocument();
      expect(writes()).toEqual([{ method: "DELETE", path: "/api/cards/id-1", body: undefined }]);
      expect(confirmSpy).toHaveBeenCalledTimes(1);
    });

    it("削除が成功したら、残った札の「削除」がまた押せる", async () => {
      await renderWithTwoCards();
      let release: () => void = () => {};
      holdWrites = new Promise((resolve) => {
        release = resolve;
      });
      fireEvent.click(deleteButtonOf("札1"));
      await waitFor(() => expect(deleteButtonOf("札2")).toBeDisabled());

      release();

      await waitFor(() =>
        expect(main().queryByRole("heading", { level: 2, name: "札1" })).not.toBeInTheDocument(),
      );
      expect(deleteButtonOf("札2")).toBeEnabled();
    });

    it("削除に失敗したら、残った札の「削除」がまた押せる", async () => {
      // 現状の実装でも通るはずの、全札を disabled にする実装が失敗後に解除し忘れないための回帰テスト
      await renderWithTwoCards();
      failWritesWith = 500;

      fireEvent.click(deleteButtonOf("札1"));

      expect(await main().findByRole("alert")).toHaveTextContent("削除できませんでした。");
      expect(deleteButtonOf("札1")).toBeEnabled();
      expect(deleteButtonOf("札2")).toBeEnabled();
    });

    function cardOf(title: string) {
      const card = main().getByRole("heading", { level: 2, name: title }).closest("li");
      if (card === null) {
        throw new Error(`「${title}」のカードが見つかりません`);
      }
      return within(card);
    }

    const failures: [string, number | "network", string][] = [
      ["500", 500, "削除できませんでした。もう一度お試しください。"],
      ["通信の失敗", "network", "削除できませんでした。もう一度お試しください。"],
      ["401", 401, "ログインが切れました。ログインし直してください。"],
    ];

    it.each(failures)(
      "削除が %s で失敗したら、失敗した札のカードの中にだけ、失敗の表示を出す",
      async (_name, failure, message) => {
        await renderWithTwoCards();
        failWritesWith = failure;

        fireEvent.click(deleteButtonOf("札2"));

        const alert = await main().findByRole("alert");
        expect(alert).toHaveTextContent(message);
        expect(cardOf("札2").getByRole("alert")).toBe(alert);
        expect(cardOf("札1").queryByRole("alert")).not.toBeInTheDocument();
        expect(main().getAllByRole("alert")).toHaveLength(1);
      },
    );

    it("失敗した札が一覧の取り直しで無くなったら、失敗の表示も画面のどこにも残らない", async () => {
      await renderWithTwoCards();
      failWritesWith = 500;
      fireEvent.click(deleteButtonOf("札2"));
      await main().findByRole("alert");
      failWritesWith = undefined;
      stored = [makeCard(1)];

      fireEvent.click(main().getByRole("button", { name: "札1を編集" }));
      const form = within(await dialog("札を編集"));
      fireEvent.click(form.getByRole("button", { name: "保存する" }));

      await waitFor(() =>
        expect(main().queryByRole("heading", { level: 2, name: "札2" })).not.toBeInTheDocument(),
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("札1の削除に失敗したあと札2の削除を始めたら、札1の失敗の表示は、札2の通信が終わる前に消える", async () => {
      await renderWithTwoCards();
      failWritesWith = 500;
      fireEvent.click(deleteButtonOf("札1"));
      expect(await cardOf("札1").findByRole("alert")).toBeInTheDocument();
      failWritesWith = undefined;
      let release: () => void = () => {};
      holdWrites = new Promise((resolve) => {
        release = resolve;
      });

      fireEvent.click(deleteButtonOf("札2"));

      await waitFor(() => expect(deleteButtonOf("札2")).toBeDisabled());
      expect(main().queryByRole("alert")).not.toBeInTheDocument();
      release();
    });

    it("札1の削除に失敗したあと札2の削除に成功したら、トーストを出し、札2だけが一覧から消える", async () => {
      await renderWithTwoCards();
      failWritesWith = 500;
      fireEvent.click(deleteButtonOf("札1"));
      expect(await cardOf("札1").findByRole("alert")).toBeInTheDocument();
      failWritesWith = undefined;

      fireEvent.click(deleteButtonOf("札2"));

      expect(await findToast("削除しました。")).toBeInTheDocument();
      await waitFor(() =>
        expect(main().queryByRole("heading", { level: 2, name: "札2" })).not.toBeInTheDocument(),
      );
      expect(main().getByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
      expect(main().queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
