import type { PotSettings } from "./pot-settings.ts";

// 手札は枚数だけで、中身は含めない
export type PotMemberView = {
  seat: number;
  nickname: string;
  isHost: boolean;
  isMe: boolean;
  handCount: number;
};

type PotViewBase = {
  capacity: number;
  handSize: number;
  members: PotMemberView[];
};

// 奉行にだけ、鍋の設定と招待トークンを返す
export type HostView = PotSettings & PotViewBase & { role: "host"; inviteToken: string };

export type MemberView = PotViewBase & { role: "member" };

export type PotView = HostView | MemberView;
