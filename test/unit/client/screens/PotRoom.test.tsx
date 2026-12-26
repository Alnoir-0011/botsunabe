import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PotRoom, type PotRoomStage, potRoomStage } from "@/client/screens/PotRoom.tsx";
import type { PotProgress, PotView } from "@/shared/pot-view.ts";

function renderRoom(stage: PotRoomStage) {
  renderWithPotConnection(<PotRoom stage={stage} />, { status: "connecting" });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PotRoom", () => {
  it.each<[PotRoomStage, string]>([
    ["waiting", "待合"],
    ["draw", "札を引く"],
    ["result", "結果"],
  ])("%s の段階では「%s」の画面を表示する", (stage, title) => {
    renderRoom(stage);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  it("知らない段階を受け取ったら、エラーにする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => renderRoom("constructor" as PotRoomStage)).toThrow("知らない段階");
  });
});

describe("potRoomStage", () => {
  const view = (progress: PotProgress): PotView => ({
    role: "member",
    capacity: 2,
    rounds: 3,
    handSize: 3,
    members: [],
    ...progress,
  });

  it.each<{ name: string; potView: PotView | undefined; stage: PotRoomStage }>([
    { name: "接続前（鍋の状態がない）", potView: undefined, stage: "waiting" },
    { name: "待合", potView: view({ stage: "waiting", round: null }), stage: "waiting" },
    {
      name: "開始したあと",
      potView: view({
        stage: "draw",
        round: { number: 1 },
        draw: { drawnCount: 0, memberCount: 2, hasDrawn: false, slotCount: 3, seats: [] },
      }),
      stage: "draw",
    },
    {
      name: "全員が引き終わって、味付けを投票する",
      potView: view({
        stage: "seasoning",
        round: { number: 1 },
        draw: { drawnCount: 2, memberCount: 2, hasDrawn: true, slotCount: 0, seats: [] },
        seasoning: { votedCount: 0, memberCount: 2, hasVoted: false, seats: [], decided: null },
      }),
      stage: "draw",
    },
    {
      name: "味付けが決まって、煮込んでいる",
      potView: view({
        stage: "simmer",
        round: { number: 1 },
        draw: { drawnCount: 2, memberCount: 2, hasDrawn: true, slotCount: 0, seats: [] },
        seasoning: {
          votedCount: 2,
          memberCount: 2,
          hasVoted: true,
          seats: [],
          decided: { seasoning: "kids", lot: null, tally: [] },
        },
        simmer: { burnt: false, resimmered: false },
      }),
      stage: "draw",
    },
    {
      name: "実食",
      potView: view({
        stage: "reveal",
        round: { number: 1 },
        draw: { drawnCount: 2, memberCount: 2, hasDrawn: true, slotCount: 0, seats: [] },
        seasoning: {
          votedCount: 2,
          memberCount: 2,
          hasVoted: true,
          seats: [],
          decided: { seasoning: "kids", lot: null, tally: [] },
        },
        reveal: {
          dish: {
            title: "一品",
            tagline: "",
            concept: "",
            coreFeatures: [],
            yamiPoint: "",
            contents: "",
          },
        },
      }),
      stage: "draw",
    },
    {
      name: "最終ラウンドのあとの結果",
      potView: view({ stage: "result", round: { number: 3 }, results: [] }),
      stage: "result",
    },
  ])("$name のときは、$stage の段階にする", ({ potView, stage }) => {
    expect(potRoomStage(potView)).toBe(stage);
  });
});
