import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rouletteDurationMs } from "@/client/components/SeasoningRoulette.tsx";
import { tallyRevealMs } from "@/client/components/SeasoningVote.tsx";
import { DrawScreen } from "@/client/screens/DrawScreen.tsx";
import type {
  DecidedSeasoning,
  MemberView,
  PotMemberView,
  SeasoningProgress,
} from "@/shared/pot-view.ts";
import { type SeasoningId, seasoningIds } from "@/shared/seasoning.ts";

const member = (overrides: Partial<PotMemberView> & Pick<PotMemberView, "seat" | "nickname">) =>
  ({ isHost: false, isMe: false, handCount: 3, ...overrides }) satisfies PotMemberView;

const members = [
  member({ seat: 0, nickname: "奉行太郎", isHost: true }),
  member({ seat: 1, nickname: "ゲスト花子", isMe: true }),
];

const progress = (overrides: Partial<SeasoningProgress> = {}): SeasoningProgress => ({
  votedCount: 0,
  memberCount: 2,
  hasVoted: false,
  seats: [0, 1].map((seat) => ({ seat, hasVoted: false })),
  decided: null,
  ...overrides,
});

// ゲスト花子の視点。全員が引き終わっている
const voting = (overrides: Partial<SeasoningProgress> = {}): MemberView => ({
  role: "member",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  members,
  stage: "seasoning",
  round: { number: 1 },
  draw: {
    drawnCount: 2,
    memberCount: 2,
    hasDrawn: true,
    slotCount: 0,
    seats: [0, 1].map((seat) => ({ seat, hasDrawn: true, isSelecting: false })),
  },
  seasoning: progress(overrides),
});

const tallyOf = (counts: Partial<Record<SeasoningId, number>>) =>
  seasoningIds.map((seasoning) => ({ seasoning, votes: counts[seasoning] ?? 0 }));

const decided = (value: DecidedSeasoning) =>
  voting({ votedCount: 2, hasVoted: true, decided: value });

const kidsWon: DecidedSeasoning = {
  seasoning: "kids",
  lot: null,
  tally: tallyOf({ kids: 2 }),
};

const byLot: DecidedSeasoning = {
  seasoning: "tool",
  lot: { candidates: ["junkApp", "tool"] },
  tally: tallyOf({ junkApp: 1, tool: 1 }),
};

const voteButton = () => screen.getByRole("button", { name: "この味付けに投票" });

function stubMotionSetting(reduced: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)" && reduced,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("S-05 味付けの投票", () => {
  it("味付け6種類（素焼きを含む）を選べる", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting() });

    const options = within(screen.getByRole("list", { name: "味付け" })).getAllByRole("button");
    expect(options.map((option) => option.textContent)).toEqual([
      "素焼き（味付けなし）",
      "クソアプリ",
      "本気の個人開発",
      "子ども向け",
      "3分で遊べるミニゲーム",
      "ツール",
    ]);
  });

  it("札を引く欄は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting() });

    expect(screen.queryByRole("button", { name: /^裏向きの札/ })).not.toBeInTheDocument();
    expect(screen.queryByText("全員が引き終わりました。")).not.toBeInTheDocument();
  });

  it("同率1位のときはルーレットで決まることを、投票の前に伝える", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting() });

    expect(screen.getByText(/同率1位のときは、ルーレットで決まります/)).toBeInTheDocument();
  });

  it("味付けを選ぶまで、「この味付けに投票」は押せない。選んだ味付けは押された状態になる", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting() });
    expect(voteButton()).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "子ども向け" }));

    expect(voteButton()).toBeEnabled();
    expect(screen.getByRole("button", { name: "子ども向け" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "ツール" })).toHaveAttribute("aria-pressed", "false");
  });

  it("投票した人数と、投票済みの席の印を出す", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: voting({
        votedCount: 1,
        seats: [
          { seat: 0, hasVoted: true },
          { seat: 1, hasVoted: false },
        ],
      }),
    });

    expect(screen.getByText("1 / 2人が投票した")).toBeInTheDocument();
    const [host, me] = within(screen.getByRole("list", { name: "参加者" })).getAllByRole(
      "listitem",
    );
    expect(host).toHaveTextContent("投票した");
    expect(me).not.toHaveTextContent("投票した");
  });

  it("味付けの投票では、席に「引き終わった」の印は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting() });

    expect(screen.getByRole("list", { name: "参加者" })).not.toHaveTextContent("引き終わった");
  });

  it("投票済みなら、選ぶ欄を出さずに、ほかの人を待っていると伝える", () => {
    renderWithPotConnection(<DrawScreen />, { view: voting({ hasVoted: true, votedCount: 1 }) });

    expect(screen.queryByRole("list", { name: "味付け" })).not.toBeInTheDocument();
    expect(screen.getByText("投票しました。ほかの人を待っています。")).toBeInTheDocument();
  });
});

describe("S-05 味付けの投票（投票する操作）", () => {
  const voteRequests = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/seasoning-vote"));

  function stubFetch(response: () => Response) {
    const fetchMock = vi.fn(async () => response());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("選んだ味付けを送る。選んだだけでは送らない", async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    renderWithPotConnection(<DrawScreen />, { view: voting() });

    fireEvent.click(screen.getByRole("button", { name: "子ども向け" }));
    expect(voteRequests(fetchMock)).toHaveLength(0);
    fireEvent.click(voteButton());

    await waitFor(() => expect(voteRequests(fetchMock)).toHaveLength(1));
    const [url, init] = voteRequests(fetchMock)[0] ?? [];
    expect(url).toBe("/api/pots/pot-1/seasoning-vote");
    expect(init).toMatchObject({ method: "POST" });
    expect(JSON.parse(init.body)).toEqual({ seasoning: "kids" });
  });

  it("素早く2回押しても、送るのは1回だけで、押したあとは、味付けも押せない", async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    renderWithPotConnection(<DrawScreen />, { view: voting() });
    fireEvent.click(screen.getByRole("button", { name: "子ども向け" }));

    fireEvent.click(voteButton());
    fireEvent.click(voteButton());

    await waitFor(() => expect(voteRequests(fetchMock)).toHaveLength(1));
    for (const option of within(screen.getByRole("list", { name: "味付け" })).getAllByRole(
      "button",
    )) {
      expect(option).toBeDisabled();
    }
  });

  it.each([
    [409, "すでに投票したか、いまは投票できません。"],
    [404, "この鍋に参加していないか"],
    [429, "操作が多すぎます"],
    [500, "うまくいきませんでした"],
  ])(
    "%s で失敗したら、操作の近くにその理由を出し、選び直してもう一度投票できる",
    async (status, message) => {
      stubFetch(() => Response.json({ error: "x" }, { status }));
      renderWithPotConnection(<DrawScreen />, { view: voting() });
      fireEvent.click(screen.getByRole("button", { name: "子ども向け" }));

      fireEvent.click(voteButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("button", { name: "子ども向け" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "子ども向け" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(voteButton()).toBeDisabled();
    },
  );

  it("投票したあと、3秒たっても画面が切り替わらなければ、つなぎ直して全体を受け取り直す", async () => {
    vi.useFakeTimers();
    stubFetch(() => new Response(null, { status: 204 }));
    const retry = vi.fn();
    renderWithPotConnection(<DrawScreen />, { view: voting(), retry });
    fireEvent.click(screen.getByRole("button", { name: "子ども向け" }));

    fireEvent.click(voteButton());
    await vi.advanceTimersByTimeAsync(2900);
    expect(retry).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);

    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe("S-05 味付けが決まった", () => {
  const resultRows = () =>
    within(screen.getByRole("list", { name: "投票結果" }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);

  it("決まった味付けと、全味付けの得票数を、全員に出す。投票の欄は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: decided(kidsWon) });

    expect(screen.getByText("味付けが決まりました")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "味付け" })).not.toBeInTheDocument();
    expect(resultRows()).toEqual([
      "素焼き（味付けなし）0票",
      "クソアプリ0票",
      "本気の個人開発0票",
      "子ども向け決定2票",
      "3分で遊べるミニゲーム0票",
      "ツール0票",
    ]);
    expect(screen.queryByText(/ルーレット/)).not.toBeInTheDocument();
  });

  it("確定のあとに開いた画面には、投票結果と、ルーレットで決まったことを出し、ルーレットは回さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: decided(byLot) });

    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.getByText("同率1位だったため、ルーレットで決まりました")).toBeInTheDocument();
    expect(resultRows()).toContain("ツール決定1票");
    expect(resultRows()).toContain("クソアプリ1票");
  });

  it("投票の最中から見ていた画面が、同率1位で確定すると、投票結果と、ルーレットで決める旨を先に出す", () => {
    vi.useFakeTimers();
    const { rerender } = renderWithPotConnection(<DrawScreen />, {
      view: voting({ hasVoted: true, votedCount: 1 }),
    });

    rerender(<DrawScreen />, { view: decided(byLot) });

    expect(screen.getByRole("status")).toHaveTextContent("同率1位のため、ルーレットで決めます");
    expect(resultRows()).toEqual([
      "素焼き（味付けなし）0票",
      "クソアプリ同率1位1票",
      "本気の個人開発0票",
      "子ども向け0票",
      "3分で遊べるミニゲーム0票",
      "ツール同率1位1票",
    ]);
    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.queryByText("味付けが決まりました")).not.toBeInTheDocument();
  });

  it("投票結果を約2.5秒見せてから、ルーレットを回し、止まってから結果を出す", () => {
    vi.useFakeTimers();
    const { rerender } = renderWithPotConnection(<DrawScreen />, {
      view: voting({ hasVoted: true, votedCount: 1 }),
    });
    rerender(<DrawScreen />, { view: decided(byLot) });

    act(() => vi.advanceTimersByTime(tallyRevealMs - 100));
    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));

    expect(screen.getByTestId("roulette-wheel")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ルーレットで決めています");
    expect(screen.queryByRole("list", { name: "投票結果" })).not.toBeInTheDocument();
    expect(screen.queryByText("味付けが決まりました")).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(rouletteDurationMs + 1000));

    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.getByText("味付けが決まりました")).toBeInTheDocument();
    expect(screen.getByText("同率1位だったため、ルーレットで決まりました")).toBeInTheDocument();
    expect(resultRows()).toContain("ツール決定1票");
  });

  it("同率1位でなく決まったときは、投票結果を待たずに、結果を出す", () => {
    const { rerender } = renderWithPotConnection(<DrawScreen />, {
      view: voting({ hasVoted: true, votedCount: 1 }),
    });

    rerender(<DrawScreen />, { view: decided(kidsWon) });

    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.getByText("味付けが決まりました")).toBeInTheDocument();
  });

  it("動きを減らす設定の人には、待たずに、ルーレットなしで、結果と投票結果を出す", () => {
    stubMotionSetting(true);
    const { rerender } = renderWithPotConnection(<DrawScreen />, {
      view: voting({ hasVoted: true, votedCount: 1 }),
    });

    rerender(<DrawScreen />, { view: decided(byLot) });

    expect(screen.queryByTestId("roulette-wheel")).not.toBeInTheDocument();
    expect(screen.getByText("同率1位だったため、ルーレットで決まりました")).toBeInTheDocument();
    expect(resultRows()).toContain("ツール決定1票");
  });

  it("ルーレットの盤には、同率1位になった味付けだけを載せる", () => {
    vi.useFakeTimers();
    const { rerender } = renderWithPotConnection(<DrawScreen />, {
      view: voting({ hasVoted: true, votedCount: 1 }),
    });
    rerender(<DrawScreen />, { view: decided(byLot) });

    act(() => vi.advanceTimersByTime(tallyRevealMs + 100));

    const wheel = screen.getByTestId("roulette-wheel");
    expect(wheel).toHaveTextContent("クソアプリ");
    expect(wheel).toHaveTextContent("ツール");
    expect(wheel).not.toHaveTextContent("子ども向け");
  });
});
