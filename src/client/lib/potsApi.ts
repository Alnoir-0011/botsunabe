import type { InviteView, PotSettings } from "../../shared/pot-settings.ts";
import type { PotView } from "../../shared/pot-view.ts";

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
