import { dishFor } from "@test/worker/openai.ts";
import { connect, playRound, sql, startedPot, viewOf } from "@test/worker/pot-game.ts";
import { describe, expect, it, vi } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";

const dish = dishFor(2);
const contents = buildDishContents({
  concept: dish.concept,
  coreFeatures: dish.core_features,
  yamiPoint: dish.yami_point,
});

describe("前の版の Worker に戻したときの一品の保存", () => {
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
  it("本文は contents だけを送り、古い3項目、card_usages、割り当てを送らない", async () => {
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
      contents,
    });
    const sent = [JSON.stringify(view), ...received].join("\n");
    for (const key of ["concept", "coreFeatures", "yamiPoint", "card_usages"]) {
      expect(sent).not.toContain(`"${key}"`);
    }
    expect(sent).not.toContain(dish.card_usages[0]);
    const assignments = await sql<{ id: string }>(pot.potId, "SELECT id FROM assignment");
    for (const { id } of assignments) {
      expect(sent).not.toContain(id);
    }
    ws.close();
  });
});
