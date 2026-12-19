import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  addClosingStep,
  connect,
  finishedPot,
  type GamePot,
  nextRound,
  playRound,
  request,
  resetClosingSteps,
  setOfflineSince,
  sql,
  startedPot,
  stubOf,
} from "@test/worker/pot-game.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClosingStep } from "@/worker/pot/closing.ts";
import {
  closeAfterAllLeftMs,
  closeGiveUpAfterMs,
  closeRetryDelayMs,
  finishedTimeoutMs,
} from "@/worker/pot.ts";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

afterEach(() => {
  resetClosingSteps();
});

const exists = async (pot: GamePot) =>
  (await sql<{ count: number }>(pot.potId, "SELECT COUNT(*) AS count FROM pot"))[0]?.count === 1;

const alarmAt = (pot: GamePot) =>
  runInDurableObject(stubOf(pot.potId), (_instance, state) => state.storage.getAlarm());

// 0 にしないのは、結果になった時刻（削除の期限の1時間前）が大昔になり、再試行を諦める期限（24時間）も過ぎてしまうため
const expire = (pot: GamePot) => sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - 1);

const ringAlarm = (pot: GamePot) => runDurableObjectAlarm(stubOf(pot.potId));

// 再試行の待ち（5分）を、時計を進めずに終わらせる。待ちはメモリにだけ持つので、DO の中から直接戻す
const finishRetryWait = (pot: GamePot) =>
  runInDurableObject(stubOf(pot.potId), (instance) => {
    Reflect.set(instance, "closeNotBefore", 0);
  });

// 全員が、5分より前に離れた状態にする
const everyoneLeftLongAgo = async (pot: GamePot, ago = closeAfterAllLeftMs + 1000) => {
  for (const member of pot.members) {
    await setOfflineSince(pot.potId, member.nickname, Date.now() - ago);
  }
};

describe("全員が結果画面を離れたとき", () => {
  it("最後の人が離れてから5分たつと、閉じる前の処理を通してから、鍋を削除する", async () => {
    const pot = await finishedPot(3);
    const step = vi.fn<ClosingStep>(async () => {});
    addClosingStep(step);
    await everyoneLeftLongAgo(pot);

    await ringAlarm(pot);

    expect(step).toHaveBeenCalledTimes(1);
    expect(await exists(pot)).toBe(false);
    for (const member of pot.members) {
      expect((await request(`/api/pots/${pot.potId}`, { cookie: member.cookie })).status).toBe(404);
    }
  });

  it("5分に満たなければ閉じず、5分たつ時刻にアラームを置く", async () => {
    const pot = await finishedPot(2);
    const left = Date.now() - 60 * 1000;
    for (const member of pot.members) {
      await setOfflineSince(pot.potId, member.nickname, left);
    }

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    expect(await alarmAt(pot)).toBe(left + closeAfterAllLeftMs);
  });

  it("5分の起点は、最後に離れた人の時刻", async () => {
    const pot = await finishedPot(2);
    const [first, last] = pot.members;
    if (!first || !last) {
      throw new Error("参加者がいません");
    }
    await setOfflineSince(pot.potId, first.nickname, Date.now() - closeAfterAllLeftMs - 1000);
    await setOfflineSince(pot.potId, last.nickname, Date.now() - 60 * 1000);

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
  });

  it("1人でも接続中なら、ほかの全員が5分以上離れていても、閉じない", async () => {
    const pot = await finishedPot(3);
    const [host, ...others] = pot.members;
    if (!host) {
      throw new Error("奉行がいません");
    }
    for (const member of others) {
      await setOfflineSince(pot.potId, member.nickname, Date.now() - closeAfterAllLeftMs - 1000);
    }
    await connect(pot, host);

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
  });

  it("再読み込みのように、5分以内に戻ってきた人がいれば、閉じない", async () => {
    const pot = await finishedPot(2);
    await everyoneLeftLongAgo(pot);
    const [host] = pot.members;
    if (!host) {
      throw new Error("奉行がいません");
    }
    await connect(pot, host);

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
  });

  it("接続が切れたことを、結果の鍋でも覚える（離れた時刻を印にする）", async () => {
    const pot = await finishedPot(2);
    const host = await connect(pot, pot.host);
    const before = Date.now();

    host.ws.close(1000, "leave");

    await vi.waitFor(async () => {
      const [row] = await sql<{ offline_since: number | null }>(
        pot.potId,
        "SELECT offline_since FROM member WHERE is_host = 1",
      );
      expect(row?.offline_since).toBeGreaterThanOrEqual(before);
    });
  });

  it("結果になる前は、全員が離れても、この処理で閉じない", async () => {
    const pot = await startedPot(2);
    const step = vi.fn<ClosingStep>(async () => {});
    addClosingStep(step);
    await everyoneLeftLongAgo(pot, 10 * closeAfterAllLeftMs);

    await ringAlarm(pot);

    expect(step).not.toHaveBeenCalled();
    expect(await exists(pot)).toBe(true);
  });
});

describe("結果になってから時間がたったとき", () => {
  it("閉じる期限が来たら、接続中の人がいても、閉じる前の処理を通してから削除する", async () => {
    const pot = await finishedPot(2);
    const step = vi.fn<ClosingStep>(async () => {});
    addClosingStep(step);
    await connect(pot, pot.host);
    await expire(pot);

    await ringAlarm(pot);

    expect(step).toHaveBeenCalledTimes(1);
    expect(await exists(pot)).toBe(false);
  });

  it("期限の前は、接続中の人がいる間、閉じず、次のアラームは期限（1時間後）を超えない", async () => {
    const pot = await finishedPot(2);
    await Promise.all(pot.members.map((member) => connect(pot, member)));

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    expect(await alarmAt(pot)).toBeLessThanOrEqual(Date.now() + finishedTimeoutMs);
  });

  it("開始後に結果へ届かない鍋は、期限が来たら、閉じる前の処理を通さず削除する", async () => {
    const pot = await startedPot(2);
    const step = vi.fn<ClosingStep>(async () => {});
    addClosingStep(step);
    await expire(pot);

    await ringAlarm(pot);

    expect(step).not.toHaveBeenCalled();
    expect(await exists(pot)).toBe(false);
  });
});

describe("閉じる前の処理", () => {
  it("鍋のデータを削除する前に、順に実行される", async () => {
    const pot = await finishedPot(2);
    const calls: string[] = [];
    for (const name of ["記録", "引き継ぎ"]) {
      addClosingStep(async ({ db }) => {
        const rows = await db.query.pot.findMany();
        calls.push(`${name}:${rows.length}`);
      });
    }
    await expire(pot);

    await ringAlarm(pot);

    expect(calls).toEqual(["記録:1", "引き継ぎ:1"]);
  });

  it("失敗したら、鍋を削除せず、結果のまま残し、あとでアラームを置き直す", async () => {
    const pot = await finishedPot(2);
    addClosingStep(async () => {
      throw new Error("D1 に書けません");
    });
    await expire(pot);
    const before = Date.now();

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    expect(await alarmAt(pot)).toBeGreaterThanOrEqual(before + closeRetryDelayMs);
  });

  it("失敗したあとに接続が切れても、再試行の待ちを縮めない", async () => {
    const pot = await finishedPot(2);
    const host = await connect(pot, pot.host);
    addClosingStep(async () => {
      throw new Error("D1 に書けません");
    });
    await expire(pot);
    const before = Date.now();
    await ringAlarm(pot);

    host.ws.close(1000, "leave");

    await vi.waitFor(async () => {
      const [row] = await sql<{ offline_since: number | null }>(
        pot.potId,
        "SELECT offline_since FROM member WHERE is_host = 1",
      );
      expect(row?.offline_since).toBeGreaterThanOrEqual(before);
    });
    expect(await alarmAt(pot)).toBeGreaterThanOrEqual(before + closeRetryDelayMs);
  });

  it("閉じる期限を過ぎた結果の鍋には、失敗して残っていても、参加者として入れない（表示も接続も 404）", async () => {
    const pot = await finishedPot(2);
    addClosingStep(async () => {
      throw new Error("D1 に書けません");
    });
    await expire(pot);
    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    expect((await request(`/api/pots/${pot.potId}`, { cookie: pot.host.cookie })).status).toBe(404);
    await expect(connect(pot, pot.host)).rejects.toThrow("404");
  });

  it("直ったあとのアラームで、もう一度試して閉じる", async () => {
    const pot = await finishedPot(2);
    let failing = true;
    addClosingStep(async () => {
      if (failing) {
        throw new Error("D1 に書けません");
      }
    });
    await expire(pot);
    await ringAlarm(pot);

    failing = false;
    await finishRetryWait(pot);
    await ringAlarm(pot);

    expect(await exists(pot)).toBe(false);
  });

  it("再試行の待ちの途中でアラームが鳴っても、閉じる前の処理を呼び直さない", async () => {
    const pot = await finishedPot(2);
    const step = vi.fn<ClosingStep>(async () => {
      throw new Error("D1 に書けません");
    });
    addClosingStep(step);
    await expire(pot);
    await ringAlarm(pot);

    await ringAlarm(pot);

    expect(step).toHaveBeenCalledTimes(1);
  });

  it("失敗した処理の後ろは実行しない", async () => {
    const pot = await finishedPot(2);
    const after = vi.fn<ClosingStep>(async () => {});
    addClosingStep(async () => {
      throw new Error("失敗");
    }, after);
    await expire(pot);

    await ringAlarm(pot);

    expect(after).not.toHaveBeenCalled();
  });
});

describe("閉じる前の処理が失敗し続けたとき", () => {
  // 結果になった時刻は、削除の期限の1時間前
  const finishedAgo = (pot: GamePot, ago: number) =>
    sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - ago + finishedTimeoutMs);

  it("結果になってから24時間たっていたら、記録なしで削除する", async () => {
    const pot = await finishedPot(2);
    addClosingStep(async () => {
      throw new Error("D1 に書けません");
    });
    await finishedAgo(pot, closeGiveUpAfterMs + 1000);

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(false);
  });

  it("24時間に満たなければ、削除せず、再試行を待つ", async () => {
    const pot = await finishedPot(2);
    addClosingStep(async () => {
      throw new Error("D1 に書けません");
    });
    await finishedAgo(pot, closeGiveUpAfterMs - 60 * 1000);
    const before = Date.now();

    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    expect(await alarmAt(pot)).toBeGreaterThanOrEqual(before + closeRetryDelayMs);
  });

  it("24時間たっていても、閉じる前の処理が成功すれば、普通に閉じる", async () => {
    const pot = await finishedPot(2);
    const step = vi.fn<ClosingStep>(async () => {});
    addClosingStep(step);
    await finishedAgo(pot, closeGiveUpAfterMs + 1000);

    await ringAlarm(pot);

    expect(step).toHaveBeenCalledTimes(1);
    expect(await exists(pot)).toBe(false);
  });
});

describe("閉じたことの知らせ", () => {
  it("閉じるとき、接続中の全員に、閉じたことを知らせてから、接続を閉じる", async () => {
    const pot = await finishedPot(2);
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await expire(pot);

    await ringAlarm(pot);

    await vi.waitFor(() => {
      for (const { received, closeCode } of sockets) {
        expect(received.at(-1)).toBe('{"type":"closed"}');
        expect(closeCode()).toBe(1001);
      }
    });
  });

  it("結果に届かないまま期限で削除するときは、閉じたことを知らせない", async () => {
    const pot = await startedPot(2);
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await expire(pot);

    await ringAlarm(pot);

    await vi.waitFor(() => {
      for (const { received, closeCode } of sockets) {
        expect(received.join("")).not.toContain("closed");
        expect(closeCode()).toBe(1001);
      }
    });
  });
});

describe("奉行が閉じる操作", () => {
  it("ない（奉行にも、鍋を閉じる API は用意しない）", async () => {
    const pot = await finishedPot(2);

    const response = await request(`/api/pots/${pot.potId}/close`, {
      method: "POST",
      cookie: pot.host.cookie,
    });

    expect(response.status).toBe(404);
    expect(await exists(pot)).toBe(true);
  });
});

describe("結果への遷移", () => {
  it("全員の接続が切れて5分以上たっていても、結果にした時点から数え直して、すぐには閉じない", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    await everyoneLeftLongAgo(pot, 10 * closeAfterAllLeftMs);
    const before = Date.now();

    expect((await nextRound(pot)).status).toBe(204);
    await ringAlarm(pot);

    expect(await exists(pot)).toBe(true);
    const rows = await sql<{ offline_since: number }>(
      pot.potId,
      "SELECT offline_since FROM member",
    );
    expect(rows.every((row) => row.offline_since >= before)).toBe(true);
  });

  it("閉じる期限（開始から24時間）を過ぎた鍋は、結果へ進めない", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    await expire(pot);

    expect((await nextRound(pot)).status).toBe(409);

    const [row] = await sql<{ status: string }>(pot.potId, "SELECT status FROM pot");
    expect(row?.status).toBe("playing");
  });
});
