import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DrawScreen } from "@/client/screens/DrawScreen.tsx";
import type { HostView, MemberView, PotMemberView } from "@/shared/pot-view.ts";

const member = (overrides: Partial<PotMemberView> & Pick<PotMemberView, "seat" | "nickname">) =>
  ({ isHost: false, isMe: false, handCount: 3, ...overrides }) satisfies PotMemberView;

const members = [
  member({ seat: 0, nickname: "奉行太郎", isHost: true }),
  member({ seat: 1, nickname: "ゲスト花子" }),
];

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
};

const memberDrawing: MemberView = {
  role: "member",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  members: members.map((entry) => ({ ...entry, isMe: !entry.isHost })),
  stage: "draw",
  round: { number: 1 },
};

describe("S-05 札を引く", () => {
  it.each([
    ["奉行", hostDrawing],
    ["奉行以外", memberDrawing],
  ])("%sにも、ラウンドの番号と総数を出す", (_name, view) => {
    renderWithPotConnection(<DrawScreen />, { view });

    expect(screen.getByText("ラウンド 1 / 3")).toBeInTheDocument();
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
