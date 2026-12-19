import type { HistoryPage, PotRecordView } from "../../shared/pot-record.ts";

export class HistoryApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    // サーバーの本文をメッセージにしないのは、画面に出す文言を画面側の固定の日本語だけにするため
    super(`history api failed: ${status}`);
    this.name = "HistoryApiError";
    this.status = status;
  }
}

export async function fetchPotRecord(
  recordId: string,
  signal?: AbortSignal,
): Promise<PotRecordView> {
  const response = await fetch(`/api/history/${encodeURIComponent(recordId)}`, { signal });
  if (!response.ok) {
    throw new HistoryApiError(response.status);
  }
  return response.json();
}

export async function fetchHistory(
  cursor: string | null,
  signal?: AbortSignal,
): Promise<HistoryPage> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await fetch(`/api/history${query}`, { signal });
  if (!response.ok) {
    throw new HistoryApiError(response.status);
  }
  return response.json();
}
