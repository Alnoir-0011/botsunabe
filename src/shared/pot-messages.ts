import type { PotView } from "./pot-view.ts";

// サーバーからの形は検証しない。Zod を画面のバンドルに入れないため
export type PotServerMessage = { type: "state"; view: PotView };

// selecting は、札を選んでいる最中かどうか。引いたあとは、サーバーが自分で下ろす
export type PotClientMessage = { type: "refresh" } | { type: "selecting"; selecting: boolean };

// JSON にしないのは、DO を起こさない自動応答が、文字列の一致で動くため
export const pingMessage = "ping";
export const pongMessage = "pong";

export const maxClientMessageLength = 256;

export const pingIntervalMs = 25_000;
export const pongTimeoutMs = 10_000;
