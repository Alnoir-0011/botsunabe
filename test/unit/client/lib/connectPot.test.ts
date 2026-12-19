import { FakeWebSocket } from "@test/client/fakeWebSocket.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectPot, type PotConnectionStatus, type PotSocket } from "@/client/lib/connectPot.ts";
import type { PotView } from "@/shared/pot-view.ts";

const view: PotView = {
  role: "member",
  capacity: 4,
  rounds: 3,
  handSize: 3,
  stage: "waiting",
  round: null,
  members: [{ seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 0 }],
};

let statuses: PotConnectionStatus[];
let views: PotView[];
let potResponse: () => Response;
let stop: () => void;
let send: PotSocket["send"];

function start(potId = "pot-1") {
  const socket = connectPot(potId, {
    onView: (next) => views.push(next),
    onStatus: (status) => statuses.push(status),
  });
  stop = socket.stop;
  send = socket.send;
}

const currentStatus = () => statuses.at(-1);

beforeEach(() => {
  vi.useFakeTimers();
  // 待ち時間を最大側に固定するのは、ジッターで時間がぶれると、待ち時間の倍増を確かめられないため
  vi.spyOn(Math, "random").mockReturnValue(1);
  FakeWebSocket.install();
  statuses = [];
  views = [];
  potResponse = () => Response.json({ error: "x" }, { status: 500 });
  vi.stubGlobal("fetch", async () => potResponse());
});

afterEach(() => {
  stop?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("鍋への接続", () => {
  it("鍋の WebSocket の経路へ、同じホストでつなぐ", () => {
    start("pot-1");

    expect(FakeWebSocket.latest.url).toBe(`ws://${window.location.host}/api/pots/pot-1/ws`);
  });

  it("つなぐ間は connecting、つながったら open にする", () => {
    start();
    expect(currentStatus()).toBe("connecting");

    FakeWebSocket.latest.open();

    expect(currentStatus()).toBe("open");
  });

  it("届いた状態を、そのまま渡す", () => {
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive({ type: "state", view });

    expect(views).toEqual([view]);
  });

  it.each([
    ["JSON でない本文", "not json"],
    ["view がない状態", JSON.stringify({ type: "state" })],
    ["members がない view", JSON.stringify({ type: "state", view: {} })],
  ])("壊れたメッセージ（%s）は、無視して、接続を保つ", (_name, text) => {
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive(text);

    expect(views).toEqual([]);
    expect(currentStatus()).toBe("open");
  });

  it("知らない種類のメッセージは、無視する", () => {
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive({ type: "other", view });

    expect(views).toEqual([]);
  });
});

describe("再接続", () => {
  it("つながったあとに切れたら、1秒後に、つなぎ直す", async () => {
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.serverClose();
    expect(currentStatus()).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("つなぎ直せなかったら、待ち時間を倍にしていき、30秒を超えない", async () => {
    potResponse = () => Response.json({ error: "x" }, { status: 500 });
    start();
    const waits: number[] = [];

    for (let i = 0; i < 7; i++) {
      FakeWebSocket.latest.serverClose();
      await vi.advanceTimersByTimeAsync(0);
      const before = FakeWebSocket.instances.length;
      let waited = 0;
      while (FakeWebSocket.instances.length === before) {
        await vi.advanceTimersByTimeAsync(500);
        waited += 500;
      }
      waits.push(waited);
    }

    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it("つなぎ直せたら、待ち時間を1秒に戻す", async () => {
    start();
    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2000);
    FakeWebSocket.latest.open();
    expect(currentStatus()).toBe("open");
    FakeWebSocket.latest.receive({ type: "state", view });

    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(1000);

    expect(FakeWebSocket.instances).toHaveLength(4);
  });

  it("つながっても状態を受け取る前に切れる接続は、待ち時間を戻さず、倍にしていく", async () => {
    start();
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(1000);
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();

    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);

    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it("鍋の確認が返らなくても、5秒で打ち切って、つなぎ直す", async () => {
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
        }),
    );
    start();

    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(4999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1 + 1000);

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(currentStatus()).not.toBe("gone");
  });

  it("つなぎ直したあとの状態も、画面へ渡す", async () => {
    start();
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(1000);
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive({ type: "state", view });

    expect(views).toEqual([view]);
  });

  it("つながらず、鍋を確かめて 404 なら、つなぎ直さずに gone にする", async () => {
    potResponse = () => Response.json({ error: "Not Found" }, { status: 404 });
    start();

    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(currentStatus()).toBe("gone");
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("つながらず、鍋を確かめて 404 以外なら、つなぎ直す", async () => {
    potResponse = () => Response.json({ error: "x" }, { status: 429 });
    start();

    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(1000);

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(currentStatus()).toBe("reconnecting");
  });

  it("つながったあとの切断では、鍋を確かめずにつなぎ直す", async () => {
    const fetchSpy = vi.fn(async () => potResponse());
    vi.stubGlobal("fetch", fetchSpy);
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(1000);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("回線が戻ったら、待たずにつなぎ直す", async () => {
    start();
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();

    window.dispatchEvent(new Event("online"));

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("止めたあとは、つなぎ直さず、接続を閉じる", async () => {
    start();
    const first = FakeWebSocket.latest;
    first.open();

    stop();
    first.serverClose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(first.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe("鍋が閉じたとき", () => {
  it("closed を受け取ったら closed にし、そのあとの切断では、つなぎ直さない", async () => {
    start();
    const first = FakeWebSocket.latest;
    first.open();

    first.receive({ type: "closed" });
    first.serverClose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(currentStatus()).toBe("closed");
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(views).toEqual([]);
  });

  it("閉じたあとは、タブが見えるようになっても、回線が戻っても、つなぎ直さない", async () => {
    start();
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.receive({ type: "closed" });
    FakeWebSocket.latest.serverClose();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(currentStatus()).toBe("closed");
  });

  it("閉じたあとは、鍋が消えたかの確認（GET）もしない", async () => {
    const fetchMock = vi.fn(async () => potResponse());
    vi.stubGlobal("fetch", fetchMock);
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive({ type: "closed" });
    FakeWebSocket.latest.serverClose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("接続の見張り", () => {
  it("25秒ごとに ping を送る", async () => {
    start();
    FakeWebSocket.latest.open();

    await vi.advanceTimersByTimeAsync(25_000);

    expect(FakeWebSocket.latest.sent).toEqual(["ping"]);
  });

  it("ping に返事が来なければ、10秒後に切って、つなぎ直す", async () => {
    start();
    const first = FakeWebSocket.latest;
    first.open();

    await vi.advanceTimersByTimeAsync(25_000 + 10_000);

    expect(first.closed).toBe(true);
    expect(currentStatus()).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("ping に pong が返れば、つないだままにする", async () => {
    start();
    FakeWebSocket.latest.open();
    await vi.advanceTimersByTimeAsync(25_000);

    FakeWebSocket.latest.receive("pong");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(currentStatus()).toBe("open");
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("pong は、状態として扱わない", () => {
    start();
    FakeWebSocket.latest.open();

    FakeWebSocket.latest.receive("pong");

    expect(views).toEqual([]);
  });

  it("タブが見えるようになったら、refresh を送って取り直す", () => {
    start();
    FakeWebSocket.latest.open();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));

    expect(FakeWebSocket.latest.sent).toEqual([JSON.stringify({ type: "refresh" })]);
  });

  it("タブが見えるようになってから10秒、何も届かなければ、切ってつなぎ直す", async () => {
    start();
    const first = FakeWebSocket.latest;
    first.open();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("タブが見えるようになって、状態が届けば、つないだままにする", async () => {
    start();
    FakeWebSocket.latest.open();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));
    FakeWebSocket.latest.receive({ type: "state", view });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(FakeWebSocket.latest.closed).toBe(false);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("再接続を待っている間にタブが見えるようになったら、待たずにつなぎ直す", () => {
    start();
    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("タブが隠れたときは、何も送らない", () => {
    start();
    FakeWebSocket.latest.open();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

    document.dispatchEvent(new Event("visibilitychange"));

    expect(FakeWebSocket.latest.sent).toEqual([]);
  });
});

describe("メッセージの送信", () => {
  it("つながっている間は、送ったメッセージを JSON にして、そのまま送る", () => {
    start();
    FakeWebSocket.latest.open();

    send({ type: "selecting", selecting: true });

    expect(FakeWebSocket.latest.sent).toEqual([
      JSON.stringify({ type: "selecting", selecting: true }),
    ]);
  });

  it("つながる前と、切れている間は、送らずに捨てる（つなぎ直したあとの送り直しは、画面の役目）", () => {
    start();
    send({ type: "selecting", selecting: true });
    expect(FakeWebSocket.latest.sent).toEqual([]);

    FakeWebSocket.latest.open();
    FakeWebSocket.latest.serverClose();
    send({ type: "selecting", selecting: true });

    expect(FakeWebSocket.latest.sent).toEqual([]);
  });
});
