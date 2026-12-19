import {
  type PotClientMessage,
  type PotStateMessage,
  pingIntervalMs,
  pingMessage,
  pongMessage,
  pongTimeoutMs,
} from "../../shared/pot-messages.ts";
import type { PotView } from "../../shared/pot-view.ts";
import { fetchPotView, PotsApiError } from "./potsApi.ts";

// closed（閉じる処理を終えた鍋）を gone（削除された、参加していない）と分けるのは、閉じた鍋を「表示できません」と見せず、つなぎ直しもしないため
export type PotConnectionStatus = "connecting" | "open" | "reconnecting" | "gone" | "closed";

type Handlers = {
  onView: (view: PotView) => void;
  onStatus: (status: PotConnectionStatus) => void;
};

const baseDelayMs = 1000;
const maxDelayMs = 30_000;
const goneCheckTimeoutMs = 5000;

function socketUrl(potId: string) {
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${window.location.host}/api/pots/${encodeURIComponent(potId)}/ws`;
}

// ブラウザは、接続の失敗の理由（403、404、429 など）を WebSocket に渡さないので、鍋が消えたのかは GET で確かめる。
// 打ち切るのは、保留された GET が、つなぎ直しを止めたままにするため。
// AbortSignal.timeout にしないのは、テストの偽のタイマーで進められないため
async function isGone(potId: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), goneCheckTimeoutMs);
  try {
    await fetchPotView(potId, controller.signal);
    return false;
  } catch (error) {
    return error instanceof PotsApiError && error.status === 404;
  } finally {
    clearTimeout(timer);
  }
}

function isClosedMessage(value: unknown): boolean {
  return (
    typeof value === "object" && value !== null && (value as { type?: unknown }).type === "closed"
  );
}

function isStateMessage(value: unknown): value is PotStateMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { type, view } = value as { type?: unknown; view?: { members?: unknown } | null };
  return (
    type === "state" && typeof view === "object" && view !== null && Array.isArray(view.members)
  );
}

export type PotSocket = {
  stop: () => void;
  // 開いていない間に送ったものは捨てる。画面は、つなぎ直したあとに、必要な状態を送り直す
  send: (message: PotClientMessage) => void;
};

export function connectPot(potId: string, { onView, onStatus }: Handlers): PotSocket {
  let stopped = false;
  let socket: WebSocket | undefined;
  let attempt = 0;
  let everOpened = false;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;

  function clearHeartbeat() {
    clearInterval(pingTimer);
    clearTimeout(pongTimer);
    pongTimer = undefined;
  }

  function scheduleReconnect() {
    onStatus("reconnecting");
    // ジッターを入れるのは、サーバーの再起動などで一斉に切れた接続が、同じ時刻につなぎ直さないため
    const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) * (0.5 + Math.random() / 2);
    attempt += 1;
    reconnectTimer = setTimeout(open, delay);
  }

  function startHeartbeat(ws: WebSocket) {
    pingTimer = setInterval(() => {
      ws.send(pingMessage);
      waitForReply(ws);
    }, pingIntervalMs);
  }

  // 閉じた通知が来ないまま切れた接続は、返事が来ないことでしか見つけられない
  function waitForReply(ws: WebSocket) {
    pongTimer ??= setTimeout(() => drop(ws), pongTimeoutMs);
  }

  function drop(ws: WebSocket) {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    ws.close();
    handleClosed(true);
  }

  async function handleClosed(opened: boolean) {
    clearHeartbeat();
    if (stopped || closed) {
      return;
    }
    // つながらなかったときだけ確かめるのは、つながったあとの切断は、普通の回線の切断が多いため
    if (!opened && (await isGone(potId))) {
      if (!stopped) {
        onStatus("gone");
      }
      return;
    }
    if (!stopped) {
      scheduleReconnect();
    }
  }

  function open() {
    reconnectTimer = undefined;
    // 最初の試みだけ connecting にするのは、失敗の繰り返しの間、connecting と reconnecting が入れ替わらないようにするため
    if (!everOpened && attempt === 0) {
      onStatus("connecting");
    }
    const ws = new WebSocket(socketUrl(potId));
    socket = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      everOpened = true;
      onStatus("open");
      startHeartbeat(ws);
    };
    ws.onmessage = (event) => {
      // どのメッセージも返事とみなすのは、状態が届いている間は、つながっていると分かるため
      clearTimeout(pongTimer);
      pongTimer = undefined;
      if (event.data === pongMessage) {
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (isClosedMessage(message)) {
        // 閉じたあとの切断で、つなぎ直さないための印。サーバーは、このあと接続を閉じる
        closed = true;
        onStatus("closed");
        return;
      }
      if (isStateMessage(message)) {
        // attempt をここで戻すのは、つながった直後にサーバーが閉じる接続を、つながったとみなして1秒の待ちに戻さないため
        attempt = 0;
        onView(message.view);
      }
    };
    ws.onclose = () => {
      handleClosed(opened);
    };
  }

  function send(message: PotClientMessage) {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  // 回線が戻った合図で待たずにつなぐのは、バックオフの待ち時間が、戻った回線を使えないまま残るため
  const reconnectNow = () => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      open();
    }
  };
  // タブに戻ったときに取り直すのは、隠れている間にブラウザが接続を止めて、届かなかった更新があるかもしれないため。
  // 返事を待つのは、スリープ復帰で死んだ接続を、次の ping（最大25秒後）まで放置しないため
  const onVisible = () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    reconnectNow();
    if (socket?.readyState === WebSocket.OPEN) {
      send({ type: "refresh" });
      waitForReply(socket);
    }
  };
  const onOnline = reconnectNow;
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  open();

  const stop = () => {
    stopped = true;
    clearTimeout(reconnectTimer);
    clearHeartbeat();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    }
  };
  return { stop, send };
}
