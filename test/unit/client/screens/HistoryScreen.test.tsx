import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs, refetchSession } from "@test/client/authClient.ts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";
import type { HistoryPage, HistoryRecordView } from "@/shared/pot-record.ts";

const pageSize = 20;

const idOf = (index: number) => index.toString(16).padStart(64, "0");

// ローカル時間で組むのは、表示がブラウザのローカル時間で、実行する環境のタイムゾーンに左右されないようにするため。
// 年を今年にするのは、今年の鍋は年を省く仕様のため
const thisYear = new Date().getFullYear();
const closedOn = (month: number, day: number) => new Date(thisYear, month - 1, day, 12).getTime();

function makeRecord(index: number): HistoryRecordView {
  return {
    id: idOf(index),
    closedAt: closedOn(12, 28 - index),
    dishes: [{ round: 1, title: `一品${index}` }],
  };
}

let stored: HistoryRecordView[];
let failWith: number | undefined;
let failLaterPagesWith: number | undefined;
let requested: string[];

beforeEach(() => {
  stored = [];
  failWith = undefined;
  failLaterPagesWith = undefined;
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      requested.push(url.pathname + url.search);
      const cursor = url.searchParams.get("cursor");
      const status = failWith ?? (cursor === null ? undefined : failLaterPagesWith);
      if (status !== undefined) {
        return new Response(null, { status });
      }
      const start = Number(cursor ?? 0);
      const next = start + pageSize;
      const body: HistoryPage = {
        records: stored.slice(start, next),
        nextCursor: next < stored.length ? String(next) : null,
        total: stored.length,
      };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  logInAs("Taro");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderHistory() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/history"] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "履歴" });
  return router;
}

const main = () => within(screen.getByRole("main"));

describe("履歴（S-09）", () => {
  it("参加した鍋を、日付と一品の名前で、受け取った順（新しい順）に並べる", async () => {
    stored = [makeRecord(1), makeRecord(2)];

    await renderHistory();

    const items = await main().findAllByRole("link", { name: /一品/ });
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/12月27日（[日月火水木金土]）/);
    expect(items[0]).toHaveTextContent("一品1");
    expect(items[1]).toHaveTextContent(/12月26日（[日月火水木金土]）/);
    expect(items[1]).toHaveTextContent("一品2");
  });

  it("1つの鍋の一品は、ラウンド順に、すべて並べる", async () => {
    stored = [
      {
        id: idOf(1),
        closedAt: closedOn(12, 20),
        dishes: [
          { round: 1, title: "最初の一品" },
          { round: 2, title: "次の一品" },
          { round: 3, title: "最後の一品" },
        ],
      },
    ];

    await renderHistory();

    const link = await main().findByRole("link", { name: /最初の一品/ });
    expect(
      within(link)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["最初の一品", "次の一品", "最後の一品"]);
  });

  it("一品がない鍋は「一品なし」と出す", async () => {
    stored = [{ id: idOf(1), closedAt: closedOn(12, 20), dishes: [] }];

    await renderHistory();

    expect(await main().findByRole("link", { name: /一品なし/ })).toBeInTheDocument();
  });

  it("各行から、その鍋の記録（S-10）へ移れる", async () => {
    stored = [makeRecord(1)];

    await renderHistory();

    expect(await main().findByRole("link", { name: /一品1/ })).toHaveAttribute(
      "href",
      `/history/${idOf(1)}`,
    );
  });

  it("履歴がなければ、その旨を伝える", async () => {
    await renderHistory();

    expect(await main().findByText(/まだ履歴がありません/)).toBeInTheDocument();
  });

  it("20件ずつ読み込み、「もっと見る」で続きを足す。続きがなければボタンを出さない", async () => {
    stored = Array.from({ length: 25 }, (_, index) => makeRecord(index + 1));

    await renderHistory();
    await main().findByRole("link", { name: /一品1$/ });
    expect(main().getAllByRole("link", { name: /一品/ })).toHaveLength(20);
    fireEvent.click(main().getByRole("button", { name: "もっと見る" }));

    await waitFor(() => expect(main().getAllByRole("link", { name: /一品/ })).toHaveLength(25));
    expect(main().queryByRole("button", { name: "もっと見る" })).not.toBeInTheDocument();
    expect(requested.at(-1)).toBe("/api/history?cursor=20");
  });

  it("20件以下なら、「もっと見る」を出さない", async () => {
    stored = [makeRecord(1)];

    await renderHistory();
    await main().findByRole("link", { name: /一品1/ });

    expect(main().queryByRole("button", { name: "もっと見る" })).not.toBeInTheDocument();
  });

  it("読み込みに失敗したときは、もう一度読み込める", async () => {
    stored = [makeRecord(1)];
    failWith = 500;
    await renderHistory();
    expect(await main().findByRole("alert")).toHaveTextContent("履歴を読み込めませんでした。");

    failWith = undefined;
    fireEvent.click(main().getByRole("button", { name: "もう一度読み込む" }));

    expect(await main().findByRole("link", { name: /一品1/ })).toBeInTheDocument();
    expect(main().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("続きの読み込みに失敗しても、読み込み済みの履歴は残し、続きを読み込み直せる", async () => {
    stored = Array.from({ length: 25 }, (_, index) => makeRecord(index + 1));
    await renderHistory();
    await main().findByRole("link", { name: /一品1$/ });
    failLaterPagesWith = 500;

    fireEvent.click(main().getByRole("button", { name: "もっと見る" }));

    expect(await main().findByRole("alert")).toHaveTextContent("続きを読み込めませんでした。");
    expect(main().getAllByRole("link", { name: /一品/ })).toHaveLength(20);
    failLaterPagesWith = undefined;
    fireEvent.click(main().getByRole("button", { name: "もっと見る" }));
    await waitFor(() => expect(main().getAllByRole("link", { name: /一品/ })).toHaveLength(25));
  });

  it("401 のときは、ログインが切れたことを伝え、セッションを取り直す", async () => {
    failWith = 401;

    await renderHistory();

    expect(await main().findByRole("alert")).toHaveTextContent("ログインが切れました");
    await waitFor(() => expect(refetchSession).toHaveBeenCalled());
  });

  it("左上に、手札置き場へ戻るリンクがある（矢印は読み上げの名前に含めない）", async () => {
    await renderHistory();

    const link = await main().findByRole("link", { name: "手札置き場" });

    expect(link).toHaveAttribute("href", "/cards");
    expect(link).toHaveTextContent("←");
  });

  it("見出しの下に、囲んだ鍋の回数を出す", async () => {
    stored = Array.from({ length: 25 }, (_, index) => makeRecord(index + 1));

    await renderHistory();

    expect(await main().findByText("囲んだ鍋 25回")).toBeInTheDocument();
  });

  it("鍋が0回でも、回数を出す", async () => {
    await renderHistory();

    expect(await main().findByText("囲んだ鍋 0回")).toBeInTheDocument();
  });

  it("最初の読み込みが終わるまでは、回数を出さない", async () => {
    await renderHistory();

    expect(main().queryByText(/囲んだ鍋/)).not.toBeInTheDocument();
    await main().findByText("囲んだ鍋 0回");
  });

  it("いちばん新しい鍋の行だけ、枠をオレンジにする（デザインどおり）", async () => {
    stored = [makeRecord(1), makeRecord(2)];

    await renderHistory();

    const [first, second] = await main().findAllByRole("link", { name: /一品/ });
    expect(first).toHaveClass("border-accent");
    expect(second).not.toHaveClass("border-accent");
  });
});
