import { describe, expect, it } from "vitest";
import { seatMembers } from "@/client/lib/seatLayout.ts";
import type { PotMemberView } from "@/shared/pot-view.ts";

const member = (seat: number, isMe = false): PotMemberView => ({
  seat,
  nickname: `席${seat}`,
  isHost: seat === 0,
  isMe,
  handCount: 0,
});

const positionsBySeat = (members: PotMemberView[]) =>
  Object.fromEntries(seatMembers(members).map(({ member, position }) => [member.seat, position]));

describe("seatMembers", () => {
  it("自分を下に置く", () => {
    expect(positionsBySeat([member(0), member(1, true)])[1]).toBe("bottom");
  });

  it("2人のときは、相手を向かいの上に置く", () => {
    expect(positionsBySeat([member(0, true), member(1)])).toEqual({ 0: "bottom", 1: "top" });
  });

  it("3人のときは、ほかの2人を左と右に置く", () => {
    expect(positionsBySeat([member(0, true), member(1), member(2)])).toEqual({
      0: "bottom",
      1: "left",
      2: "right",
    });
  });

  it("4人のときは、自分の次の席から時計回りに、左、上、右へ置く", () => {
    expect(positionsBySeat([member(0), member(1, true), member(2), member(3)])).toEqual({
      1: "bottom",
      2: "left",
      3: "top",
      0: "right",
    });
  });

  it("自分がいないとき（状態が壊れているとき）は、誰も置かない", () => {
    expect(seatMembers([member(0), member(1)])).toEqual([]);
  });

  it("自分だけのときは、自分だけを下に置く", () => {
    expect(positionsBySeat([member(0, true)])).toEqual({ 0: "bottom" });
  });
});
