import type { PotSettings } from "./pot-settings.ts";

// 手札は枚数だけで、中身は含めない
export type PotMemberView = {
  seat: number;
  nickname: string;
  isHost: boolean;
  isMe: boolean;
  handCount: number;
};

// 引く段階の進み具合。席ごとの引き終わりは返すが、誰の手札から引いたかは含めない。
// slotCount は、自分がまだ引いていないときだけ、引ける裏向きの札の枚数（引いたあとは 0）。
// 位置は 0 から slotCount - 1 までの番号で、どの手札かは分からない
export type DrawProgress = {
  drawnCount: number;
  memberCount: number;
  hasDrawn: boolean;
  slotCount: number;
  seats: DrawSeatView[];
};

// 席ごとの引き終わりと選択中。割り当て（誰の手札から引くか）は分からない。席順で、PotMemberView.seat と結ぶ
export type DrawSeatView = { seat: number; hasDrawn: boolean; isSelecting: boolean };

// 割り当て（誰が誰の手札から引くか）は、どの段階でも含めない。実食まで誰にも返さないため
export type PotProgress =
  | { stage: "waiting"; round: null }
  | { stage: "draw"; round: { number: number }; draw: DrawProgress };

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
