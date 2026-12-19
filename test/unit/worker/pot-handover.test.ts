import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { runExpiredAlarm } from "@test/worker/expire-pot.ts";
import {
  finishedPot,
  type GamePot,
  nextRound,
  playRound,
  request,
  sql,
  startedPot,
  stubOf,
} from "@test/worker/pot-game.ts";
import { getSession, signIn } from "@test/worker/sign-in.ts";
import { beforeEach, describe, expect, it } from "vitest";
import type { HistoryPage } from "@/shared/pot-record.ts";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

async function signInAs(id: string) {
  const { cookie } = await signIn("github", { id, email: `${id}@example.com` });
  const session = await getSession(cookie);
  return { cookie, userId: session?.user.id ?? "" };
}

const guestOf = (pot: GamePot, index: number) => {
  const member = pot.members[index];
  if (!member) {
    throw new Error("参加者がいません");
  }
  return member;
};

const handover = (pot: GamePot, cookie: string, method: "GET" | "POST" = "GET") =>
  request(`/api/pots/${pot.potId}/handover`, { method, cookie });

const stashOf = async (userId: string) =>
  (
    await env.DB.prepare(
      "SELECT title, description, reason FROM card WHERE owner_id = ? ORDER BY title",
    )
      .bind(userId)
      .all<{ title: string; description: string; reason: string }>()
  ).results;

describe("GET /api/pots/:potId/handover", () => {
  it("結果の鍋で、ゲスト本人にだけ、自分の手札のタイトルを返す", async () => {
    const pot = await finishedPot(2);

    const response = await handover(pot, guestOf(pot, 1).cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      cards: [{ title: "参加者1の札0" }, { title: "参加者1の札1" }, { title: "参加者1の札2" }],
    });
  });

  it("札の説明と没になった理由は返さない", async () => {
    const pot = await finishedPot(2);

    const text = await (await handover(pot, guestOf(pot, 0).cookie)).text();

    expect(text).not.toContain("説明");
    expect(text).not.toContain("理由");
  });

  it("ログイン中でも、ゲストの Cookie で照合する", async () => {
    const pot = await finishedPot(2);
    const { cookie } = await signInAs("200");

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`);

    expect(response.status).toBe(200);
  });

  it("ゲストの Cookie がなければ、ログイン中でも 404", async () => {
    const pot = await finishedPot(2);
    const { cookie } = await signInAs("200");

    expect((await handover(pot, cookie)).status).toBe(404);
    expect((await handover(pot, "")).status).toBe(404);
  });

  it("結果になる前は 409", async () => {
    const pot = await startedPot(2, { rounds: 1 });

    expect((await handover(pot, guestOf(pot, 1).cookie)).status).toBe(409);
  });

  it("閉じる期限を過ぎた鍋は 404", async () => {
    const pot = await finishedPot(2);
    await sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - 1);

    expect((await handover(pot, guestOf(pot, 1).cookie)).status).toBe(404);
  });
});

describe("POST /api/pots/:potId/handover", () => {
  it("ログインしていなければ 401", async () => {
    const pot = await finishedPot(2);

    expect((await handover(pot, guestOf(pot, 1).cookie, "POST")).status).toBe(401);
  });

  it("ゲストの Cookie がなければ 404（ほかの人のゲストの札を引き継げない）", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");

    expect((await handover(pot, cookie, "POST")).status).toBe(404);
    expect(await stashOf(userId)).toEqual([]);
  });

  it("結果になる前は 409 で、札を写さない", async () => {
    const pot = await startedPot(2, { rounds: 1 });
    const { cookie, userId } = await signInAs("200");

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(409);
    expect(await stashOf(userId)).toEqual([]);
  });

  it("本人の手札をすべて手札置き場へ写し、参加者をユーザーに差し替える", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ count: 3 });
    expect(await stashOf(userId)).toEqual([
      { title: "参加者1の札0", description: "参加者1の説明0", reason: "参加者1の理由0" },
      { title: "参加者1の札1", description: "参加者1の説明1", reason: "参加者1の理由1" },
      { title: "参加者1の札2", description: "参加者1の説明2", reason: "参加者1の理由2" },
    ]);
    expect(
      await sql(
        pot.potId,
        "SELECT user_id, guest_token_digest FROM member WHERE nickname = ?",
        "参加者1",
      ),
    ).toEqual([{ user_id: userId, guest_token_digest: null }]);
  });

  it("「消す」の鍋で引かれた札も、引かれなかった札も、すべて写す", async () => {
    const pot = await startedPot(2, { rounds: 1, drawnCards: "remove" });
    await playRound(pot);
    expect((await nextRound(pot)).status).toBe(204);
    const { cookie, userId } = await signInAs("200");

    const response = await handover(pot, `${guestOf(pot, 0).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(200);
    expect((await stashOf(userId)).map(({ title }) => title)).toEqual([
      "奉行の札0",
      "奉行の札1",
      "奉行の札2",
    ]);
  });

  it("ほかの参加者の札は、手札置き場に入らない", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");

    await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    const titles = (await stashOf(userId)).map(({ title }) => title);
    expect(titles.some((title) => title.startsWith("奉行"))).toBe(false);
  });

  it("引き継いだあとは、Cookie を消し、同じ Cookie では 404", async () => {
    const pot = await finishedPot(2);
    const { cookie } = await signInAs("200");
    const guestCookie = guestOf(pot, 1).cookie;

    const response = await handover(pot, `${guestCookie}; ${cookie}`, "POST");

    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toContain(guestCookie.split("=")[0]);
    expect(setCookie).toContain(`Path=/api/pots/${pot.potId}`);
    expect(setCookie.toLowerCase()).toMatch(/max-age=0|expires=/);
    expect((await handover(pot, `${guestCookie}; ${cookie}`, "POST")).status).toBe(404);
    expect((await handover(pot, guestCookie)).status).toBe(404);
  });

  it("引き継いだユーザーは、ユーザーとして鍋の部屋を読める", async () => {
    const pot = await finishedPot(2);
    const { cookie } = await signInAs("200");
    const before = await request(`/api/pots/${pot.potId}`, { cookie });
    expect(before.status).toBe(404);

    await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect((await request(`/api/pots/${pot.potId}`, { cookie })).status).toBe(200);
  });

  it("同じユーザーが同時に2回引き継いでも、札は二重にならず、通るのは1回だけ（もう一方は 404 か 409）", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    const both = `${guestOf(pot, 1).cookie}; ${cookie}`;

    const responses = await Promise.all([handover(pot, both, "POST"), handover(pot, both, "POST")]);

    const statuses = responses.map(({ status }) => status).sort();
    expect(statuses[0]).toBe(200);
    expect([404, 409]).toContain(statuses[1]);
    expect(await stashOf(userId)).toHaveLength(3);
  });

  it("別のユーザーが同時に同じゲストを引き継いでも、札と参加者は、通った1人のものになる", async () => {
    const pot = await finishedPot(2);
    const first = await signInAs("200");
    const second = await signInAs("201");
    const guestCookie = guestOf(pot, 1).cookie;

    const responses = await Promise.all([
      handover(pot, `${guestCookie}; ${first.cookie}`, "POST"),
      handover(pot, `${guestCookie}; ${second.cookie}`, "POST"),
    ]);

    const winners = [first, second].filter((_, index) => responses[index]?.status === 200);
    expect(winners).toHaveLength(1);
    const [winner] = winners;
    const loser = winner === first ? second : first;
    expect(await stashOf(winner?.userId ?? "")).toHaveLength(3);
    expect(await stashOf(loser.userId)).toEqual([]);
    expect(
      await sql(pot.potId, "SELECT user_id FROM member WHERE nickname = ?", "参加者1"),
    ).toEqual([{ user_id: winner?.userId }]);
  });

  it("手札と同じ id の札が、別のユーザーの手札置き場にあるときは 409 で、ゲストのまま残る", async () => {
    const pot = await finishedPot(2);
    const owner = await signInAs("201");
    const { cookie, userId } = await signInAs("200");
    const [hand] = await sql<{ id: string }>(
      pot.potId,
      "SELECT hand.id FROM hand JOIN member ON member.id = hand.member_id WHERE member.nickname = ? ORDER BY hand.rowid",
      "参加者1",
    );
    await env.DB.prepare(
      "INSERT INTO card (id, owner_id, title, description, reason) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(hand?.id, owner.userId, "先にある札", "説明", "理由")
      .run();

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(409);
    expect(
      await sql(pot.potId, "SELECT user_id FROM member WHERE nickname = ?", "参加者1"),
    ).toEqual([{ user_id: null }]);
    expect((await stashOf(owner.userId)).map(({ title }) => title)).toEqual(["先にある札"]);
    expect(await stashOf(userId)).toEqual(
      (await stashOf(userId)).filter(({ title }) => title !== "先にある札"),
    );
  });

  it("D1 への書き込みに失敗したら、ゲストのまま残り、同じ Cookie でやり直せる", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    const both = `${guestOf(pot, 1).cookie}; ${cookie}`;
    await env.DB.prepare("DROP TABLE card").run();
    try {
      const failed = await handover(pot, both, "POST");
      expect(failed.status).toBe(500);
    } finally {
      await env.DB.exec(
        "CREATE TABLE card (id text PRIMARY KEY NOT NULL, owner_id text NOT NULL REFERENCES user(id) ON DELETE CASCADE, title text NOT NULL, description text NOT NULL, reason text NOT NULL, created_at integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL, updated_at integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL)",
      );
    }
    expect(
      await sql(pot.potId, "SELECT user_id FROM member WHERE nickname = ?", "参加者1"),
    ).toEqual([{ user_id: null }]);

    const retried = await handover(pot, both, "POST");

    expect(retried.status).toBe(200);
    expect(await stashOf(userId)).toHaveLength(3);
  });

  it("引き継いだ札は、手札の順に、作成日時が並ぶ", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");

    await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    const rows = await env.DB.prepare(
      "SELECT title FROM card WHERE owner_id = ? ORDER BY created_at",
    )
      .bind(userId)
      .all<{ title: string }>();
    expect(rows.results.map(({ title }) => title)).toEqual([
      "参加者1の札0",
      "参加者1の札1",
      "参加者1の札2",
    ]);
  });

  it("閉じる期限を過ぎた鍋は 404", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    await sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - 1);

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(404);
    expect(await stashOf(userId)).toEqual([]);
  });

  it("閉じる処理の最中は、引き継げない", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    await runInDurableObject(stubOf(pot.potId), (instance) => {
      Reflect.set(instance, "closing", true);
    });

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(404);
    expect(await stashOf(userId)).toEqual([]);
  });

  it("引き継ぎの最中にアラームが鳴っても、閉じる処理を延ばし、鍋を削除しない", async () => {
    const pot = await finishedPot(2);
    await sql(pot.potId, "UPDATE pot SET delete_at = ?", Date.now() - 1);
    await runInDurableObject(stubOf(pot.potId), (instance) => {
      const claims = Reflect.get(instance, "claimsInFlight") as Map<string, string>;
      claims.set("member", "user");
    });

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await sql(pot.potId, "SELECT id FROM pot")).toHaveLength(1);
    await runInDurableObject(stubOf(pot.potId), (instance) => {
      (Reflect.get(instance, "claimsInFlight") as Map<string, string>).clear();
    });
    await runDurableObjectAlarm(stubOf(pot.potId));
    expect(await sql(pot.potId, "SELECT id FROM pot")).toHaveLength(0);
  });

  it("すでにこの鍋の参加者であるユーザーは 409 で、札を写さない", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    await sql(
      pot.potId,
      "UPDATE member SET user_id = ?, guest_token_digest = NULL WHERE nickname = ?",
      userId,
      "奉行",
    );

    const response = await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    expect(response.status).toBe(409);
    expect(await stashOf(userId)).toEqual([]);
    expect(
      await sql(pot.potId, "SELECT user_id FROM member WHERE nickname = ?", "参加者1"),
    ).toEqual([{ user_id: null }]);
  });

  it("引き継いだゲストは、鍋が閉じると鍋の記録の対象になる", async () => {
    const pot = await finishedPot(2);
    const { cookie, userId } = await signInAs("200");
    await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    await runExpiredAlarm(stubOf(pot.potId));

    const history = await request("/api/history", { cookie });
    const page = await history.json<HistoryPage>();
    expect(page.total).toBe(1);
    expect(page.records[0]?.id).toBe(pot.potId);
    expect(
      (
        await env.DB.prepare("SELECT COUNT(*) AS count FROM member_record WHERE user_id = ?")
          .bind(userId)
          .first<{ count: number }>()
      )?.count,
    ).toBe(1);
  });

  it("引き継いだ直後から、履歴に載る", async () => {
    const pot = await finishedPot(2);
    const { cookie } = await signInAs("200");

    await handover(pot, `${guestOf(pot, 1).cookie}; ${cookie}`, "POST");

    const page = await (await request("/api/history", { cookie })).json<HistoryPage>();
    expect(page.total).toBe(1);
  });
});

describe("DELETE /api/pots/:potId/guest-session", () => {
  const leave = (potId: string, cookie = "") =>
    request(`/api/pots/${potId}/guest-session`, { method: "DELETE", cookie });

  it("ゲストの Cookie を消し、参加者の行は残す", async () => {
    const pot = await finishedPot(2);
    const guestCookie = guestOf(pot, 1).cookie;

    const response = await leave(pot.potId, guestCookie);

    expect(response.status).toBe(204);
    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toContain(guestCookie.split("=")[0]);
    expect(setCookie).toContain(`Path=/api/pots/${pot.potId}`);
    expect(await sql(pot.potId, "SELECT id FROM member")).toHaveLength(2);
  });

  it("Cookie がなくても、存在しない鍋でも 204（鍋の存在を知らせない）", async () => {
    const pot = await finishedPot(2);

    expect((await leave(pot.potId)).status).toBe(204);
    expect((await leave("b".repeat(64))).status).toBe(204);
    expect((await leave("not-a-pot-id")).status).toBe(204);
  });
});
