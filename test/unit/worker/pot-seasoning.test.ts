import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { origin } from "@test/worker/sign-in.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PotServerMessage } from "@/shared/pot-messages.ts";
import type { PotView } from "@/shared/pot-view.ts";
import { type SeasoningId, seasoningIds } from "@/shared/seasoning.ts";
import { absentAfterMs } from "@/worker/pot.ts";

const handSize = 3;

type Credential = { cookie: string; nickname: string };

type Pot = { potId: string; inviteToken: string; host: Credential; members: Credential[] };

// 決まったあとは stage が simmer になるが、投票の結果（seasoning）は、どちらの段階でも同じ形で返る
type SeasoningView = Extract<PotView, { stage: "seasoning" | "simmer" }>;

const cookieOf = (response: Response) =>
  (response.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";

type RequestOptions = { method?: string; body?: unknown; rawBody?: string; cookie?: string };

// IP を呼び出しごとに変えるのは、回数制限に、ほかのテストが巻き込まれないため
function request(
  path: string,
  { method = "GET", body, rawBody, cookie = "" }: RequestOptions = {},
) {
  return exports.default.fetch(`${origin}${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": crypto.randomUUID(),
      "Content-Type": "application/json",
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

const stubOf = (potId: string) => exports.Pot.get(exports.Pot.idFromString(potId));

function giveHands(potId: string, nickname: string, count: number) {
  return runInDurableObject(stubOf(potId), (_instance, state) => {
    const row = state.storage.sql
      .exec("SELECT id FROM member WHERE nickname = ?", nickname)
      .one() as { id: string };
    for (let index = 0; index < count; index++) {
      state.storage.sql.exec(
        "INSERT INTO hand (id, member_id, source_card_id, title, description, reason) VALUES (?, ?, NULL, ?, ?, ?)",
        crypto.randomUUID(),
        row.id,
        `${nickname}の札${index}`,
        `${nickname}の説明${index}`,
        `${nickname}の理由${index}`,
      );
    }
  });
}

// 開始前の、手札をそろえた鍋
async function openedPot(capacity: number): Promise<Pot> {
  const opened = await request("/api/pots", {
    method: "POST",
    body: { capacity, rounds: 2, handSize, drawnCards: "keep", nickname: "奉行" },
  });
  const { potId } = await opened.json<{ potId: string }>();
  const host = { cookie: cookieOf(opened), nickname: "奉行" };
  const { inviteToken } = await (
    await request(`/api/pots/${potId}`, { cookie: host.cookie })
  ).json<{ inviteToken: string }>();
  const members = [host];
  for (let index = 1; index < capacity; index++) {
    const nickname = `参加者${index}`;
    const response = await request(`/api/pots/${potId}/members`, {
      method: "POST",
      body: { inviteToken, nickname },
    });
    members.push({ cookie: cookieOf(response), nickname });
  }
  for (const member of members) {
    await giveHands(potId, member.nickname, handSize);
  }
  return { potId, inviteToken, host, members };
}

async function startedPot(capacity: number): Promise<Pot> {
  const pot = await openedPot(capacity);
  const started = await request(`/api/pots/${pot.potId}/start`, {
    method: "POST",
    cookie: pot.host.cookie,
  });
  expect(started.status).toBe(204);
  return pot;
}

const draw = (pot: Pot, who: Credential) =>
  request(`/api/pots/${pot.potId}/draw`, {
    method: "POST",
    cookie: who.cookie,
    body: { position: 0 },
  });

const vote = (pot: Pot, who: Credential | undefined, seasoning: unknown) =>
  request(`/api/pots/${pot.potId}/seasoning-vote`, {
    method: "POST",
    cookie: who?.cookie,
    body: { seasoning },
  });

async function drawAll(pot: Pot) {
  for (const member of pot.members) {
    expect((await draw(pot, member)).status).toBe(204);
  }
}

// 引き終わった状態の鍋。全員が接続していることにして、離脱の印を消す
async function drawnPot(capacity: number) {
  const pot = await startedPot(capacity);
  await drawAll(pot);
  for (const member of pot.members) {
    await setOfflineSince(pot.potId, member.nickname, null);
  }
  return pot;
}

const viewOf = async (pot: Pot, who: Credential) =>
  (await request(`/api/pots/${pot.potId}`, { cookie: who.cookie })).json<PotView>();

const seasoningViewOf = async (pot: Pot, who: Credential) => {
  const view = await viewOf(pot, who);
  if (view.stage !== "seasoning" && view.stage !== "simmer") {
    throw new Error(`投票の段階ではありません: ${view.stage}`);
  }
  return view as SeasoningView;
};

const setOfflineSince = (potId: string, nickname: string, value: number | null) =>
  runInDurableObject(stubOf(potId), (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE member SET offline_since = ? WHERE nickname = ?",
      value,
      nickname,
    );
  });

// 全味付けの得票数（味付けの定義順）。票のない味付けは 0
const tallyOf = (counts: Partial<Record<SeasoningId, number>>) =>
  seasoningIds.map((seasoning) => ({ seasoning, votes: counts[seasoning] ?? 0 }));

const absentSince = () => Date.now() - absentAfterMs - 1000;

const roundOf = (potId: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT seasoning FROM round").one() as { seasoning: string | null },
  );

const offlineSinceOf = (potId: string, nickname: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT offline_since FROM member WHERE nickname = ?", nickname).one()
        .offline_since as number | null,
  );

const voteRows = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql.exec("SELECT member_id, seasoning FROM seasoning_vote").toArray(),
  ) as Promise<{ member_id: string; seasoning: string }[]>;

const dishCountOf = (potId: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT COUNT(*) AS n FROM dish").one().n as number,
  );

const alarmOf = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) => state.storage.getAlarm());

const deleteAtOf = (potId: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT delete_at FROM pot").one().delete_at as number,
  );

const memberIdsOf = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql
      .exec("SELECT id FROM member")
      .toArray()
      .map((row) => row.id as string),
  );

async function connect(pot: Pot, who: Credential) {
  const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/ws`, {
    headers: {
      Upgrade: "websocket",
      Origin: origin,
      Cookie: who.cookie,
      "cf-connecting-ip": crypto.randomUUID(),
    },
  });
  const ws = response.webSocket;
  if (!ws) {
    throw new Error(`接続できません: ${response.status}`);
  }
  const received: string[] = [];
  ws.addEventListener("message", (event) => {
    received.push(event.data as string);
  });
  ws.accept();
  return {
    ws,
    received,
    settle: (waitMs = 150) => new Promise((resolve) => setTimeout(resolve, waitMs)),
    lastView: () => {
      const last = received.at(-1);
      return last ? (JSON.parse(last) as PotServerMessage).view : undefined;
    },
  };
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("味付けの投票の段階", () => {
  it("全員が引き終わるまでは引く段階のままで、投票は 409 になる", async () => {
    const pot = await startedPot(3);
    await draw(pot, pot.host);

    expect((await viewOf(pot, pot.host)).stage).toBe("draw");
    expect((await vote(pot, pot.host, "plain")).status).toBe(409);
    expect(await voteRows(pot.potId)).toEqual([]);
  });

  it("全員が引き終わると、全員の画面が投票の段階になり、誰も投票していない", async () => {
    const pot = await drawnPot(3);

    for (const member of pot.members) {
      const view = await seasoningViewOf(pot, member);
      expect(view.round).toEqual({ number: 1 });
      expect(view.draw.drawnCount).toBe(3);
      expect(view.seasoning).toEqual({
        votedCount: 0,
        memberCount: 3,
        hasVoted: false,
        seats: [0, 1, 2].map((seat) => ({ seat, hasVoted: false })),
        decided: null,
      });
    }
  });
});

describe("味付けに投票する", () => {
  it("投票すると 204 を返し（本文は返さない）、票が1つ入る", async () => {
    const pot = await drawnPot(3);

    const response = await vote(pot, pot.host, "kids");

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(await voteRows(pot.potId)).toHaveLength(1);
  });

  it("投票すると、自分は投票済みになり、全員の画面で、その席が投票済みになり、人数が増える", async () => {
    const pot = await drawnPot(3);

    await vote(pot, pot.host, "kids");

    const mine = (await seasoningViewOf(pot, pot.host)).seasoning;
    expect(mine).toMatchObject({ votedCount: 1, hasVoted: true, decided: null });
    const others = (await seasoningViewOf(pot, pot.members[1] as Credential)).seasoning;
    expect(others).toMatchObject({ votedCount: 1, hasVoted: false, decided: null });
    expect(others.seats).toEqual([
      { seat: 0, hasVoted: true },
      { seat: 1, hasVoted: false },
      { seat: 2, hasVoted: false },
    ]);
  });

  it.each([
    ["知らない味付け", { seasoning: "spicy" }],
    ["味付けがない", {}],
    ["知らない項目", { seasoning: "plain", extra: 1 }],
    ["文字列でない味付け", { seasoning: 1 }],
  ])("%s は 400 で、票は入らない", async (_name, body) => {
    const pot = await drawnPot(2);

    const response = await request(`/api/pots/${pot.potId}/seasoning-vote`, {
      method: "POST",
      cookie: pot.host.cookie,
      body,
    });

    expect(response.status).toBe(400);
    expect(await voteRows(pot.potId)).toEqual([]);
  });

  it("JSON でない本文は 400", async () => {
    const pot = await drawnPot(2);

    const response = await request(`/api/pots/${pot.potId}/seasoning-vote`, {
      method: "POST",
      cookie: pot.host.cookie,
      rawBody: "{",
    });

    expect(response.status).toBe(400);
  });

  it("本文が256バイトを超えると 413", async () => {
    const pot = await drawnPot(2);

    const response = await request(`/api/pots/${pot.potId}/seasoning-vote`, {
      method: "POST",
      cookie: pot.host.cookie,
      rawBody: JSON.stringify({ seasoning: "plain", padding: "x".repeat(300) }),
    });

    expect(response.status).toBe(413);
  });

  it("参加していない人は 404 で、票は入らない", async () => {
    const pot = await drawnPot(2);

    expect((await vote(pot, undefined, "plain")).status).toBe(404);
    expect((await vote(pot, { cookie: "guest-x=invalid", nickname: "他人" }, "plain")).status).toBe(
      404,
    );
    expect(await voteRows(pot.potId)).toEqual([]);
  });

  it("存在しない鍋は 404", async () => {
    const response = await request(`/api/pots/${"0".repeat(64)}/seasoning-vote`, {
      method: "POST",
      body: { seasoning: "plain" },
    });

    expect(response.status).toBe(404);
  });

  it("開始前の鍋への投票は 409", async () => {
    const pot = await openedPot(2);

    expect((await vote(pot, pot.host, "plain")).status).toBe(409);
  });

  it("最後の2票が同時に届いても、どちらも 204 で、味付けは1回だけ決まる", async () => {
    const pot = await drawnPot(3);
    await vote(pot, pot.host, "kids");

    const responses = await Promise.all([
      vote(pot, pot.members[1] as Credential, "kids"),
      vote(pot, pot.members[2] as Credential, "tool"),
    ]);

    expect(responses.map((response) => response.status)).toEqual([204, 204]);
    expect(await voteRows(pot.potId)).toHaveLength(3);
    expect((await roundOf(pot.potId)).seasoning).toBe("kids");
  });

  it("同じ人の2回目の投票は、同じ味付けでも違う味付けでも 409 で、票は変わらない", async () => {
    const pot = await drawnPot(3);
    await vote(pot, pot.host, "kids");

    expect((await vote(pot, pot.host, "kids")).status).toBe(409);
    expect((await vote(pot, pot.host, "tool")).status).toBe(409);

    expect(await voteRows(pot.potId)).toMatchObject([{ seasoning: "kids" }]);
  });
});

describe("味付けが決まる", () => {
  it("全員が投票すると、最多得票の味付けに決まり、全員の画面に出る", async () => {
    const pot = await drawnPot(3);

    await vote(pot, pot.members[0] as Credential, "kids");
    await vote(pot, pot.members[1] as Credential, "tool");
    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    await vote(pot, pot.members[2] as Credential, "kids");

    expect(await roundOf(pot.potId)).toEqual({ seasoning: "kids" });
    for (const member of pot.members) {
      const { seasoning } = await seasoningViewOf(pot, member);
      expect(seasoning.decided).toEqual({
        seasoning: "kids",
        lot: null,
        tally: tallyOf({ kids: 2, tool: 1 }),
      });
      expect(seasoning.votedCount).toBe(3);
    }
  });

  it("同票なら、同票の味付けのどれかにくじで決まり、同票だった味付けが全員に返る", async () => {
    const pot = await drawnPot(2);

    await vote(pot, pot.host, "tool");
    await vote(pot, pot.members[1] as Credential, "junkApp");

    const round = await roundOf(pot.potId);
    expect(["junkApp", "tool"]).toContain(round.seasoning);
    for (const member of pot.members) {
      const { decided } = (await seasoningViewOf(pot, member)).seasoning;
      expect(decided).toEqual({
        seasoning: round.seasoning,
        lot: { candidates: ["junkApp", "tool"] },
        tally: tallyOf({ junkApp: 1, tool: 1 }),
      });
    }
  });

  it("同率1位のくじは、Math.random を使わない", async () => {
    const pot = await drawnPot(2);
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random は使いません");
    });

    await vote(pot, pot.host, "tool");
    const response = await vote(pot, pot.members[1] as Credential, "junkApp");

    expect(response.status).toBe(204);
    const { decided } = (await seasoningViewOf(pot, pot.host)).seasoning;
    expect(decided?.lot).not.toBeNull();
  });

  it("4人が2票ずつに割れたとき、最多でない味付けは同票の候補に入らない", async () => {
    const pot = await drawnPot(4);

    await vote(pot, pot.members[0] as Credential, "kids");
    await vote(pot, pot.members[1] as Credential, "kids");
    await vote(pot, pot.members[2] as Credential, "plain");
    await vote(pot, pot.members[3] as Credential, "plain");

    const { decided } = (await seasoningViewOf(pot, pot.host)).seasoning;
    expect(decided?.lot?.candidates).toEqual(["plain", "kids"]);
    expect(decided?.tally).toEqual(tallyOf({ plain: 2, kids: 2 }));
  });

  it("決まったあとの投票は 409 で、味付けは変わらない", async () => {
    const pot = await drawnPot(2);
    await vote(pot, pot.host, "kids");
    await vote(pot, pot.members[1] as Credential, "kids");

    expect((await vote(pot, pot.host, "tool")).status).toBe(409);

    expect(await roundOf(pot.potId)).toEqual({ seasoning: "kids" });
    expect(await voteRows(pot.potId)).toHaveLength(2);
  });

  it("決まったあと、煮込みが終わると、アラームを削除の期限に置く", async () => {
    const pot = await drawnPot(2);
    await vote(pot, pot.host, "kids");
    await vote(pot, pot.members[1] as Credential, "kids");

    await vi.waitFor(async () => {
      expect(await dishCountOf(pot.potId)).toBe(1);
      expect(await alarmOf(pot.potId)).toBe(await deleteAtOf(pot.potId));
    });
  });

  it("決まったあとに再読み込みしても、同じ結果が返る（くじの候補も変わらない）", async () => {
    const pot = await drawnPot(2);
    await vote(pot, pot.host, "tool");
    await vote(pot, pot.members[1] as Credential, "junkApp");
    const first = (await seasoningViewOf(pot, pot.host)).seasoning.decided;

    const second = (await seasoningViewOf(pot, pot.host)).seasoning.decided;

    expect(second).toEqual(first);
  });
});

describe("抜けた人の扱い", () => {
  const guest = (pot: Pot, index: number) => pot.members[index] as Credential;

  it("接続なしのまま90秒たった人は、投票する人から除かれ、残りの全員が投票すると決まる", async () => {
    const pot = await drawnPot(3);
    await setOfflineSince(pot.potId, guest(pot, 2).nickname, absentSince());

    await vote(pot, pot.host, "kids");
    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    await vote(pot, guest(pot, 1), "tool");

    const round = await roundOf(pot.potId);
    expect(round.seasoning).not.toBeNull();
  });

  it("90秒たっていない人は、まだ投票する人に数える", async () => {
    const pot = await drawnPot(2);
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, Date.now() - 1000);

    await vote(pot, pot.host, "kids");

    expect((await roundOf(pot.potId)).seasoning).toBeNull();
  });

  it("投票待ちの人が90秒を過ぎると、アラームで残りの票から決まる", async () => {
    const pot = await drawnPot(2);
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, Date.now() - 1000);
    await vote(pot, pot.host, "kids");
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, absentSince());

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await roundOf(pot.potId)).toEqual({ seasoning: "kids" });
    // 確定のあと、同じアラームの続きで煮込みが始まり、一品ができる
    await vi.waitFor(async () => expect(await dishCountOf(pot.potId)).toBe(1));
  });

  it("投票済みの人が抜けても、その票は残る", async () => {
    const pot = await drawnPot(3);
    await vote(pot, pot.host, "kids");
    await vote(pot, guest(pot, 1), "kids");
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await setOfflineSince(pot.potId, guest(pot, 2).nickname, absentSince());

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await voteRows(pot.potId)).toHaveLength(2);
    expect(await roundOf(pot.potId)).toEqual({ seasoning: "kids" });
  });

  it("全員が除かれて0票のままなら、決まらない。戻った人が投票すると決まる", async () => {
    const pot = await drawnPot(2);
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, absentSince());

    await runDurableObjectAlarm(stubOf(pot.potId));
    expect((await roundOf(pot.potId)).seasoning).toBeNull();

    await setOfflineSince(pot.potId, pot.host.nickname, null);
    expect((await vote(pot, pot.host, "plain")).status).toBe(204);

    expect(await roundOf(pot.potId)).toEqual({ seasoning: "plain" });
  });

  it("除かれた人が、確定の前に戻ると、また投票する人になる", async () => {
    const pot = await drawnPot(2);
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, Date.now() - 1000);
    await vote(pot, pot.host, "kids");
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, absentSince());
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, null);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    expect((await vote(pot, guest(pot, 1), "kids")).status).toBe(204);
    expect((await roundOf(pot.potId)).seasoning).toBe("kids");
  });

  it("除かれた人でも、確定の前なら、HTTP で投票できる", async () => {
    const pot = await drawnPot(3);
    await setOfflineSince(pot.potId, guest(pot, 2).nickname, absentSince());

    expect((await vote(pot, guest(pot, 2), "tool")).status).toBe(204);
  });

  it("投票の段階のアラームは、除かれた人の過ぎた期限でなく、まだ除かれていない人の期限に置く", async () => {
    const pot = await drawnPot(3);
    const since = Date.now() - 1000;
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, since);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await alarmOf(pot.potId)).toBe(since + absentAfterMs);
  });

  it("離脱の印から90秒たっても、接続が生きている人は除かず、印を消す", async () => {
    const pot = await drawnPot(2);
    const socket = await connect(pot, guest(pot, 1));
    await socket.settle();
    await setOfflineSince(pot.potId, guest(pot, 1).nickname, absentSince());

    await vote(pot, pot.host, "kids");
    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    expect(await offlineSinceOf(pot.potId, guest(pot, 1).nickname)).toBeNull();
    expect((await vote(pot, guest(pot, 1), "kids")).status).toBe(204);
    expect((await roundOf(pot.potId)).seasoning).toBe("kids");
    socket.ws.close();
  });

  it("札を引く段階で代わりに引かれた人にも、投票の段階の始まりから90秒の猶予があり、1票では確定しない", async () => {
    const pot = await startedPot(3);
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await runDurableObjectAlarm(stubOf(pot.potId));

    await draw(pot, guest(pot, 1));
    await draw(pot, guest(pot, 2));

    expect((await offlineSinceOf(pot.potId, pot.host.nickname)) ?? 0).toBeGreaterThan(
      Date.now() - 10_000,
    );
    await vote(pot, guest(pot, 1), "kids");
    await vote(pot, guest(pot, 2), "kids");
    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await runDurableObjectAlarm(stubOf(pot.potId));
    expect((await roundOf(pot.potId)).seasoning).toBe("kids");
  });

  it("猶予のあいだに戻った人は、確定の前に投票できる", async () => {
    const pot = await startedPot(2);
    await setOfflineSince(pot.potId, pot.host.nickname, absentSince());
    await runDurableObjectAlarm(stubOf(pot.potId));
    await draw(pot, guest(pot, 1));

    await vote(pot, guest(pot, 1), "kids");

    expect((await roundOf(pot.potId)).seasoning).toBeNull();
    expect((await vote(pot, pot.host, "tool")).status).toBe(204);
  });

  it("投票の段階で接続が切れると、離脱の印を付け、アラームを90秒後に置く", async () => {
    const pot = await drawnPot(2);
    const socket = await connect(pot, guest(pot, 1));
    await socket.settle();

    socket.ws.close();
    await socket.settle(300);

    const since = await offlineSinceOf(pot.potId, guest(pot, 1).nickname);
    expect(since).not.toBeNull();
    expect(await alarmOf(pot.potId)).toBe((since ?? 0) + absentAfterMs);
  });

  it("投票済みの人には、アラームで離脱の印を付けない。投票していない人には付ける", async () => {
    const pot = await drawnPot(2);
    await vote(pot, pot.host, "kids");

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    expect(await offlineSinceOf(pot.potId, guest(pot, 1).nickname)).not.toBeNull();
  });
});

describe("票の秘匿", () => {
  const viewTexts = async (pot: Pot) =>
    Promise.all(pot.members.map(async (member) => JSON.stringify(await viewOf(pot, member))));

  it("確定するまでは、誰がどの味付けに投票したかも、味付けの名前も、全員の画面に含まれない", async () => {
    const pot = await drawnPot(4);
    const ids = await memberIdsOf(pot.potId);

    await vote(pot, pot.members[0] as Credential, "soloDev");
    await vote(pot, pot.members[1] as Credential, "miniGame");

    for (const text of await viewTexts(pot)) {
      for (const secret of ["soloDev", "miniGame", ...ids]) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it("確定したあとは、味付けごとの得票数を返すが、誰がどれに投票したかは、全員の画面に含まれない", async () => {
    const pot = await drawnPot(3);
    const ids = await memberIdsOf(pot.potId);

    await vote(pot, pot.members[0] as Credential, "kids");
    await vote(pot, pot.members[1] as Credential, "kids");
    await vote(pot, pot.members[2] as Credential, "miniGame");

    for (const member of pot.members) {
      const { decided } = (await seasoningViewOf(pot, member)).seasoning;
      expect(decided?.tally).toEqual(tallyOf({ kids: 2, miniGame: 1 }));
      expect(Object.keys(decided ?? {}).sort()).toEqual(["lot", "seasoning", "tally"]);
    }
    for (const text of await viewTexts(pot)) {
      for (const id of ids) {
        expect(text).not.toContain(id);
      }
    }
  });

  it("確定前の WebSocket のメッセージにも、票の中身は含まれない。確定すると、全員に結果が届く", async () => {
    const pot = await drawnPot(3);
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await sockets[0]?.settle();

    await vote(pot, pot.members[0] as Credential, "soloDev");
    await vote(pot, pot.members[1] as Credential, "miniGame");
    await sockets[0]?.settle();

    for (const socket of sockets) {
      for (const message of socket.received) {
        expect(message).not.toContain("soloDev");
        expect(message).not.toContain("miniGame");
      }
      expect(socket.lastView()).toMatchObject({
        stage: "seasoning",
        seasoning: { votedCount: 2, decided: null },
      });
    }

    await vote(pot, pot.members[2] as Credential, "soloDev");
    await sockets[0]?.settle();

    const ids = await memberIdsOf(pot.potId);
    for (const socket of sockets) {
      for (const id of ids) {
        expect(socket.received.join("")).not.toContain(id);
      }
      expect(socket.lastView()).toMatchObject({
        seasoning: {
          decided: {
            seasoning: "soloDev",
            lot: null,
            tally: tallyOf({ soloDev: 2, miniGame: 1 }),
          },
        },
      });
      socket.ws.close();
    }
  });
});
