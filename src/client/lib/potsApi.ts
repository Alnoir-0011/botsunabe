import type { CardInput } from "../../shared/card.ts";
import type {
  BringCardsInput,
  HandCardView,
  HandoverView,
  HandView,
  UsedCardView,
} from "../../shared/pot-hand.ts";
import type { InviteView, PotSettings } from "../../shared/pot-settings.ts";
import type { PotView } from "../../shared/pot-view.ts";
import type { SeasoningId } from "../../shared/seasoning.ts";

export type OpenPotInput = PotSettings & { nickname?: string };

export class PotsApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    // サーバーの本文をメッセージにしないのは、画面に出す文言を画面側の固定の日本語だけにするため
    super(`pots api failed: ${status}`);
    this.name = "PotsApiError";
    this.status = status;
  }
}

export async function openPot(input: OpenPotInput): Promise<{ potId: string }> {
  const response = await fetch("/api/pots", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

export async function fetchPotView(potId: string, signal?: AbortSignal): Promise<PotView> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}`, { signal });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

// 404 を null にするのは、参加していない人が招待URLを開くのは普通のことで、失敗として扱わないため
export async function fetchMembership(potId: string): Promise<PotView | null> {
  try {
    return await fetchPotView(potId);
  } catch (error) {
    if (error instanceof PotsApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function fetchInvite(inviteToken: string): Promise<InviteView> {
  const response = await fetch(`/api/invites/${encodeURIComponent(inviteToken)}`);
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

export type JoinPotInput = { inviteToken: string; nickname?: string };

export async function joinPot(potId: string, input: JoinPotInput): Promise<{ potId: string }> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

export async function fetchHand(potId: string, signal?: AbortSignal): Promise<HandCardView[]> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/hand`, { signal });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  const body: HandView = await response.json();
  return body.hand;
}

export async function fetchUsedCard(potId: string, signal?: AbortSignal): Promise<UsedCardView> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/used-card`, { signal });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  const body: { used: UsedCardView } = await response.json();
  return body.used;
}

export async function bringCards(potId: string, input: BringCardsInput): Promise<HandCardView[]> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/hand`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  const body: HandView = await response.json();
  return body.hand;
}

export async function removeHandCard(potId: string, handId: string): Promise<void> {
  const response = await fetch(
    `/api/pots/${encodeURIComponent(potId)}/hand/${encodeURIComponent(handId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

export async function updateHandCard(
  potId: string,
  handId: string,
  input: CardInput,
): Promise<HandCardView[]> {
  const response = await fetch(
    `/api/pots/${encodeURIComponent(potId)}/hand/${encodeURIComponent(handId)}`,
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) },
  );
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  const body: HandView = await response.json();
  return body.hand;
}

export async function startPot(potId: string): Promise<void> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/start`, { method: "POST" });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

export async function nextRoundPot(potId: string): Promise<void> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/next-round`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

export async function resimmerPot(potId: string): Promise<void> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/resimmer`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

// 成功しても本文がないのは、引いた本人にも、どの手札を引いたかを返さないため
export async function drawCard(potId: string, position: number): Promise<void> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/draw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ position }),
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

// 成功しても本文がないのは、票の中身を、投票した本人にも返さないため
export async function voteSeasoning(potId: string, seasoning: SeasoningId): Promise<void> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/seasoning-vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seasoning }),
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
}

export async function fetchHandover(potId: string, signal?: AbortSignal): Promise<HandoverView> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/handover`, { signal });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

export async function claimHandover(potId: string): Promise<{ count: number }> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}/handover`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}

// 失敗を握りつぶすのは、Cookie を消せなくても、離れる操作を止めないため
export async function leaveAsGuest(potId: string): Promise<void> {
  await fetch(`/api/pots/${encodeURIComponent(potId)}/guest-session`, { method: "DELETE" }).catch(
    () => undefined,
  );
}
