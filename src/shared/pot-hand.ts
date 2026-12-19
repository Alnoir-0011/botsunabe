import type { CardInput } from "./card.ts";

export type HandCardView = CardInput & {
  id: string;
  sourceCardId: string | null;
};

export type HandView = { hand: HandCardView[] };

export type BringCardsInput = { cardIds: string[] } | { cards: CardInput[] };

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 実食で、使われた札の持ち主にだけ返す。WebSocket には載せない（手札の中身と同じ扱い）。
// 誰が引いたかは含めない。round は、どのラウンドの実食で使われたか
export type UsedCardView = CardInput & { round: number };

// 引き継ぎ（F-13）の前に、ゲスト本人にだけ返す。説明と没になった理由を含めないのは、S-08 が一覧に出すのがタイトルだけのため
export type HandoverView = { cards: { title: string }[] };
