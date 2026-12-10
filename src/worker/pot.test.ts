import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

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
  it("鍋が起動したときに Drizzle のマイグレーションを適用する", async () => {
    const stub = exports.Pot.getByName("migration-test");

    const tables = await runInDurableObject(stub, (_instance, state) => {
      return state.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE name = '__drizzle_migrations'")
        .toArray();
    });

    expect(tables).toEqual([{ name: "__drizzle_migrations" }]);
  });
});
