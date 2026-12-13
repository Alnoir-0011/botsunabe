import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs, refetchSession } from "@test/client/authClient.ts";
import { findToast } from "@test/client/toast.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import type { Card } from "@/client/lib/cardsApi.ts";
import { createAppRouter } from "@/client/router.ts";

const pageSize = 20;

let stored: Card[];
let failWith: number | "network" | undefined;
let failReadsWith: number | undefined;
let holdWrites: Promise<void> | undefined;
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
  if (method !== "GET") {
    await holdWrites;
  }
  if (method === "GET") {
    const start = Number(url.searchParams.get("cursor") ?? 0);
    const page = stored.slice(start, start + pageSize);
    const next = start + pageSize;
    return respond({
      status: 200,
      body: { cards: page, nextCursor: next < stored.length ? String(next) : null },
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
  holdWrites = undefined;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  logInAs("Taro");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderStash() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/"] }));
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

    expect(screen.getByRole("link", { name: "履歴を見る" })).toHaveAttribute("href", "/history");
  });

  it("札がないときは、その旨を伝える", async () => {
    await renderStash();

    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
  });

  it("札のタイトル、説明、理由を出す", async () => {
    stored = [makeCard(1)];

    await renderStash();

    expect(await main().findByRole("heading", { level: 2, name: "札1" })).toBeInTheDocument();
    expect(main().getByText("説明1")).toBeInTheDocument();
    expect(main().getByText("理由1")).toBeInTheDocument();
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

  it("作成の画面には、削除を出さない", async () => {
    await renderStash();

    const form = await openCreate();

    expect(form.queryByRole("button", { name: "削除する" })).not.toBeInTheDocument();
  });

  it("削除は、確認を挟んでから行う", async () => {
    const form = await openEdit();

    fireEvent.click(form.getByRole("button", { name: "削除する" }));
    expect(writes()).toEqual([]);
    fireEvent.click(form.getByRole("button", { name: "本当に削除する" }));

    expect(await findToast("削除しました。")).toBeInTheDocument();
    expect(writes()).toEqual([{ method: "DELETE", path: "/api/cards/id-1", body: undefined }]);
    expect(await main().findByText(/まだ札がありません/)).toBeInTheDocument();
  });

  it("削除をやめると、札を残す", async () => {
    const form = await openEdit();

    fireEvent.click(form.getByRole("button", { name: "削除する" }));
    fireEvent.click(form.getByRole("button", { name: "やめる" }));

    expect(form.getByRole("button", { name: "削除する" })).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("削除の対象がすでに無くても、削除できたものとして閉じる", async () => {
    const form = await openEdit();
    failWith = 404;

    fireEvent.click(form.getByRole("button", { name: "削除する" }));
    fireEvent.click(form.getByRole("button", { name: "本当に削除する" }));

    expect(await findToast("削除しました。")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "札を編集" })).toBeNull());
  });

  it("札が見つからないときは、その旨を伝える", async () => {
    const form = await openEdit();
    failWith = 404;

    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("この札は見つかりませんでした。");
  });
});
