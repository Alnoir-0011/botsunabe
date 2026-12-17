import type { CardInput } from "./card.ts";

export type HandCardView = CardInput & {
  id: string;
  sourceCardId: string | null;
};

export type HandView = { hand: HandCardView[] };

export type BringCardsInput = { cardIds: string[] } | { cards: CardInput[] };

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
