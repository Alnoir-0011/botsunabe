import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rouletteDurationMs } from "@/client/components/SeasoningRoulette.tsx";
import { tallyRevealMs } from "@/client/components/SeasoningVote.tsx";
import { DrawScreen } from "@/client/screens/DrawScreen.tsx";
import type { DecidedSeasoning, HostView, MemberView, PotMemberView } from "@/shared/pot-view.ts";
import { type SeasoningId, seasoningIds } from "@/shared/seasoning.ts";

const members: PotMemberView[] = [
  { seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 3 },
  { seat: 1, nickname: "ゲスト花子", isHost: false, isMe: true, handCount: 3 },
];

const tallyOf = (counts: Partial<Record<SeasoningId, number>>) =>
  seasoningIds.map((seasoning) => ({ seasoning, votes: counts[seasoning] ?? 0 }));

const kidsWon: DecidedSeasoning = { seasoning: "kids", lot: null, tally: tallyOf({ kids: 2 }) };

const byLot: DecidedSeasoning = {
  seasoning: "tool",
  lot: { candidates: ["junkApp", "tool"] },
  tally: tallyOf({ junkApp: 1, tool: 1 }),
};

const base = {
  role: "member",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  members,
  round: { number: 2 },
  draw: {
    drawnCount: 2,
    memberCount: 2,
    hasDrawn: true,
    slotCount: 0,
    seats: [0, 1].map((seat) => ({ seat, hasDrawn: true, isSelecting: false })),
  },
} as const;

const seasoningProgress = (decided: DecidedSeasoning | null) => ({
  votedCount: decided === null ? 0 : 2,
  memberCount: 2,
  hasVoted: decided !== null,
  seats: [0, 1].map((seat) => ({ seat, hasVoted: decided !== null })),
  decided,
});

const voting: MemberView = { ...base, stage: "seasoning", seasoning: seasoningProgress(null) };

const simmering = (decided: DecidedSeasoning, burnt = false, resimmered = false): MemberView => ({
  ...base,
  stage: "simmer",
  seasoning: { ...seasoningProgress(decided), decided },
  simmer: { burnt, resimmered },
});

const simmeringHost = (
  decided: DecidedSeasoning,
  burnt: boolean,
  resimmered: boolean,
): HostView => ({
  ...simmering(decided, burnt, resimmered),
  role: "host",
  drawnCards: "keep",
  inviteToken: "invite-token_1",
});

const revealFields = (decided: DecidedSeasoning) => ({
  stage: "reveal" as const,
  seasoning: { ...seasoningProgress(decided), decided },
  reveal: {
    dish: {
      title: "寝落ち会議室",
      tagline: "会議が長引くほど画面が暗くなる",
      concept: "予定時間を過ぎると暗くなる。",
      coreFeatures: ["機能A", "機能B", "機能C"],
      yamiPoint: "偉い人から暗くなる",
      contents:
        "## 構想\n\n予定時間を過ぎると暗くなる。\n\n## 主な機能\n\n- 機能A\n- 機能B\n- 機能C\n\n## 闇ポイント\n\n偉い人から暗くなる",
    },
  },
});

const revealed = (decided: DecidedSeasoning): MemberView => ({ ...base, ...revealFields(decided) });

const revealedHost = (decided: DecidedSeasoning): HostView => ({
  ...base,
  role: "host",
  drawnCards: "keep",
  inviteToken: "invite-token_1",
  ...revealFields(decided),
});

const usedCardResponse = () =>
  new Response(
    JSON.stringify({
      used: { title: "自分の没ネタ", description: "自分の説明", reason: "自分の理由", round: 2 },
    }),
  );

const inRound = <T extends MemberView>(view: T, number: number): T => ({
  ...view,
  round: { number },
});

const mockReducedMotion = (reduced: boolean) => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: reduced,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("煮込み中の画面（S-06）", () => {
  it("煮込み中と、決まった味付け、ラウンドを出す", () => {
    renderWithPotConnection(<DrawScreen />, { view: simmering(kidsWon) });

    expect(screen.getByRole("status")).toHaveTextContent("煮込み中");
    expect(screen.getByText("味付け：子ども向け")).toBeInTheDocument();
    expect(screen.getByText("ラウンド 2 / 3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "煮込み・実食" })).toBeInTheDocument();
  });

  it("一品の中身を出す場所を持たない（実食まで見せない）", () => {
    renderWithPotConnection(<DrawScreen />, { view: simmering(kidsWon) });

    expect(screen.queryByText("今回の一品")).not.toBeInTheDocument();
    expect(screen.queryByText(/割り当て/)).not.toBeInTheDocument();
  });

  it("焦げたときは、煮込み中の表示をやめて、うまく煮込めなかったことを伝える", () => {
    renderWithPotConnection(<DrawScreen />, { view: simmering(kidsWon, true) });

    expect(screen.getByRole("alert")).toHaveTextContent("うまく煮込めませんでした");
    expect(screen.queryByText("煮込み中…")).not.toBeInTheDocument();
  });

  it("確定のあとに開いた画面は、同率1位でも、待たずに煮込み中を出す", () => {
    renderWithPotConnection(<DrawScreen />, { view: simmering(byLot) });

    expect(screen.getByRole("status")).toHaveTextContent("煮込み中");
    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
  });

  it("投票の最中から見ていた画面は、同率1位でないなら、すぐ煮込み中に移る", () => {
    const view = renderWithPotConnection(<DrawScreen />, { view: voting });

    view.rerender(<DrawScreen />, { view: simmering(kidsWon) });

    expect(screen.getByRole("status")).toHaveTextContent("煮込み中");
  });
});

describe("焦げと煮込み直し（S-06）", () => {
  const resimmerButton = () => screen.queryByRole("button", { name: "煮込み直す" });

  it("焦げの1回目は、奉行にだけ「煮込み直す」を出す。奉行以外には、待つ案内を出す", () => {
    const host = renderWithPotConnection(<DrawScreen />, {
      view: simmeringHost(kidsWon, true, false),
    });
    expect(screen.getByRole("alert")).toHaveTextContent("うまく煮込めませんでした");
    expect(resimmerButton()).toBeEnabled();
    expect(screen.getByText("煮込み直せるのは、1ラウンドに1回だけです。")).toBeInTheDocument();

    host.unmount();
    renderWithPotConnection(<DrawScreen />, { view: simmering(kidsWon, true, false) });
    expect(resimmerButton()).not.toBeInTheDocument();
    expect(screen.getByText("奉行が煮込み直すのを待っています。")).toBeInTheDocument();
  });

  it("「煮込み直す」を押すと、鍋の煮込み直しの API を呼ぶ", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithPotConnection(<DrawScreen />, { view: simmeringHost(kidsWon, true, false) });

    fireEvent.click(screen.getByRole("button", { name: "煮込み直す" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/pots/pot-1/resimmer");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
  });

  it("素早く2回押しても、送るのは1回だけで、送っている間は押せない", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    renderWithPotConnection(<DrawScreen />, { view: simmeringHost(kidsWon, true, false) });
    const button = screen.getByRole("button", { name: "煮込み直す" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
  });

  it.each([
    [403, "煮込み直せるのは奉行だけです。"],
    [409, "すでに煮込み直したか、いまは煮込み直せません。"],
    [500, "うまくいきませんでした。もう一度お試しください。"],
  ])("%i で失敗したら、ボタンの上に伝え、押し直せる", async (status, message) => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status }));
    renderWithPotConnection(<DrawScreen />, { view: simmeringHost(kidsWon, true, false) });

    fireEvent.click(screen.getByRole("button", { name: "煮込み直す" }));

    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "煮込み直す" })).toBeEnabled();
  });

  it("煮込み直している間は、「煮込み直し中」を出し、煮込み直すボタンは出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: simmeringHost(kidsWon, false, true) });

    expect(screen.getByRole("status")).toHaveTextContent("煮込み直し中");
    expect(resimmerButton()).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("煮込み直しでも焦げたら、一品なしで進むことを伝え、煮込み直すボタンは出さない", () => {
    const host = renderWithPotConnection(<DrawScreen />, {
      view: simmeringHost(kidsWon, true, true),
    });

    expect(screen.getByRole("alert")).toHaveTextContent("煮込み直しても、うまく煮込めませんでした");
    expect(screen.getByText("このラウンドは、一品なしで進みます。")).toBeInTheDocument();
    expect(resimmerButton()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "次のラウンドへ" })).toBeEnabled();

    host.unmount();
    renderWithPotConnection(<DrawScreen />, { view: simmering(kidsWon, true, true) });
    expect(screen.getByText("このラウンドは、一品なしで進みます。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "次のラウンドへ" })).not.toBeInTheDocument();
  });
});

describe("同率1位の演出のあとで、煮込み中に移る", () => {
  it("投票の最中から見ていた画面は、投票結果とルーレットを見終わってから、煮込み中に移る", () => {
    vi.useFakeTimers();
    const view = renderWithPotConnection(<DrawScreen />, { view: voting });

    view.rerender(<DrawScreen />, { view: simmering(byLot) });

    expect(screen.queryByText("煮込み中…")).not.toBeInTheDocument();
    expect(screen.getByText("同率1位のため、ルーレットで決めます")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(tallyRevealMs + 100));
    expect(screen.getByTestId("roulette-wheel")).toBeInTheDocument();
    expect(screen.queryByText("煮込み中…")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(rouletteDurationMs + 1000));
    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("煮込み中");
  });

  it("演出を見せている間の見出しは「札を引く」で、煮込み中に移ると「煮込み・実食」になる", () => {
    vi.useFakeTimers();
    const view = renderWithPotConnection(<DrawScreen />, { view: voting });

    view.rerender(<DrawScreen />, { view: simmering(byLot) });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("札を引く");
    act(() => vi.advanceTimersByTime(tallyRevealMs + 100));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("札を引く");
    act(() => vi.advanceTimersByTime(rouletteDurationMs + 1000));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("煮込み・実食");
  });

  it("次のラウンドの同率1位も、前のラウンドで演出を見終えた記録に飛ばされず、見せる", () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => usedCardResponse());
    const view = renderWithPotConnection(<DrawScreen />, { view: inRound(voting, 1) });
    view.rerender(<DrawScreen />, { view: inRound(revealed(byLot), 1) });
    act(() => vi.advanceTimersByTime(tallyRevealMs + 100));
    act(() => vi.advanceTimersByTime(rouletteDurationMs + 1000));
    expect(screen.getByRole("region", { name: "今回の一品" })).toBeInTheDocument();

    view.rerender(<DrawScreen />, { view: inRound(voting, 2) });
    view.rerender(<DrawScreen />, { view: inRound(simmering(byLot), 2) });

    expect(screen.getByText("同率1位のため、ルーレットで決めます")).toBeInTheDocument();
    expect(screen.queryByText("煮込み中…")).not.toBeInTheDocument();
  });

  it("動きを減らす設定の人は、演出を待たずに、煮込み中に移る", () => {
    mockReducedMotion(true);
    const view = renderWithPotConnection(<DrawScreen />, { view: voting });

    view.rerender(<DrawScreen />, { view: simmering(byLot) });

    expect(screen.getByRole("status")).toHaveTextContent("煮込み中");
    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
  });
});

describe("実食の画面（S-06）", () => {
  it("一品（名前、一行説明、構想、主な機能、闇ポイント）と、決まった味付け、ラウンドを出す", () => {
    vi.stubGlobal("fetch", async () => usedCardResponse());
    renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });

    const dish = screen.getByRole("region", { name: "今回の一品" });
    expect(dish).toHaveTextContent("寝落ち会議室");
    expect(dish).toHaveTextContent("会議が長引くほど画面が暗くなる");
    expect(dish).toHaveTextContent("予定時間を過ぎると暗くなる。");
    expect(dish).toHaveTextContent("機能C");
    expect(dish).toHaveTextContent("偉い人から暗くなる");
    expect(screen.getByText("味付け：子ども向け")).toBeInTheDocument();
    expect(screen.getByText("ラウンド 2 / 3")).toBeInTheDocument();
    expect(screen.queryByText("煮込み中…")).not.toBeInTheDocument();
  });

  it("割り当て（誰が誰の手札から引いたか）は出さない", () => {
    vi.stubGlobal("fetch", async () => usedCardResponse());
    renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });

    expect(screen.queryByText(/割り当て/)).not.toBeInTheDocument();
    expect(screen.queryByText(/の手札/)).not.toBeInTheDocument();
  });

  it("使われた自分の札の中身を、HTTP で取って出す", async () => {
    const fetchMock = vi.fn(async (_url: string) => usedCardResponse());
    vi.stubGlobal("fetch", fetchMock);
    renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });

    const card = await screen.findByRole("region", { name: "使われたあなたの札" });

    expect(card).toHaveTextContent("自分の没ネタ");
    expect(card).toHaveTextContent("自分の説明");
    expect(card).toHaveTextContent("没になった理由：自分の理由");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/pots/pot-1/used-card");
  });

  it("使われた札を取れなかったときは、画面内に伝える。一品の表示は残る", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("使われた札を読み込めませんでした"),
    );
    expect(screen.getByRole("region", { name: "今回の一品" })).toBeInTheDocument();
  });

  it.each([409, 429])(
    "使われた札が %i で取れなかったときも、画面内に伝え、「もう一度読み込む」で取り直せる",
    async (status) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response("{}", { status }))
        .mockResolvedValue(usedCardResponse());
      vi.stubGlobal("fetch", fetchMock);
      renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });

      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent("使われた札を読み込めませんでした"),
      );
      fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

      expect(await screen.findByRole("region", { name: "使われたあなたの札" })).toHaveTextContent(
        "自分の没ネタ",
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("奉行にだけ、「次のラウンドへ」を出す", () => {
    vi.stubGlobal("fetch", async () => usedCardResponse());
    const host = renderWithPotConnection(<DrawScreen />, { view: revealedHost(kidsWon) });

    expect(screen.getByRole("button", { name: "次のラウンドへ" })).toBeEnabled();

    host.unmount();
    renderWithPotConnection(<DrawScreen />, { view: revealed(kidsWon) });
    expect(screen.queryByRole("button", { name: "次のラウンドへ" })).not.toBeInTheDocument();
  });

  it("最終ラウンドでは、奉行のボタンが「結果を見る」になる", () => {
    vi.stubGlobal("fetch", async () => usedCardResponse());
    const finalRound: HostView = {
      ...base,
      round: { number: 3 },
      role: "host",
      drawnCards: "keep",
      inviteToken: "invite-token_1",
      ...revealFields(kidsWon),
    };
    renderWithPotConnection(<DrawScreen />, { view: finalRound });

    expect(screen.getByRole("button", { name: "結果を見る" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "次のラウンドへ" })).not.toBeInTheDocument();
  });

  it("同率1位の演出を見ている間に煮込みが終わっても、演出を見終わってから、実食の画面に移る", () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => usedCardResponse());
    const view = renderWithPotConnection(<DrawScreen />, { view: voting });

    view.rerender(<DrawScreen />, { view: revealed(byLot) });

    expect(screen.queryByRole("region", { name: "今回の一品" })).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(tallyRevealMs + 100));
    expect(screen.getByTestId("roulette-wheel")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(rouletteDurationMs + 1000));
    expect(screen.getByRole("region", { name: "今回の一品" })).toBeInTheDocument();
  });
});
