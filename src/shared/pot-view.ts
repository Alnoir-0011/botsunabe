import type { PotSettings } from "./pot-settings.ts";
import type { SeasoningId } from "./seasoning.ts";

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

// 誰がどれに投票したかは含めない（秘匿性のルール）
export type SeasoningVoteCount = { seasoning: SeasoningId; votes: number };

// tally を全員に返すのは、同率1位でルーレットになる理由を、画面で伝えるため。誰がどれに投票したかは含めない
export type DecidedSeasoning = {
  seasoning: SeasoningId;
  lot: { candidates: SeasoningId[] } | null;
  tally: SeasoningVoteCount[];
};

// 確定前は、票の中身を含めない（秘匿性のルール）
export type SeasoningProgress = {
  votedCount: number;
  memberCount: number;
  hasVoted: boolean;
  seats: SeasoningSeatView[];
  decided: DecidedSeasoning | null;
};

export type SeasoningSeatView = { seat: number; hasVoted: boolean };

// 一品ができたかどうかは含めない。実食（F-10）まで、一品に関する情報を通信に載せないため。
// burnt を返すのは、3回とも失敗して止まった鍋が、画面で「煮込み中」のまま動いて見えないようにするため。
// resimmered（煮込み直し済み）を返すのは、焦げの1回目（奉行が煮込み直せる）と、煮込み直しでも焦げて確定した状態を、画面が見分けるため。
// burnt && resimmered は、一品なしで次へ進む状態
export type SimmerProgress = { burnt: boolean; resimmered: boolean };

// 実食で公開する一品。card_usages は記録用で、プレイヤーに返さない
export type DishView = {
  title: string;
  tagline: string;
  concept: string;
  coreFeatures: string[];
  yamiPoint: string;
  contents: string;
};

// 割り当て（誰が誰の手札から引いたか）と、使われた札の中身は含めない。使われた札は、持ち主にだけ HTTP で返す
export type RevealProgress = { dish: DishView };

// 結果（S-07）の一覧に出す分だけ。構想などを含めないのは、状態の配信のたびに、全ラウンドの一品を全接続へ送り続けないため
export type ResultDishView = Pick<DishView, "title" | "tagline">;

// 結果（S-07）の1ラウンド分。dish が空なのは、煮込み直しでも焦げて、一品なしで確定したラウンド。
// 割り当て、card_usages、札の中身は含めない
export type RoundResultView = {
  round: number;
  seasoning: SeasoningId;
  dish: ResultDishView | null;
};

// 割り当て（誰が誰の手札から引くか）は、どの段階でも含めない。実食でも、一品だけを公開し、割り当ては公開しないため
export type PotProgress =
  | { stage: "waiting"; round: null }
  | { stage: "draw"; round: { number: number }; draw: DrawProgress }
  | {
      stage: "seasoning";
      round: { number: number };
      draw: DrawProgress;
      seasoning: SeasoningProgress;
    }
  // draw と seasoning を持つのは、味付けの決まった演出（ルーレット）を、画面が見終わるまで、札を引く画面で続けるため
  | {
      stage: "simmer";
      round: { number: number };
      draw: DrawProgress;
      seasoning: SeasoningProgress & { decided: DecidedSeasoning };
      simmer: SimmerProgress;
    }
  // simmer と同じく draw と seasoning を持つのは、煮込みが演出より先に終わっても、画面が演出を見終わるまで待てるようにするため
  | {
      stage: "reveal";
      round: { number: number };
      draw: DrawProgress;
      seasoning: SeasoningProgress & { decided: DecidedSeasoning };
      reveal: RevealProgress;
    }
  // round は最終ラウンドの番号。results は全ラウンドを番号順に並べる
  | { stage: "result"; round: { number: number }; results: RoundResultView[] };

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
