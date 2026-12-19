import { env } from "cloudflare:workers";
import { dishFor, responsesBody, stubOpenAi } from "@test/worker/openai.ts";
import {
  connect,
  type GamePot,
  handSize,
  nextRound,
  playRound,
  post,
  request,
  roundCount,
  sql,
  startedPot,
  viewOf,
} from "@test/worker/pot-game.ts";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

const slotCounts = async (pot: GamePot, roundNumber: number) =>
  (
    await sql<{ count: number }>(
      pot.potId,
      `SELECT COUNT(*) AS count FROM draw_slot
       JOIN assignment ON assignment.id = draw_slot.assignment_id
       JOIN round ON round.id = assignment.round_id
       WHERE round.number = ?
       GROUP BY assignment.id`,
      roundNumber,
    )
  ).map(({ count }) => count);

describe("次のラウンドへ", () => {
  it("実食のあと、奉行が進めると、ラウンド2が引く段階で始まる", async () => {
    const pot = await startedPot(3);
    await playRound(pot);

    const response = await nextRound(pot);

    expect(response.status).toBe(204);
    for (const member of pot.members) {
      expect(await viewOf(pot, member)).toMatchObject({ stage: "draw", round: { number: 2 } });
    }
  });

  it("新しいラウンドの割り当ては、自分を引かず、引く人も引かれる人も1回ずつ", async () => {
    const pot = await startedPot(4);
    await playRound(pot);
    await nextRound(pot);

    const rows = await sql<{ drawer_id: string; drawee_id: string }>(
      pot.potId,
      "SELECT drawer_id, drawee_id FROM assignment JOIN round ON round.id = round_id WHERE number = 2",
    );

    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.drawer_id !== row.drawee_id)).toBe(true);
    expect(new Set(rows.map((row) => row.drawer_id)).size).toBe(4);
    expect(new Set(rows.map((row) => row.drawee_id)).size).toBe(4);
  });

  it("奉行以外は進められない（403）", async () => {
    const pot = await startedPot(2);
    await playRound(pot);

    const guest = pot.members[1];
    if (!guest) {
      throw new Error("参加者がいません");
    }
    expect((await nextRound(pot, guest)).status).toBe(403);
    expect(await roundCount(pot.potId)).toBe(1);
  });

  it("参加していない人と、存在しない鍋は 404", async () => {
    const pot = await startedPot(2);
    await playRound(pot);

    expect((await nextRound(pot, { cookie: "", nickname: "他人" })).status).toBe(404);
    expect(
      (await request(`/api/pots/${"0".repeat(64)}/next-round`, { method: "POST" })).status,
    ).toBe(404);
  });

  it("札を引いている最中、投票の最中は進められない（409）", async () => {
    const pot = await startedPot(2);
    expect((await nextRound(pot)).status).toBe(409);

    for (const member of pot.members) {
      await post(pot, "draw", member, { position: 0 });
    }
    expect((await nextRound(pot)).status).toBe(409);
    expect(await roundCount(pot.potId)).toBe(1);
  });

  it("二重に押しても、ラウンドを飛ばさない（2回目は 409）", async () => {
    const pot = await startedPot(2, { rounds: 3 });
    await playRound(pot);

    expect((await nextRound(pot)).status).toBe(204);
    expect((await nextRound(pot)).status).toBe(409);

    expect(await roundCount(pot.potId)).toBe(2);
  });

  it("同時に2回押されても、通るのは1回だけで、ラウンドを飛ばさない", async () => {
    const pot = await startedPot(2, { rounds: 3 });
    await playRound(pot);

    const statuses = (await Promise.all([nextRound(pot), nextRound(pot)])).map(
      (response) => response.status,
    );

    expect(statuses.toSorted()).toEqual([204, 409]);
    expect(await roundCount(pot.potId)).toBe(2);
  });

  it("「残す」の鍋では、前のラウンドで引かれた札も、次のラウンドで引ける", async () => {
    const pot = await startedPot(2, { drawnCards: "keep" });
    await playRound(pot);
    await nextRound(pot);

    expect(await slotCounts(pot, 2)).toEqual([handSize, handSize]);
  });

  it("「消す」の鍋では、前のラウンドで引かれた札は、次のラウンドで引けない", async () => {
    const pot = await startedPot(2, { drawnCards: "remove" });
    await playRound(pot);
    await nextRound(pot);

    expect(await slotCounts(pot, 2)).toEqual([handSize - 1, handSize - 1]);
  });
});

describe("焦げたラウンドから次へ", () => {
  let failing = true;

  const stubGeneration = () => {
    failing = true;
    stubOpenAi({
      respond: (cardCount) =>
        failing
          ? new Response("error", { status: 500 })
          : HttpResponse.json(responsesBody(JSON.stringify(dishFor(cardCount)))),
    });
  };

  const burnt = (pot: GamePot) =>
    vi.waitFor(
      async () => {
        const [round] = await sql<{ status: string; simmer_runs: number }>(
          pot.potId,
          "SELECT status, simmer_runs FROM round ORDER BY number DESC LIMIT 1",
        );
        expect(round?.status).toBe("burnt");
      },
      { timeout: 5000 },
    );

  it("煮込み直す前の焦げからは、進めない（奉行は煮込み直せる）", async () => {
    stubGeneration();
    const pot = await startedPot(2);
    await playRound(pot);
    await burnt(pot);

    expect((await nextRound(pot)).status).toBe(409);
    expect(await roundCount(pot.potId)).toBe(1);
  });

  it("煮込み直しでも焦げたら、一品なしで次のラウンドへ進める。「消す」の鍋では、その札も抜けたまま", async () => {
    stubGeneration();
    const pot = await startedPot(2, { drawnCards: "remove" });
    await playRound(pot);
    await burnt(pot);
    expect((await post(pot, "resimmer", pot.host)).status).toBe(204);
    await vi.waitFor(
      async () => {
        const [round] = await sql<{ status: string; simmer_runs: number }>(
          pot.potId,
          "SELECT status, simmer_runs FROM round",
        );
        expect(round).toMatchObject({ status: "burnt", simmer_runs: 2 });
      },
      { timeout: 5000 },
    );

    const response = await nextRound(pot);

    expect(response.status).toBe(204);
    expect(await slotCounts(pot, 2)).toEqual([handSize - 1, handSize - 1]);
  });
});

describe("最終ラウンドのあと（結果）", () => {
  it("最終ラウンドで進めると、新しいラウンドを作らず、全員の画面が結果になる", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);

    const response = await nextRound(pot);

    expect(response.status).toBe(204);
    expect(await roundCount(pot.potId)).toBe(1);
    for (const member of pot.members) {
      expect(await viewOf(pot, member)).toMatchObject({
        stage: "result",
        round: { number: 1 },
        results: [
          {
            round: 1,
            seasoning: "kids",
            dish: { title: "寝落ち会議室", tagline: "会議が長引くほど画面が暗くなるビデオ会議" },
          },
        ],
      });
    }
  });

  it("結果にしたとき、閉じる期限を1時間後に置き直す", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    const before = Date.now();

    await nextRound(pot);

    const [row] = await sql<{ status: string; delete_at: number }>(
      pot.potId,
      "SELECT status, delete_at FROM pot",
    );
    expect(row?.status).toBe("finished");
    expect(row?.delete_at).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
    expect(row?.delete_at).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000);
  });

  it("結果になったあとは、もう進められない（409）", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    await nextRound(pot);

    expect((await nextRound(pot)).status).toBe(409);
  });

  it("一品なしで確定したラウンドも、結果に並ぶ（一品は空）", async () => {
    let failing = true;
    stubOpenAi({
      respond: (cardCount) =>
        failing
          ? new Response("error", { status: 500 })
          : HttpResponse.json(responsesBody(JSON.stringify(dishFor(cardCount)))),
    });
    const pot = await startedPot(2, { rounds: 2 });
    await playRound(pot, "tool");
    await vi.waitFor(async () => expect((await viewOf(pot, pot.host)).stage).toBe("simmer"));
    expect((await post(pot, "resimmer", pot.host)).status).toBe(204);
    await vi.waitFor(
      async () => {
        const [round] = await sql<{ status: string; simmer_runs: number }>(
          pot.potId,
          "SELECT status, simmer_runs FROM round",
        );
        expect(round).toMatchObject({ status: "burnt", simmer_runs: 2 });
      },
      { timeout: 5000 },
    );
    failing = false;
    expect((await nextRound(pot)).status).toBe(204);
    await playRound(pot, "plain");

    expect((await nextRound(pot)).status).toBe(204);

    const view = await viewOf(pot, pot.host);
    expect(view.stage === "result" && view.results).toMatchObject([
      { round: 1, seasoning: "tool", dish: null },
      { round: 2, seasoning: "plain", dish: { title: "寝落ち会議室" } },
    ]);
  });

  it("結果のビューにも WebSocket にも、札の中身、割り当て、札ごとの使い方は含まれない", async () => {
    const pot = await startedPot(3, { rounds: 1 });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await playRound(pot);
    await nextRound(pot);
    await vi.waitFor(() => {
      for (const { received } of sockets) {
        expect(received.at(-1)).toContain('"stage":"result"');
      }
    });

    const ids = (
      await sql<{ id: string }>(
        pot.potId,
        "SELECT id FROM assignment UNION SELECT id FROM hand UNION SELECT id FROM member",
      )
    ).map(({ id }) => id);
    const texts = [
      ...sockets.flatMap(({ received }) => received.slice(-1)),
      ...(await Promise.all(
        pot.members.map(async (member) => JSON.stringify(await viewOf(pot, member))),
      )),
    ];
    expect(texts).toHaveLength(6);
    for (const text of texts) {
      expect(text).not.toContain("の札");
      expect(text).not.toContain("の説明");
      expect(text).not.toContain("の理由");
      expect(text).not.toContain("の使い方");
      expect(text).not.toContain("cardUsages");
      expect(text).not.toContain("card_usages");
      for (const id of ids) {
        expect(text).not.toContain(id);
      }
    }
  });
});
