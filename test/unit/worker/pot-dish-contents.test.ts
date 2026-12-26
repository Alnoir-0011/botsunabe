import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { dishFor } from "@test/worker/openai.ts";
import {
  connect,
  type GamePot,
  linkMembersToUsers,
  nextRound,
  playRound,
  sql,
  startedPot,
  stubOf,
  viewOf,
} from "@test/worker/pot-game.ts";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import { describe, expect, it, vi } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";
import migrations from "@/worker/pot/migrations/migrations.js";
import { recordPot } from "@/worker/pot/record-pot.ts";

const dish = dishFor(2);
const contents = buildDishContents({
  concept: dish.concept,
  coreFeatures: dish.core_features,
  yamiPoint: dish.yami_point,
});

// contents の列がない版の鍋に戻してから、今の版のマイグレーションを当て直す
const upgradeFromPreviousVersion = (pot: GamePot) =>
  runInDurableObject(stubOf(pot.potId), async (_instance, state) => {
    state.storage.sql.exec("ALTER TABLE dish DROP COLUMN contents");
    state.storage.sql.exec(
      "DELETE FROM __drizzle_migrations WHERE created_at = (SELECT MAX(created_at) FROM __drizzle_migrations)",
    );
    await migrate(drizzle(state.storage), migrations);
  });

describe("contents の列がない版で作った一品", () => {
  it("実食、結果、記録の保存を、古い3列から組み立てた contents で続けられる", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    await upgradeFromPreviousVersion(pot);

    const view = await viewOf(pot, pot.host);
    expect(view.stage === "reveal" && view.reveal.dish.contents).toBe(contents);

    expect((await nextRound(pot)).status).toBe(204);
    expect((await viewOf(pot, pot.host)).stage).toBe("result");
    await linkMembersToUsers(pot);
    await runInDurableObject(stubOf(pot.potId), (_instance, state) =>
      recordPot({ env, db: drizzle(state.storage), potId: pot.potId }),
    );
    const record = await env.DB.prepare("SELECT contents FROM dish_record WHERE pot_record_id = ?")
      .bind(pot.potId)
      .first();
    expect(record).toEqual({ contents });
  });

  it("前の版と同じ列だけで、一品を保存できる", async () => {
    const pot = await startedPot(2, { rounds: 1 });

    await sql(
      pot.potId,
      "INSERT INTO dish (id, round_id, title, tagline, concept, card_usages, core_features, yami_point, prompt_version, model) SELECT 'old', id, 't', 't', 'c', '[]', '[]', 'y', 'v2', 'm' FROM round",
    );

    expect(await sql(pot.potId, "SELECT contents FROM dish")).toEqual([{ contents: "" }]);
  });
});

describe("一品の保存", () => {
  it("煮込んだ一品は、古い3列と一緒に contents も書く", async () => {
    const pot = await startedPot(2);

    await playRound(pot);

    expect(await sql(pot.potId, "SELECT contents FROM dish")).toEqual([{ contents }]);
  });
});

describe("一品の配信", () => {
  it("contents と古い3項目の両方を送り、card_usages と割り当てを送らない", async () => {
    const pot = await startedPot(2);
    const { ws, received } = await connect(pot, pot.host);
    await playRound(pot);
    ws.send(JSON.stringify({ type: "refresh" }));

    // 待つのは、実食の配信が届く前に「含まれない」を確かめると、混入していても通るため
    await vi.waitFor(() =>
      expect(received.some((message) => message.includes('"stage":"reveal"'))).toBe(true),
    );
    const view = await viewOf(pot, pot.host);

    expect(view.stage === "reveal" && view.reveal.dish).toEqual({
      title: dish.title,
      tagline: dish.tagline,
      concept: dish.concept,
      coreFeatures: dish.core_features,
      yamiPoint: dish.yami_point,
      contents,
    });
    const sent = [JSON.stringify(view), ...received].join("\n");
    expect(sent).not.toContain("card_usages");
    expect(sent).not.toContain(dish.card_usages[0]);
    const assignments = await sql<{ id: string }>(pot.potId, "SELECT id FROM assignment");
    for (const { id } of assignments) {
      expect(sent).not.toContain(id);
    }
    ws.close();
  });
});
