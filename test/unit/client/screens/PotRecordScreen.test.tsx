import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs, refetchSession } from "@test/client/authClient.ts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";
import type { PotRecordView } from "@/shared/pot-record.ts";

const recordId = "a".repeat(64);

const record: PotRecordView = {
  id: recordId,
  // ローカル時間で組むのは、表示がブラウザのローカル時間で、実行する環境のタイムゾーンに左右されないようにするため
  closedAt: new Date(new Date().getFullYear(), 11, 15, 12).getTime(),
  dishes: [
    {
      round: 1,
      title: "寝落ち会議室",
      tagline: "会議が長引くほど暗くなる",
      concept: "予定を過ぎると画面が暗くなる。",
      coreFeatures: ["画面が暗くなる", "声が小さくなる", "議事録は寝言"],
      yamiPoint: "偉い人から暗くなる",
      contents:
        "## 構想\n\n予定を過ぎると画面が暗くなる。\n\n## 主な機能\n\n- 画面が暗くなる\n- 声が小さくなる\n- 議事録は寝言\n\n## 闇ポイント\n\n偉い人から暗くなる",
      usedCard: { title: "太郎の札", description: "太郎の説明" },
    },
    {
      round: 2,
      title: "二品目の案",
      tagline: "二品目の一言",
      concept: "二品目の構想",
      coreFeatures: ["機能A", "機能B", "機能C"],
      yamiPoint: "二品目の闇",
      contents:
        "## 構想\n\n二品目の構想\n\n## 主な機能\n\n- 機能A\n- 機能B\n- 機能C\n\n## 闇ポイント\n\n二品目の闇",
      usedCard: null,
    },
  ],
};

let respondWith: { status: number; body?: unknown };
let requested: string[];

beforeEach(() => {
  requested = [];
  respondWith = { status: 200, body: record };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return new Response(
        respondWith.body === undefined ? null : JSON.stringify(respondWith.body),
        { status: respondWith.status },
      );
    }),
  );
  logInAs("Taro");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderRecord() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [`/history/${recordId}`] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: "鍋の記録" });
}

const main = () => within(screen.getByRole("main"));

describe("鍋の記録（S-10）", () => {
  it("見出しに、閉じた日付を「N月N日の鍋」で出す", async () => {
    await renderRecord();

    expect(await main().findByRole("heading", { level: 1, name: "12月15日の鍋" })).toBeVisible();
  });

  it("日付が分かるまでは、見出しを「鍋の記録」にする", async () => {
    await renderRecord();

    expect(main().getByRole("heading", { level: 1, name: "鍋の記録" })).toBeVisible();
    await main().findByRole("heading", { level: 1, name: "12月15日の鍋" });
  });

  it("「できた一品」の見出しの下に、完成した一品を、ラウンド順に並べる", async () => {
    await renderRecord();

    expect(await main().findByRole("heading", { level: 2, name: "できた一品" })).toBeVisible();
    const dishes = main().getAllByRole("heading", { level: 3 });
    expect(dishes.map((heading) => heading.textContent)).toEqual(["寝落ち会議室", "二品目の案"]);
  });

  it("一品は、実食と同じ内容（名前、一言、構想、主な機能、闇ポイント）を出す", async () => {
    await renderRecord();

    const list = await main().findByRole("list", { name: "できた一品" });
    // 直下の項目だけにするのは、主な機能の箇条書きの項目が混ざらないため
    const [first] = Array.from(list.children);
    const dish = within(first as HTMLElement);

    expect(dish.getByRole("heading", { level: 3, name: "寝落ち会議室" })).toBeInTheDocument();
    expect(dish.getByText("会議が長引くほど暗くなる")).toBeInTheDocument();
    expect(dish.getByRole("heading", { level: 4, name: "構想" })).toBeInTheDocument();
    expect(dish.getByText("予定を過ぎると画面が暗くなる。")).toBeInTheDocument();
    expect(dish.getByRole("heading", { level: 4, name: "主な機能" })).toBeInTheDocument();
    expect(dish.getByText("画面が暗くなる")).toBeInTheDocument();
    expect(dish.getByText("声が小さくなる")).toBeInTheDocument();
    expect(dish.getByText("議事録は寝言")).toBeInTheDocument();
    expect(dish.getByRole("heading", { level: 4, name: "闇ポイント" })).toBeInTheDocument();
    expect(dish.getByText("偉い人から暗くなる")).toBeInTheDocument();
  });

  it("どのラウンドの一品かを、カードに添える", async () => {
    await renderRecord();

    expect(await main().findByText("ラウンド1")).toBeInTheDocument();
    expect(main().getByText("ラウンド2")).toBeInTheDocument();
  });

  it("使われた自分の札を、一品のカードの中に、タイトルと説明で出す（没になった理由は出さない）", async () => {
    await renderRecord();

    const list = await main().findByRole("list", { name: "できた一品" });
    const [first, second] = Array.from(list.children);

    expect(within(first as HTMLElement).getByText("使われた自分の札")).toBeInTheDocument();
    expect(within(first as HTMLElement).getByText("太郎の札")).toBeInTheDocument();
    expect(within(first as HTMLElement).getByText("太郎の説明")).toBeInTheDocument();
    expect(main().queryByText(/太郎の理由/)).not.toBeInTheDocument();
    expect(within(second as HTMLElement).queryByText("使われた自分の札")).not.toBeInTheDocument();
  });

  it("下に、ほかの人の札は記録に残らないことを添える", async () => {
    await renderRecord();

    expect(await main().findByText("ほかの人の札は記録に残りません")).toBeInTheDocument();
  });

  it("一品が1つもない鍋は、その旨を伝える（添え書きは出さない）", async () => {
    respondWith = { status: 200, body: { ...record, dishes: [] } };

    await renderRecord();

    expect(await main().findByText("この鍋では、一品ができませんでした。")).toBeInTheDocument();
    expect(main().queryByText("ほかの人の札は記録に残りません")).not.toBeInTheDocument();
  });

  it("左上に、履歴へ戻るリンクがある（矢印は読み上げの名前に含めない）", async () => {
    await renderRecord();

    const link = await main().findByRole("link", { name: "履歴" });

    expect(link).toHaveAttribute("href", "/history");
    expect(link).toHaveTextContent("←");
  });

  it("記録の ID を API の URL に、エンコードして渡す", async () => {
    await renderRecord();
    await main().findByRole("heading", { level: 1, name: "12月15日の鍋" });

    expect(requested).toEqual([`/api/history/${recordId}`]);
  });

  it("404 のときは、表示できないことを伝え、再読み込みのボタンは出さない", async () => {
    respondWith = { status: 404, body: { error: "Not Found" } };

    await renderRecord();

    expect(await main().findByRole("alert")).toHaveTextContent("この鍋の記録は表示できません");
    expect(main().queryByRole("button", { name: "もう一度読み込む" })).not.toBeInTheDocument();
  });

  it("読み込みに失敗したときは、もう一度読み込める", async () => {
    respondWith = { status: 500, body: { error: "Internal Server Error" } };
    await renderRecord();
    expect(await main().findByRole("alert")).toHaveTextContent("鍋の記録を読み込めませんでした。");

    respondWith = { status: 200, body: record };
    fireEvent.click(main().getByRole("button", { name: "もう一度読み込む" }));

    expect(
      await main().findByRole("heading", { level: 3, name: "寝落ち会議室" }),
    ).toBeInTheDocument();
    expect(main().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("401 のときは、ログインが切れたことを伝え、セッションを取り直す", async () => {
    respondWith = { status: 401, body: { error: "Unauthorized" } };

    await renderRecord();

    expect(await main().findByRole("alert")).toHaveTextContent("ログインが切れました");
    await waitFor(() => expect(refetchSession).toHaveBeenCalled());
  });
});
