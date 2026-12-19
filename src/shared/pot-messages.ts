import type { PotView } from "./pot-view.ts";

// closed は、鍋が閉じる処理を終えた知らせ。接続を閉じる前に送るのは、画面が、つなぎ直して「削除された」と見せず、閉じたことを伝えるため。
// サーバーからの形は検証しない。Zod を画面のバンドルに入れないため
export type PotStateMessage = { type: "state"; view: PotView };

export type PotServerMessage = PotStateMessage | { type: "closed" };

// selecting は、札を選んでいる最中かどうか。引いたあとは、サーバーが自分で下ろす
export type PotClientMessage = { type: "refresh" } | { type: "selecting"; selecting: boolean };

// JSON にしないのは、DO を起こさない自動応答が、文字列の一致で動くため
export const pingMessage = "ping";
export const pongMessage = "pong";

export const maxClientMessageLength = 256;

export const pingIntervalMs = 25_000;
export const pongTimeoutMs = 10_000;
