import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { runExpiredAlarm } from "@test/worker/expire-pot.ts";
import { addClosingStep, resetClosingSteps } from "@test/worker/pot-game.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClosingStep } from "@/worker/pot/closing.ts";
import migrations from "@/worker/pot/migrations/migrations.js";
import { digestGuestToken } from "@/worker/pot/tokens.ts";

describe("Pot", () => {
  it("RPC で呼び出せる", async () => {
    const stub = exports.Pot.getByName("rpc-test");

    expect(await stub.ping()).toBe("pong");
  });

  it("鍋ごとに SQLite ストレージを持つ", async () => {
    const stub = exports.Pot.getByName("storage-test");

    const result = await runInDurableObject(stub, (_instance, state) => {
      return state.storage.sql.exec("SELECT 1 AS one").one();
    });

    expect(result).toEqual({ one: 1 });
  });
});

describe("Pot のマイグレーション", () => {
  it("鍋が起動したときに、生成済みのマイグレーションをすべて適用する", async () => {
    const stub = exports.Pot.getByName("migration-test");

    const applied = await runInDurableObject(stub, (_instance, state) => {
      return state.storage.sql.exec("SELECT COUNT(*) AS count FROM __drizzle_migrations").one();
    });

    expect(applied).toEqual({ count: migrations.journal.entries.length });
  });
});

afterEach(() => {
  resetClosingSteps();
});

describe("Pot を開く", () => {
  const settings = { capacity: 4, rounds: 3, handSize: 3, drawnCards: "keep" } as const;
  const host = { kind: "user", userId: "user-1", nickname: "Taro" } as const;

  const potRows = (stub: ReturnType<typeof exports.Pot.getByName>) =>
    runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("SELECT COUNT(*) AS count FROM pot").one(),
    );

  it("開き済みの鍋は、もう一度開けない", async () => {
    const stub = exports.Pot.getByName("open-twice");
    expect(await stub.open({ inviteToken: "open-twice", settings, host })).toBe("opened");

    expect(await stub.open({ inviteToken: "open-twice", settings, host })).toBe("alreadyOpened");
  });

  it("開き済みの鍋の設定を、開き直しで書き換えない", async () => {
    const stub = exports.Pot.getByName("open-keep-settings");
    await stub.open({ inviteToken: "open-keep-settings", settings, host });

    await stub.open({
      inviteToken: "other",
      settings: { ...settings, capacity: 2 },
      host: { kind: "user", userId: "user-2", nickname: "Hanako" },
    });

    expect(await stub.getView({ userId: "user-1" })).toEqual({
      ...settings,
      role: "host",
      stage: "waiting",
      round: null,
      inviteToken: "open-keep-settings",
      members: [{ seat: 0, nickname: "Taro", isHost: true, isMe: true, handCount: 0 }],
    });
  });

  it("開いてから30分後に、アラームを置く", async () => {
    const stub = exports.Pot.getByName("alarm-set");
    const before = Date.now();
    await stub.open({ inviteToken: "alarm-set", settings, host });

    const alarm = await runInDurableObject(stub, (_instance, state) => state.storage.getAlarm());

    expect(alarm).toBeGreaterThanOrEqual(before + 30 * 60 * 1000);
    expect(alarm).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
  });

  it("開いたときに、30分後を削除の期限として記録する", async () => {
    const stub = exports.Pot.getByName("deadline-set");
    const before = Date.now();
    await stub.open({ inviteToken: "deadline-set", settings, host });

    const row = await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("SELECT delete_at FROM pot").one(),
    );

    expect(row.delete_at).toBeGreaterThanOrEqual(before + 30 * 60 * 1000);
    expect(row.delete_at).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
  });

  it("待合のままアラームが鳴ったら、鍋を削除する", async () => {
    const stub = exports.Pot.getByName("alarm-waiting");
    await stub.open({ inviteToken: "alarm-waiting", settings, host });

    await runExpiredAlarm(stub);

    expect(await potRows(stub)).toEqual({ count: 0 });
    expect(await stub.getView({ userId: "user-1" })).toBeNull();
  });

  it("削除したあとも、同じ名前の鍋を開き直せる", async () => {
    const stub = exports.Pot.getByName("alarm-then-open");
    await stub.open({ inviteToken: "alarm-then-open", settings, host });
    await runExpiredAlarm(stub);

    await stub.open({ inviteToken: "alarm-then-open", settings, host });

    expect(await potRows(stub)).toEqual({ count: 1 });
  });

  it("開始済みの鍋も、アラームが鳴ったら削除する（鍋を閉じる処理ができるまでの暫定）", async () => {
    const stub = exports.Pot.getByName("alarm-playing");
    await stub.open({ inviteToken: "alarm-playing", settings, host });
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = 'playing'"),
    );

    await runExpiredAlarm(stub);

    expect(await potRows(stub)).toEqual({ count: 0 });
  });

  it("期限の前にアラームが鳴っても、開始済みの鍋を削除せず、期限にアラームを張り直す", async () => {
    const stub = exports.Pot.getByName("alarm-before-deadline");
    await stub.open({ inviteToken: "alarm-before-deadline", settings, host });
    const deleteAt = Date.now() + 24 * 60 * 60 * 1000;
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = 'playing', delete_at = ?", deleteAt),
    );

    await runDurableObjectAlarm(stub);

    expect(await potRows(stub)).toEqual({ count: 1 });
    expect(await runInDurableObject(stub, (_instance, state) => state.storage.getAlarm())).toBe(
      deleteAt,
    );
  });

  it("終了した鍋は、期限が来たら、閉じる前の処理を通してから削除する", async () => {
    const stub = exports.Pot.getByName("alarm-finished");
    await stub.open({ inviteToken: "alarm-finished", settings, host });
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = 'finished'"),
    );
    const step = vi.fn<ClosingStep>(async ({ db }) => {
      expect(await db.query.pot.findMany()).toHaveLength(1);
    });
    addClosingStep(step);

    await runExpiredAlarm(stub);

    expect(step).toHaveBeenCalledTimes(1);
    expect(await potRows(stub)).toEqual({ count: 0 });
  });

  it("終了した鍋の閉じる前の処理が失敗したら、削除しない", async () => {
    const stub = exports.Pot.getByName("alarm-finished-failing");
    await stub.open({ inviteToken: "alarm-finished-failing", settings, host });
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = 'finished'"),
    );
    addClosingStep(async () => {
      throw new Error("失敗");
    });

    await runExpiredAlarm(stub);

    expect(await potRows(stub)).toEqual({ count: 1 });
  });
});

describe("Pot のテーブルの制約", () => {
  const insertPot = (
    stub: ReturnType<typeof exports.Pot.getByName>,
    drawnCards: string,
    status: string,
  ) =>
    runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec(
        "INSERT INTO pot (id, invite_token, capacity, rounds, hand_size, drawn_cards, status) VALUES (1, 't', 4, 3, 3, ?, ?)",
        drawnCards,
        status,
      ),
    );

  it.each(["keep", "remove"])("引かれた札の扱い %s を受け付ける", async (drawnCards) => {
    const stub = exports.Pot.getByName(`constraint-drawn-ok-${drawnCards}`);

    await expect(insertPot(stub, drawnCards, "waiting")).resolves.toBeDefined();
  });

  it("知らない引かれた札の扱いは、DB が断る", async () => {
    const stub = exports.Pot.getByName("constraint-drawn-ng");

    await expect(insertPot(stub, "throw", "waiting")).rejects.toThrow(
      /pot_drawn_cards_values|CHECK/,
    );
  });

  it.each(["waiting", "playing", "finished"])("進行状態 %s を受け付ける", async (status) => {
    const stub = exports.Pot.getByName(`constraint-status-ok-${status}`);

    await expect(insertPot(stub, "keep", status)).resolves.toBeDefined();
  });

  it("知らない進行状態は、DB が断る", async () => {
    const stub = exports.Pot.getByName("constraint-status-ng");

    await expect(insertPot(stub, "keep", "closed")).rejects.toThrow(/pot_status_values|CHECK/);
  });

  it("2行目の鍋は、DB が断る", async () => {
    const stub = exports.Pot.getByName("constraint-single");
    await insertPot(stub, "keep", "waiting");

    await expect(
      runInDurableObject(stub, (_instance, state) =>
        state.storage.sql.exec(
          "INSERT INTO pot (id, invite_token, capacity, rounds, hand_size, drawn_cards) VALUES (2, 't', 4, 3, 3, 'keep')",
        ),
      ),
    ).rejects.toThrow(/pot_single_row|CHECK/);
  });
});

describe("Pot の参加者の照合", () => {
  const settings = { capacity: 4, rounds: 3, handSize: 3, drawnCards: "keep" } as const;

  it("ユーザー ID とゲストトークンの両方が別々の参加者に一致するときは、ユーザー ID の参加者を返す", async () => {
    const stub = exports.Pot.getByName("lookup-user-first");
    await stub.open({
      inviteToken: "lookup-user-first",
      settings,
      host: { kind: "user", userId: "user-1", nickname: "Taro" },
    });
    await stub.join({
      inviteToken: "lookup-user-first",
      participant: {
        kind: "guest",
        guestTokenDigest: await digestGuestToken("guest-a"),
        nickname: "ゲストA",
      },
    });

    const view = await stub.getView({ userId: "user-1", guestToken: "guest-a" });

    expect(view).toEqual(expect.objectContaining({ role: "host" }));
  });

  it("ユーザー ID が参加者になければ、ゲストトークンが参加者に一致しても、見つけない", async () => {
    const stub = exports.Pot.getByName("lookup-no-guest-fallback");
    await stub.open({
      inviteToken: "lookup-no-guest-fallback",
      settings,
      host: { kind: "user", userId: "user-1", nickname: "Taro" },
    });
    await stub.join({
      inviteToken: "lookup-no-guest-fallback",
      participant: {
        kind: "guest",
        guestTokenDigest: await digestGuestToken("guest-a"),
        nickname: "ゲストA",
      },
    });

    const view = await stub.getView({ userId: "user-2", guestToken: "guest-a" });

    expect(view).toBeNull();
  });

  it("ユーザー ID がなければ、ゲストトークンの参加者を返す", async () => {
    const stub = exports.Pot.getByName("lookup-guest");
    await stub.open({
      inviteToken: "lookup-guest",
      settings,
      host: { kind: "user", userId: "user-1", nickname: "Taro" },
    });
    await stub.join({
      inviteToken: "lookup-guest",
      participant: {
        kind: "guest",
        guestTokenDigest: await digestGuestToken("guest-a"),
        nickname: "ゲストA",
      },
    });

    const view = await stub.getView({ guestToken: "guest-a" });

    expect(view).toEqual(
      expect.objectContaining({
        role: "member",
        members: [
          expect.objectContaining({ nickname: "Taro", isMe: false }),
          expect.objectContaining({ nickname: "ゲストA", isMe: true }),
        ],
      }),
    );
  });
});
