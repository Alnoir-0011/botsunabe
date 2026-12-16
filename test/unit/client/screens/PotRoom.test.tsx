import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PotRoom, type PotRoomStage } from "@/client/screens/PotRoom.tsx";

function renderRoom(stage: PotRoomStage) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PotRoom stage={stage} potId="pot-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // 待合が招待URLを読みに行くため。応答を返さないのは、この画面のテストが見出しだけを確かめるため
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PotRoom", () => {
  it.each<[PotRoomStage, string]>([
    ["waiting", "待合"],
    ["draw", "札を引く"],
    ["simmer", "煮込み・実食"],
    ["result", "結果"],
  ])("%s の段階では「%s」の画面を表示する", (stage, title) => {
    renderRoom(stage);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  it("知らない段階を受け取ったら、エラーにする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => renderRoom("constructor" as PotRoomStage)).toThrow("知らない段階");

    vi.restoreAllMocks();
  });
});
