import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PotRoom, type PotRoomStage } from "@/client/screens/PotRoom.tsx";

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
    ["simmer", "煮込み・実食"],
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
