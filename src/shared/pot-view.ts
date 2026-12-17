import type { PotSettings } from "./pot-settings.ts";

// 手札は枚数だけで、中身は含めない
export type PotMemberView = {
  seat: number;
  nickname: string;
  isHost: boolean;
  isMe: boolean;
  handCount: number;
};

// 割り当て（誰が誰の手札から引くか）は、どの段階でも含めない。実食まで誰にも返さないため
export type PotProgress =
  | { stage: "waiting"; round: null }
  | { stage: "draw"; round: { number: number } };

type PotViewBase = {
  capacity: number;
  rounds: number;
  handSize: number;
  members: PotMemberView[];
} & PotProgress;

// 奉行にだけ、鍋の設定と招待トークンを返す
export type HostView = PotSettings & PotViewBase & { role: "host"; inviteToken: string };

export type MemberView = PotViewBase & { role: "member" };

export type PotView = HostView | MemberView;
