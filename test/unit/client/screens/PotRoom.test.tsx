import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PotRoom, type PotRoomStage } from "@/client/screens/PotRoom.tsx";

describe("PotRoom", () => {
  it.each<[PotRoomStage, string]>([
    ["waiting", "待合"],
    ["draw", "札を引く"],
    ["simmer", "煮込み・実食"],
    ["result", "結果"],
  ])("%s の段階では「%s」の画面を表示する", (stage, title) => {
    render(<PotRoom stage={stage} />);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  it("知らない段階を受け取ったら、エラーにする", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<PotRoom stage={"constructor" as PotRoomStage} />)).toThrow("知らない段階");

    vi.restoreAllMocks();
  });
});
