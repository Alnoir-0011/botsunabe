import type { CardInput } from "../../shared/card.ts";

export type Card = CardInput & { id: string };

export type CardsPage = { cards: Card[]; nextCursor: string | null; total: number };

export const sessionExpiredMessage = "ログインが切れました。ログインし直してください。";

export const tooManyRequestsMessage = "操作が多すぎます。しばらくしてからもう一度お試しください。";

export class CardsApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    // サーバーの本文をメッセージにしないのは、画面に出す文言を画面側の固定の日本語だけにするため
    super(`cards api failed: ${status}`);
    this.name = "CardsApiError";
    this.status = status;
  }
}

async function request(path: string, init?: { method: string; body?: CardInput }) {
  const response = await fetch(`/api/cards${path}`, {
    method: init?.method,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    throw new CardsApiError(response.status);
  }
  return response;
}

export async function fetchCards(cursor: string | null): Promise<CardsPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  return (await request(query)).json();
}

export async function createCard(input: CardInput): Promise<Card> {
  const response = await request("", { method: "POST", body: input });
  const body: { card: Card } = await response.json();
  return body.card;
}

export async function updateCard(id: string, input: CardInput): Promise<void> {
  await request(`/${encodeURIComponent(id)}`, { method: "PUT", body: input });
}

export async function deleteCard(id: string): Promise<void> {
  await request(`/${encodeURIComponent(id)}`, { method: "DELETE" });
}
