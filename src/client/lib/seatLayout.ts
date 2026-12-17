import type { PotMemberView } from "../../shared/pot-view.ts";

export type SeatPosition = "top" | "left" | "right" | "bottom";

// 自分を下に固定し、ほかの人を席順に時計回り（左、上、右）へ並べる。
// 2人のときに上へ置くのは、向かい合わせにするため。3人のときに上を空けるのは、左右対称にするため
const positionsByOthers: Record<number, SeatPosition[]> = {
  0: [],
  1: ["top"],
  2: ["left", "right"],
  3: ["left", "top", "right"],
};

export type SeatedMember = { member: PotMemberView; position: SeatPosition };

export function seatMembers(members: PotMemberView[]): SeatedMember[] {
  const me = members.find((member) => member.isMe);
  if (!me) {
    return [];
  }
  const others = members
    .filter((member) => !member.isMe)
    .sort((a, b) => ((a.seat - me.seat + 4) % 4) - ((b.seat - me.seat + 4) % 4));
  const positions = positionsByOthers[others.length] ?? [];
  return [
    ...others.map((member, index) => ({ member, position: positions[index] ?? "top" })),
    { member: me, position: "bottom" },
  ];
}
