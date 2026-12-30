import { runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { dishFor, responsesBody, stubOpenAi } from "@test/worker/openai.ts";
import {
  addClosingStep,
  finishedPot,
  type GamePot,
  linkMembersToUsers,
  nextRound,
  playRound,
  post,
  resetClosingSteps,
  sql,
  startedPot,
  stubOf,
} from "@test/worker/pot-game.ts";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";
import { recordPot } from "@/worker/pot/record-pot.ts";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM pot_record");
  await env.DB.exec("DELETE FROM user");
});

afterEach(() => {
  vi.restoreAllMocks();
  resetClosingSteps();
});

const close = async (pot: GamePot) => {
  await sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - 1);
  await runDurableObjectAlarm(stubOf(pot.potId));
};

const potExists = async (pot: GamePot) =>
  (await sql<{ count: number }>(pot.potId, "SELECT COUNT(*) AS count FROM pot"))[0]?.count === 1;

const rows = async <T>(query: string, ...bindings: (string | number)[]) =>
  (
    await env.DB.prepare(query)
      .bind(...bindings)
      .all<T>()
  ).results;

const count = async (table: string) =>
  (await rows<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`))[0]?.count;

// 最初の生成だけ成功させ、あとはすべて失敗させる（最初のラウンドは一品、2つ目のラウンドは焦げ）
const stubFirstDishOnly = () => {
  let calls = 0;
  stubOpenAi({
    respond: (cardCount) =>
      ++calls === 1
        ? HttpResponse.json(responsesBody(JSON.stringify(dishFor(cardCount))))
        : new Response("error", { status: 500 }),
  });
};

const stubAlwaysFailing = () =>
  stubOpenAi({ respond: () => new Response("error", { status: 500 }) });

const waitUntilBurntTwice = (pot: GamePot) =>
  vi.waitFor(
    async () => {
      const [round] = await sql<{ status: string; simmer_runs: number }>(
        pot.potId,
        "SELECT status, simmer_runs FROM round ORDER BY number DESC LIMIT 1",
      );
      expect(round).toMatchObject({ status: "burnt", simmer_runs: 2 });
    },
    { timeout: 5000 },
  );

// 焦げたラウンドを、煮込み直しでも焦げた状態まで進める
const burnTwice = async (pot: GamePot) => {
  await playRound(pot);
  await vi.waitFor(
    async () => {
      const [round] = await sql<{ status: string }>(
        pot.potId,
        "SELECT status FROM round ORDER BY number DESC LIMIT 1",
      );
      expect(round?.status).toBe("burnt");
    },
    { timeout: 5000 },
  );
  expect((await post(pot, "resimmer", pot.host)).status).toBe(204);
  await waitUntilBurntTwice(pot);
};

describe("鍋の記録を書き写す", () => {
  it("ログインユーザーが参加していた鍋を、閉じるときに記録し、鍋を削除する", async () => {
    const pot = await finishedPot(3);
    const userIds = await linkMembersToUsers(pot);
    const before = Date.now();

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    const [record] = await rows<{ id: string; closed_at: number }>("SELECT * FROM pot_record");
    expect(record?.id).toBe(pot.potId);
    expect(record?.closed_at).toBeGreaterThanOrEqual(before);
    const members = await rows<{ user_id: string }>("SELECT user_id FROM member_record");
    expect(members.map((row) => row.user_id).sort()).toEqual([...userIds.values()].sort());
  });

  it("ログインユーザーがいない鍋は、記録を作らない", async () => {
    const pot = await finishedPot(2);

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(0);
    expect(await count("member_record")).toBe(0);
  });

  it("ゲストは参加記録を作らない（ログインユーザーの分だけ）", async () => {
    const pot = await finishedPot(3);
    const userIds = await linkMembersToUsers(pot, ["奉行"]);

    await close(pot);

    const members = await rows<{ user_id: string }>("SELECT user_id FROM member_record");
    expect(members.map((row) => row.user_id)).toEqual([userIds.get("奉行")]);
  });

  it("一品ができたラウンドの一品を、札ごとの使い方を除いて写す", async () => {
    const pot = await finishedPot(2);
    await linkMembersToUsers(pot);

    await close(pot);

    const dishes = await rows<Record<string, string | number>>("SELECT * FROM dish_record");
    expect(dishes).toHaveLength(1);
    expect(dishes[0]).toMatchObject({
      pot_record_id: pot.potId,
      round_number: 1,
      title: "寝落ち会議室",
      tagline: "会議が長引くほど画面が暗くなるビデオ会議",
      yami_point: "一番偉い人の画面から先に暗くなる",
      contents: buildDishContents({
        concept: dishFor(2).concept,
        coreFeatures: dishFor(2).core_features,
        yamiPoint: dishFor(2).yami_point,
      }),
    });
    expect(JSON.parse(String(dishes[0]?.core_features))).toEqual([
      "延長1分ごとに画面が暗くなる",
      "声が小さくなる",
      "議事録は寝言で残る",
    ]);
    expect(Object.keys(dishes[0] ?? {})).not.toContain("card_usages");
    expect(JSON.stringify(dishes)).not.toContain("札1の使い方");
  });

  it("使われた札は、その参加者自身の札だけを、使われた一品と結んで写す", async () => {
    const pot = await finishedPot(3);
    await linkMembersToUsers(pot);

    await close(pot);

    const byMember = await rows<{ title: string; user_name: string }>(
      `SELECT used.title, user.name AS user_name
         FROM used_card_record AS used
         JOIN member_record ON member_record.id = used.member_record_id
         JOIN user ON user.id = member_record.user_id`,
    );
    expect(byMember).toHaveLength(3);
    for (const { title, user_name } of byMember) {
      expect(title.startsWith(`${user_name}の札`)).toBe(true);
    }
    const dish = (await rows<{ id: string }>("SELECT id FROM dish_record"))[0];
    const linked = await rows<{ dish_record_id: string }>(
      "SELECT dish_record_id FROM used_card_record",
    );
    expect(linked.every((row) => row.dish_record_id === dish?.id)).toBe(true);
  });

  it("ゲストの札は、記録に残さない（ログインユーザーの札だけ）", async () => {
    const pot = await finishedPot(3);
    await linkMembersToUsers(pot, ["奉行"]);

    await close(pot);

    const used = await rows<{ title: string }>("SELECT title FROM used_card_record");
    expect(used).toHaveLength(1);
    expect(used[0]?.title.startsWith("奉行の札")).toBe(true);
  });

  it("D1 のどの表にも、ほかの参加者の札の中身が残らない", async () => {
    const pot = await finishedPot(3);
    await linkMembersToUsers(pot);
    const handRows = await sql<{ title: string; nickname: string }>(
      pot.potId,
      "SELECT hand.title, member.nickname FROM hand JOIN member ON member.id = hand.member_id",
    );
    const used = new Set<string>();

    await close(pot);

    const stored = await rows<{ title: string }>("SELECT title FROM used_card_record");
    for (const { title } of stored) {
      used.add(title);
    }
    // 引かれていない札の中身が、D1 のどこにも入っていないこと
    const everything = JSON.stringify([
      await rows("SELECT * FROM pot_record"),
      await rows("SELECT * FROM member_record"),
      await rows("SELECT * FROM dish_record"),
      await rows("SELECT * FROM used_card_record"),
    ]);
    // 引用符つきで探すのは、「札1」が「札10」の一部に当たって、誤って見つかるのを避けるため
    for (const { title } of handRows) {
      expect(everything.includes(JSON.stringify(title))).toBe(used.has(title));
    }
  });

  it("焦げて一品ができなかったラウンドは、一品の記録も、使われた札の記録も作らない", async () => {
    stubFirstDishOnly();
    const pot = await startedPot(2, { rounds: 2 });
    await playRound(pot);
    expect((await nextRound(pot)).status).toBe(204);
    await burnTwice(pot);
    expect((await nextRound(pot)).status).toBe(204);
    await linkMembersToUsers(pot);

    await close(pot);

    const dishes = await rows<{ round_number: number }>("SELECT round_number FROM dish_record");
    expect(dishes.map((row) => row.round_number)).toEqual([1]);
    expect(await count("used_card_record")).toBe(2);
  });

  it("一品が1つもできなかった鍋も、鍋の記録と参加記録は作る", async () => {
    stubAlwaysFailing();
    const pot = await startedPot(2, { rounds: 1 });
    await burnTwice(pot);
    expect((await nextRound(pot)).status).toBe(204);
    await linkMembersToUsers(pot);

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(1);
    expect(await count("member_record")).toBe(2);
    expect(await count("dish_record")).toBe(0);
    expect(await count("used_card_record")).toBe(0);
  });

  it("2回続けて実行しても、記録は二重にならない（失敗後の再試行に備える）", async () => {
    const pot = await finishedPot(2);
    await linkMembersToUsers(pot);
    addClosingStep(recordPot, recordPot);

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(1);
    expect(await count("member_record")).toBe(2);
    expect(await count("dish_record")).toBe(1);
    expect(await count("used_card_record")).toBe(2);
  });

  it("アカウントが消えたユーザーを除いても、ほかの人の記録は残して、鍋を閉じる", async () => {
    const pot = await finishedPot(3);
    const userIds = await linkMembersToUsers(pot);
    const gone = userIds.get("参加者1");
    await env.DB.prepare("DELETE FROM user WHERE id = ?")
      .bind(gone ?? "")
      .run();

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    const members = await rows<{ user_id: string }>("SELECT user_id FROM member_record");
    expect(members.map((row) => row.user_id).sort()).toEqual(
      [userIds.get("奉行"), userIds.get("参加者2")].sort(),
    );
    expect(await count("used_card_record")).toBe(2);
  });

  it("ユーザーが全員消えていたら、記録を作らずに鍋を閉じる", async () => {
    const pot = await finishedPot(2);
    await linkMembersToUsers(pot);
    await env.DB.exec("DELETE FROM user");

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(0);
  });
});

describe("結果になった時点で記録する", () => {
  // ゲストの Cookie でなく、ユーザーとして結果へ進める（遊び終えたあとに、参加者をユーザーへ差し替えるため）
  const finishAsUsers = async (pot: GamePot, nicknames: string[]) => {
    await playRound(pot);
    const userIds = await linkMembersToUsers(pot, nicknames);
    const hostUserId = userIds.get("奉行") ?? "";
    expect(await stubOf(pot.potId).nextRound({ userId: hostUserId })).toBe("finished");
    return userIds;
  };

  it("鍋を閉じるのを待たずに、履歴に残す", async () => {
    const pot = await startedPot(2, { rounds: 1 });

    const userIds = await finishAsUsers(pot, ["奉行", "参加者1"]);

    expect(await potExists(pot)).toBe(true);
    const members = await rows<{ user_id: string }>("SELECT user_id FROM member_record");
    expect(members.map((row) => row.user_id).sort()).toEqual([...userIds.values()].sort());
    expect(await count("pot_record")).toBe(1);
    expect(await count("dish_record")).toBe(1);
    expect(await count("used_card_record")).toBe(2);
  });

  it("ログインユーザーがいない鍋は、結果になっても記録を作らない", async () => {
    const pot = await finishedPot(2);

    expect(await potExists(pot)).toBe(true);
    expect(await count("pot_record")).toBe(0);
  });

  it("結果になる前は、記録を作らない", async () => {
    const pot = await startedPot(2, { rounds: 2 });
    await playRound(pot);
    await linkMembersToUsers(pot);

    expect(await count("pot_record")).toBe(0);
  });

  it("結果のあとに増えたユーザー（引き継いだゲスト）の分は、閉じるときに足し、重複しない", async () => {
    const pot = await startedPot(3, { rounds: 1 });
    await finishAsUsers(pot, ["奉行"]);
    expect(await count("member_record")).toBe(1);
    await linkMembersToUsers(pot, ["参加者1"]);

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(1);
    expect(await count("dish_record")).toBe(1);
    expect(await count("member_record")).toBe(2);
    expect(await count("used_card_record")).toBe(2);
  });

  it("書き込みが失敗しても結果へ進み、パラメーターを含まないログだけを残し、閉じるときに記録を補う", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    await playRound(pot);
    const userIds = await linkMembersToUsers(pot);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(env.DB, "batch").mockRejectedValueOnce(new Error("D1 が落ちた: 奉行の札1"));

    const result = await stubOf(pot.potId).nextRound({ userId: userIds.get("奉行") ?? "" });

    expect(result).toBe("finished");
    expect(await count("pot_record")).toBe(0);
    expect(logged).toHaveBeenCalledWith("record failed", "Error");
    expect(JSON.stringify(logged.mock.calls)).not.toContain("奉行の札1");

    await close(pot);

    expect(await potExists(pot)).toBe(false);
    expect(await count("pot_record")).toBe(1);
    expect(await count("member_record")).toBe(2);
  });
});

describe("D1 の束縛パラメーターの上限", () => {
  it("最大構成（4人×5ラウンド）でも、1文の束縛パラメーターが上限より十分に少なく、全員の記録を書き写す", async () => {
    const pot = await startedPot(4, { rounds: 5, handSize: 5 });
    for (let round = 1; round <= 5; round++) {
      await playRound(pot);
      expect((await nextRound(pot)).status).toBe(204);
    }
    await linkMembersToUsers(pot);
    const prepared = vi.spyOn(env.DB, "prepare");

    await close(pot);

    const inserts = prepared.mock.calls
      .map(([query]) => query)
      .filter((query) => query.startsWith("insert into"));
    expect(inserts.length).toBeGreaterThan(0);
    for (const query of inserts) {
      expect(query.split("?").length - 1).toBeLessThanOrEqual(50);
    }
    expect(await count("used_card_record")).toBe(20);
    expect(await count("dish_record")).toBe(5);
  });
});
