import type { HostView, PotSettings } from "../../shared/pot-settings.ts";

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

export async function fetchHostView(potId: string): Promise<HostView> {
  const response = await fetch(`/api/pots/${encodeURIComponent(potId)}`);
  if (!response.ok) {
    throw new PotsApiError(response.status);
  }
  return response.json();
}
