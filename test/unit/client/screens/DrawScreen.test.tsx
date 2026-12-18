import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrawScreen } from "@/client/screens/DrawScreen.tsx";
import type {
  DrawProgress,
  DrawSeatView,
  HostView,
  MemberView,
  PotMemberView,
} from "@/shared/pot-view.ts";

const member = (overrides: Partial<PotMemberView> & Pick<PotMemberView, "seat" | "nickname">) =>
  ({ isHost: false, isMe: false, handCount: 3, ...overrides }) satisfies PotMemberView;

const members = [
  member({ seat: 0, nickname: "奉行太郎", isHost: true }),
  member({ seat: 1, nickname: "ゲスト花子" }),
];

const seats = (overrides: Partial<Record<number, Partial<DrawSeatView>>> = {}): DrawSeatView[] =>
  [0, 1].map((seat) => ({ seat, hasDrawn: false, isSelecting: false, ...overrides[seat] }));

const initialDraw: DrawProgress = {
  drawnCount: 0,
  memberCount: 2,
  hasDrawn: false,
  slotCount: 3,
  seats: seats(),
};

const hostDrawing: HostView = {
  role: "host",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  drawnCards: "keep",
  inviteToken: "invite-token_1",
  members: members.map((entry) => ({ ...entry, isMe: entry.isHost })),
  stage: "draw",
  round: { number: 1 },
  draw: initialDraw,
};

// ゲスト花子の視点。奉行太郎は、ほかの人
const memberDrawing: MemberView = {
  role: "member",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  members: members.map((entry) => ({ ...entry, isMe: !entry.isHost })),
  stage: "draw",
  round: { number: 1 },
  draw: initialDraw,
};

const drawing = (draw: Partial<DrawProgress>): MemberView => ({
  ...memberDrawing,
  draw: { ...initialDraw, ...draw },
});

const cardButtons = () => screen.getAllByRole("button", { name: /^裏向きの札/ });

const drawButton = () => screen.getByRole("button", { name: "この札を引く" });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("S-05 札を引く", () => {
  it.each([
    ["奉行", hostDrawing],
    ["奉行以外", memberDrawing],
  ])("%sにも、ラウンドの番号と総数を出す", (_name, view) => {
    renderWithPotConnection(<DrawScreen />, { view });

    expect(screen.getByText("ラウンド 1 / 3")).toBeInTheDocument();
  });

  it("見出しは、画面に出さず、読み上げ用に残す", () => {
    renderWithPotConnection(<DrawScreen />, { view: memberDrawing });

    expect(screen.getByRole("heading", { level: 1, name: "札を引く" })).toHaveClass("sr-only");
  });

  it("引き終わった人数を、全員に出す", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ drawnCount: 1, memberCount: 3 }),
    });

    expect(screen.getByText("1 / 3人が引き終わった")).toBeInTheDocument();
  });

  it("こたつを囲む席に、参加者を並べる。自分は「あなた」と呼ぶ", () => {
    renderWithPotConnection(<DrawScreen />, { view: memberDrawing });

    const list = screen.getByRole("list", { name: "参加者" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("奉行太郎（奉行）")).toBeInTheDocument();
    expect(within(list).getByText("あなた")).toBeInTheDocument();
  });

  it("引き終わった人の席に、印を付ける（読み上げにも伝える）。まだの人には付けない", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ drawnCount: 1, seats: seats({ 0: { hasDrawn: true } }) }),
    });

    const list = screen.getByRole("list", { name: "参加者" });
    const [host, me] = within(list).getAllByRole("listitem");
    expect(host).toHaveTextContent("引き終わった");
    expect(me).not.toHaveTextContent("引き終わった");
  });

  it("ほかの人が札を選んでいる間は、その席に「選択中」を出す", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ seats: seats({ 0: { isSelecting: true } }) }),
    });

    expect(screen.getByText("選択中")).toBeInTheDocument();
  });

  it("自分の席には、選択中を出さない", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ seats: seats({ 1: { isSelecting: true } }) }),
    });

    expect(screen.queryByText("選択中")).not.toBeInTheDocument();
  });

  it("札の中身や、割り当ての相手は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: memberDrawing });

    expect(screen.getByText("誰の手札かは、実食まで分かりません")).toBeInTheDocument();
    expect(screen.queryByText(/の手札から/)).not.toBeInTheDocument();
  });
});

describe("S-05 札を引く（裏向きの札）", () => {
  it("引ける札の枚数だけ、裏向きの札を並べる。見出しを添える", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }) });

    expect(screen.getByRole("heading", { name: "裏向きの札から1枚選ぶ" })).toBeInTheDocument();
    expect(cardButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
      "裏向きの札 1",
      "裏向きの札 2",
      "裏向きの札 3",
    ]);
  });

  it("札を選ぶまでは、「この札を引く」を押せない", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }) });

    expect(drawButton()).toBeDisabled();
    expect(cardButtons().every((button) => button.getAttribute("aria-pressed") === "false")).toBe(
      true,
    );
  });

  it("札を押すと、その札を選んだ状態にし、「この札を引く」を押せる。ほかの札を押すと選び直せる", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }) });

    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 2" }));
    expect(screen.getByRole("button", { name: "裏向きの札 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(drawButton()).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 3" }));
    expect(screen.getByRole("button", { name: "裏向きの札 2" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByRole("button", { name: "裏向きの札 3" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("引いたあとは、裏向きの札と「この札を引く」を出さず、ほかの人を待つことを伝える", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ hasDrawn: true, slotCount: 0, drawnCount: 1 }),
    });

    expect(screen.queryByRole("button", { name: /^裏向きの札/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "この札を引く" })).not.toBeInTheDocument();
    expect(screen.getByText("引きました。ほかの人を待っています。")).toBeInTheDocument();
  });

  it("全員が引き終わったら、そのことを伝える", () => {
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ hasDrawn: true, slotCount: 0, drawnCount: 2, memberCount: 2 }),
    });

    expect(screen.getByText("全員が引き終わりました。")).toBeInTheDocument();
  });

  it("押せる札と「この札を引く」には、押せるボタンのカーソルを出す。押せない間は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 2 }) });

    for (const button of cardButtons()) {
      expect(button).toHaveClass("enabled:cursor-pointer");
    }
    expect(drawButton()).toHaveClass("enabled:cursor-pointer");
  });

  it("カーソルを合わせた札は、少し上に動く。選んでいる札は、カーソルを合わせても、同じ高さのままにする", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 2 }) });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

    expect(screen.getByRole("button", { name: "裏向きの札 2" })).toHaveClass(
      "motion-safe:enabled:hover:-translate-y-1",
    );
    expect(screen.getByRole("button", { name: "裏向きの札 1" })).not.toHaveClass(
      "motion-safe:enabled:hover:-translate-y-1",
    );
  });

  it("札の動きは、すべて motion-safe: の下にあり、動きを減らす設定では省略される", () => {
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 2 }) });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

    for (const button of cardButtons()) {
      const motionClasses = button.className
        .split(/\s+/)
        .filter((name) => /(transition|animate|translate|scale)/.test(name));

      expect(motionClasses.length).toBeGreaterThan(0);
      expect(motionClasses.every((name) => name.startsWith("motion-safe:"))).toBe(true);
    }
  });
});

describe("S-05 札を引く（引く操作）", () => {
  const drawRequests = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/draw"));

  function stubFetch(response: () => Response) {
    const fetchMock = vi.fn(async () => response());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("札を選んで「この札を引く」を押すと、選んだ位置を送る。札を押しただけでは送らない", async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }) });

    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 2" }));
    expect(drawRequests(fetchMock)).toHaveLength(0);
    fireEvent.click(drawButton());

    await waitFor(() => expect(drawRequests(fetchMock)).toHaveLength(1));
    const [url, init] = drawRequests(fetchMock)[0] ?? [];
    expect(url).toBe("/api/pots/pot-1/draw");
    expect(init).toMatchObject({ method: "POST" });
    expect(JSON.parse(init.body)).toEqual({ position: 1 });
  });

  it("素早く2回押しても、送るのは1回だけで、押したあとは、札も押せない", async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }) });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

    fireEvent.click(drawButton());
    fireEvent.click(drawButton());

    await waitFor(() => expect(drawRequests(fetchMock)).toHaveLength(1));
    for (const button of cardButtons()) {
      expect(button).toBeDisabled();
    }
  });

  it.each([
    [409, "すでに引いたか、いまは引けません。"],
    [404, "この鍋に参加していないか"],
    [429, "操作が多すぎます"],
    [500, "うまくいきませんでした"],
  ])(
    "%s で失敗したら、操作の近くにその理由を出し、選び直してもう一度引ける",
    async (status, message) => {
      stubFetch(() => Response.json({ error: "x" }, { status }));
      renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 2 }) });
      fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

      fireEvent.click(drawButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      for (const button of cardButtons()) {
        expect(button).toBeEnabled();
        expect(button).toHaveAttribute("aria-pressed", "false");
      }
      expect(drawButton()).toBeDisabled();
    },
  );

  it("引いたあと、3秒たっても画面が切り替わらなければ、つなぎ直して全体を受け取り直す", async () => {
    vi.useFakeTimers();
    stubFetch(() => new Response(null, { status: 204 }));
    const retry = vi.fn();
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 2 }), retry });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

    fireEvent.click(drawButton());
    await vi.advanceTimersByTimeAsync(2900);
    expect(retry).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);

    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe("S-05 札を引く（選択中の通知）", () => {
  it("札を選ぶと、選択中を全員に知らせる。選び直しでは、送り直さない", () => {
    const send = vi.fn();
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }), send });
    expect(send).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 2" }));

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "selecting", selecting: true });
  });

  it("画面を離れると、選択中を下ろす", () => {
    const send = vi.fn();
    const { unmount } = renderWithPotConnection(<DrawScreen />, {
      view: drawing({ slotCount: 3 }),
      send,
    });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));
    send.mockClear();

    unmount();

    expect(send).toHaveBeenCalledWith({ type: "selecting", selecting: false });
  });

  it("接続が開いていない間は、送らない（つなぎ直したあとに送り直す）", () => {
    const send = vi.fn();
    renderWithPotConnection(<DrawScreen />, {
      view: drawing({ slotCount: 3 }),
      status: "reconnecting",
      send,
    });

    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));

    expect(send).not.toHaveBeenCalled();
  });

  it("引くのに失敗して選び直しになったら、選択中を下ろす", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "x" }, { status: 500 })),
    );
    const send = vi.fn();
    renderWithPotConnection(<DrawScreen />, { view: drawing({ slotCount: 3 }), send });
    fireEvent.click(screen.getByRole("button", { name: "裏向きの札 1" }));
    fireEvent.click(drawButton());

    await screen.findByRole("alert");

    expect(send).toHaveBeenLastCalledWith({ type: "selecting", selecting: false });
  });
});

describe("S-05 札を引く（接続の状態）", () => {
  it("接続前は、読み込み中を出す", () => {
    renderWithPotConnection(<DrawScreen />, { status: "connecting" });

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
  });

  it("切れている間も、取得済みの表示を残し、再接続中であることを添える", () => {
    renderWithPotConnection(<DrawScreen />, { view: memberDrawing, status: "reconnecting" });

    expect(screen.getByText("ラウンド 1 / 3")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("接続が切れました。再接続しています");
  });

  it("鍋が消えたときは、取得済みの表示を残さず、表示できないと伝える。開始前の鍋の削除の案内は出さない", () => {
    renderWithPotConnection(<DrawScreen />, { view: memberDrawing, status: "gone" });

    expect(screen.queryByText("ラウンド 1 / 3")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("この鍋を表示できません");
    expect(screen.getByRole("alert")).not.toHaveTextContent("30分");
  });
});
