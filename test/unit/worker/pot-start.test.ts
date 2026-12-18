import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { runExpiredAlarm } from "@test/worker/expire-pot.ts";
import { origin, signIn } from "@test/worker/sign-in.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PotView } from "@/shared/pot-view.ts";
import { absentAfterMs, playingTimeoutMs } from "@/worker/pot.ts";

const handSize = 2;

type Credential = { cookie: string; nickname: string };

type Pot = {
  potId: string;
  inviteToken: string;
  host: Credential;
  members: Credential[];
};

const cookieOf = (response: Response) =>
  (response.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";

type RequestOptions = { method?: string; body?: unknown; cookie?: string; ip?: string };

// IP を呼び出しごとに変えるのは、回数制限に、ほかのテストが巻き込まれないため
function request(path: string, { method = "GET", body, cookie = "", ip }: RequestOptions = {}) {
  return exports.default.fetch(`${origin}${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": ip ?? crypto.randomUUID(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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
        "説明",
        "理由",
      );
    }
  });
}

async function openPot({
  capacity,
  joined = capacity,
  hands = handSize,
  hostSession,
}: {
  capacity: number;
  joined?: number;
  hands?: number;
  hostSession?: { cookie: string; name: string };
}): Promise<Pot> {
  const opened = await request("/api/pots", {
    method: "POST",
    cookie: hostSession?.cookie,
    body: {
      capacity,
      rounds: 2,
      handSize,
      drawnCards: "keep",
      ...(hostSession ? {} : { nickname: "奉行" }),
    },
  });
  const { potId } = await opened.json<{ potId: string }>();
  const host = hostSession
    ? { cookie: hostSession.cookie, nickname: hostSession.name }
    : { cookie: cookieOf(opened), nickname: "奉行" };
  const { inviteToken } = await (
    await request(`/api/pots/${potId}`, { cookie: host.cookie })
  ).json<{
    inviteToken: string;
  }>();
  const members = [host];
  for (let index = 1; index < joined; index++) {
    const nickname = `参加者${index}`;
    const response = await request(`/api/pots/${potId}/members`, {
      method: "POST",
      body: { inviteToken, nickname },
    });
    members.push({ cookie: cookieOf(response), nickname });
  }
  for (const member of members) {
    await giveHands(potId, member.nickname, hands);
  }
  return { potId, inviteToken, host, members };
}

const start = (pot: Pot, who: Credential = pot.host) =>
  request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: who.cookie });

const viewOf = async (pot: Pot, who: Credential = pot.host) =>
  (await request(`/api/pots/${pot.potId}`, { cookie: who.cookie })).json<PotView>();

type AssignmentRow = { drawer_id: string; drawee_id: string; drawn_hand_id: string | null };

const assignmentRows = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql
      .exec("SELECT drawer_id, drawee_id, drawn_hand_id FROM assignment ORDER BY id")
      .toArray(),
  ) as Promise<AssignmentRow[]>;

const roundRows = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql.exec("SELECT number, seasoning, status FROM round").toArray(),
  );

const potStatus = (potId: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) => state.storage.sql.exec("SELECT status FROM pot").one().status,
  );

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("開始", () => {
  it("定員がそろい、全員が持ち込み枚数に達していれば、奉行が開始できる。全員の画面が札を引く段階になる", async () => {
    const pot = await openPot({ capacity: 3 });

    const response = await start(pot);

    expect(response.status).toBe(204);
    expect(await potStatus(pot.potId)).toBe("playing");
    for (const member of pot.members) {
      expect(await viewOf(pot, member)).toMatchObject({
        stage: "draw",
        round: { number: 1 },
      });
    }
  });

  it("開始後は、招待URLの状態が「開始済み」になり、新しく参加できない", async () => {
    const pot = await openPot({ capacity: 3 });
    await start(pot);

    const invite = await request(`/api/invites/${pot.inviteToken}`);
    const join = await request(`/api/pots/${pot.potId}/members`, {
      method: "POST",
      body: { inviteToken: pot.inviteToken, nickname: "遅れた人" },
    });

    expect((await invite.json<{ status: string }>()).status).toBe("started");
    expect(join.status).toBe(409);
  });

  it("定員に満たないうちは、手札がそろっていても、409 で開始できない", async () => {
    const pot = await openPot({ capacity: 3, joined: 2 });

    const response = await start(pot);

    expect(response.status).toBe(409);
    expect(await potStatus(pot.potId)).toBe("waiting");
  });

  it("持ち込み枚数に達していない人がいると、409 で開始できない", async () => {
    const pot = await openPot({ capacity: 3 });
    const lastMember = pot.members[2];
    await runInDurableObject(stubOf(pot.potId), (_instance, state) => {
      state.storage.sql.exec(
        "DELETE FROM hand WHERE id = (SELECT hand.id FROM hand JOIN member ON member.id = hand.member_id WHERE member.nickname = ? LIMIT 1)",
        lastMember?.nickname,
      );
    });

    const response = await start(pot);

    expect(response.status).toBe(409);
    expect(await potStatus(pot.potId)).toBe("waiting");
  });

  it("奉行以外は、条件がそろっていても、403 で開始できない", async () => {
    const pot = await openPot({ capacity: 3 });
    const other = pot.members[1];
    if (!other) {
      throw new Error("参加者がいません");
    }

    const response = await start(pot, other);

    expect(response.status).toBe(403);
    expect(await potStatus(pot.potId)).toBe("waiting");
  });

  it("奉行以外には、手札がそろっていないことも知らせない（403 になる）", async () => {
    const pot = await openPot({ capacity: 3, hands: 0 });
    const other = pot.members[1];
    if (!other) {
      throw new Error("参加者がいません");
    }

    expect((await start(pot, other)).status).toBe(403);
  });

  it("開始済みの鍋を、もう一度開始しようとすると、409 になる", async () => {
    const pot = await openPot({ capacity: 3 });
    await start(pot);

    expect((await start(pot)).status).toBe(409);
  });

  it("参加していない人は 404 になる", async () => {
    const pot = await openPot({ capacity: 3 });

    const response = await request(`/api/pots/${pot.potId}/start`, { method: "POST" });

    expect(response.status).toBe(404);
    expect(await potStatus(pot.potId)).toBe("waiting");
  });

  it("存在しない鍋は 404 になる", async () => {
    const response = await request(`/api/pots/${"0".repeat(64)}/start`, { method: "POST" });

    expect(response.status).toBe(404);
  });
});

describe("ラウンド1と割り当て", () => {
  it("開始する前は、ラウンドがない", async () => {
    const pot = await openPot({ capacity: 3 });

    expect(await roundRows(pot.potId)).toEqual([]);
  });

  it("開始すると、味付けが決まっていないラウンド1ができる（味付けは札を引いたあとに決めるため）", async () => {
    const pot = await openPot({ capacity: 3 });

    await start(pot);

    expect(await roundRows(pot.potId)).toEqual([{ number: 1, seasoning: null, status: "drawing" }]);
  });

  it("開始できなかったとき（手札が足りない）は、ラウンドも割り当ても作らない", async () => {
    const pot = await openPot({ capacity: 3, hands: handSize - 1 });

    await start(pot);

    expect(await roundRows(pot.potId)).toEqual([]);
    expect(await assignmentRows(pot.potId)).toEqual([]);
  });

  it.each([2, 3, 4])(
    "%i人の割り当ては、自分の手札に当たらず、どの手札も引く人がちょうど1人になる",
    async (capacity) => {
      const pot = await openPot({ capacity });
      await start(pot);

      const rows = await assignmentRows(pot.potId);
      const memberIds = (await runInDurableObject(stubOf(pot.potId), (_instance, state) =>
        state.storage.sql.exec("SELECT id FROM member").toArray(),
      )) as { id: string }[];

      expect(rows).toHaveLength(capacity);
      expect(rows.every((row) => row.drawer_id !== row.drawee_id)).toBe(true);
      expect(rows.map((row) => row.drawer_id).sort()).toEqual(memberIds.map(({ id }) => id).sort());
      expect(rows.map((row) => row.drawee_id).sort()).toEqual(memberIds.map(({ id }) => id).sort());
      expect(rows.every((row) => row.drawn_hand_id === null)).toBe(true);
    },
  );

  it("2人のときは、互いの手札を引き合う", async () => {
    const pot = await openPot({ capacity: 2 });
    await start(pot);

    const [first, second] = await assignmentRows(pot.potId);

    expect(first?.drawer_id).toBe(second?.drawee_id);
    expect(first?.drawee_id).toBe(second?.drawer_id);
  });

  it("割り当ての乱数に、Math.random を使わない", async () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random は使えません");
    });
    const pot = await openPot({ capacity: 4 });

    const response = await start(pot);

    expect(response.status).toBe(204);
  });
});

describe("開始の経路の守り", () => {
  it("Origin が違う POST は、403 で断る", async () => {
    const pot = await openPot({ capacity: 2 });

    const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/start`, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: pot.host.cookie },
    });

    expect(response.status).toBe(403);
    expect(await potStatus(pot.potId)).toBe("waiting");
  });

  it("POST 以外は、405 と Allow を返す", async () => {
    const pot = await openPot({ capacity: 2 });

    const response = await request(`/api/pots/${pot.potId}/start`, { cookie: pot.host.cookie });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });
});

describe("割り当ての秘匿", () => {
  it("開始の前後で、手札の取得の応答が変わらない（引かれた札を、手札の差分から知れないようにするため）", async () => {
    const pot = await openPot({ capacity: 3 });
    const handsOf = (who: Credential) =>
      request(`/api/pots/${pot.potId}/hand`, { cookie: who.cookie }).then((response) =>
        response.json(),
      );
    const before = await Promise.all([pot.host, ...pot.members].map(handsOf));

    await start(pot);

    expect(await Promise.all([pot.host, ...pot.members].map(handsOf))).toEqual(before);
  });

  it("開始のあとの、どの参加者の画面の状態にも、割り当ての中身が含まれない", async () => {
    const pot = await openPot({ capacity: 4 });
    await start(pot);
    const rows = await assignmentRows(pot.potId);
    const secrets = rows.flatMap((row) => [row.drawer_id, row.drawee_id]);

    for (const member of pot.members) {
      const text = JSON.stringify(await viewOf(pot, member));
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toMatch(/drawer|drawee|assignment/i);
    }
  });

  it("奉行を含む全員の状態は、奉行だけの項目と自分の印を除くと同じになる（誰が誰を引くかで変わらない）", async () => {
    const pot = await openPot({ capacity: 4 });
    await start(pot);

    const views = await Promise.all(pot.members.map((member) => viewOf(pot, member)));
    const common = views.map((view) => {
      const {
        role: _role,
        inviteToken: _inviteToken,
        drawnCards: _drawnCards,
        ...rest
      } = view as PotView & { inviteToken?: string; drawnCards?: string };
      return { ...rest, members: view.members.map(({ isMe: _isMe, ...member }) => member) };
    });

    for (const view of common.slice(1)) {
      expect(view).toEqual(common[0]);
    }
  });
});

describe("開始後の枚数の配信", () => {
  it("開始後は、札が引かれても、全員の手札の枚数は持ち込み枚数のまま変わらない", async () => {
    const pot = await openPot({ capacity: 3 });
    await start(pot);
    for (const member of pot.members) {
      const drawn = await request(`/api/pots/${pot.potId}/draw`, {
        method: "POST",
        cookie: member.cookie,
        body: { position: 0 },
      });
      expect(drawn.status).toBe(204);
    }

    for (const member of pot.members) {
      const view = await viewOf(pot, member);

      expect(view.members.map((entry) => entry.handCount)).toEqual([handSize, handSize, handSize]);
    }
  });
});

describe("開始後の鍋の削除", () => {
  it("開始すると、接続のない人の離脱判定（90秒後）にアラームを置く。接続している人だけなら、削除の期限（24時間後）に置く（pot-draw.test.ts）", async () => {
    const pot = await openPot({ capacity: 2 });
    const before = Date.now();

    await start(pot);

    const alarm = await runInDurableObject(stubOf(pot.potId), (_instance, state) =>
      state.storage.getAlarm(),
    );
    expect(alarm).toBeGreaterThanOrEqual(before + absentAfterMs);
    expect(alarm).toBeLessThanOrEqual(Date.now() + absentAfterMs);
  });

  it("開始すると、削除の期限を24時間後にする", async () => {
    const pot = await openPot({ capacity: 2 });
    const before = Date.now();

    await start(pot);

    const row = await runInDurableObject(stubOf(pot.potId), (_instance, state) =>
      state.storage.sql.exec("SELECT delete_at FROM pot").one(),
    );
    expect(row.delete_at).toBeGreaterThanOrEqual(before + playingTimeoutMs);
    expect(row.delete_at).toBeLessThanOrEqual(Date.now() + playingTimeoutMs);
  });

  it("開いたときの30分のアラームが鳴っても、開始した鍋は削除されず、期限にアラームを張り直す", async () => {
    const pot = await openPot({ capacity: 2 });
    await start(pot);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await request(`/api/pots/${pot.potId}`, { cookie: pot.host.cookie })).status).toBe(200);
  });

  it("開始した鍋は、アラームが鳴ると削除される（鍋を閉じる処理ができるまでの暫定）", async () => {
    const pot = await openPot({ capacity: 2 });
    await start(pot);

    await runExpiredAlarm(stubOf(pot.potId));

    const counts = await runInDurableObject(stubOf(pot.potId), (_instance, state) => ({
      pot: state.storage.sql.exec("SELECT COUNT(*) AS n FROM pot").one().n,
      hand: state.storage.sql.exec("SELECT COUNT(*) AS n FROM hand").one().n,
      assignment: state.storage.sql.exec("SELECT COUNT(*) AS n FROM assignment").one().n,
    }));
    expect(counts).toEqual({ pot: 0, hand: 0, assignment: 0 });
    expect((await request(`/api/pots/${pot.potId}`, { cookie: pot.host.cookie })).status).toBe(404);
  });
});

describe("ログインユーザーの奉行", () => {
  it("セッションで開始できる", async () => {
    const { cookie } = await signIn("github", { name: "Taro" });
    const pot = await openPot({ capacity: 2, hostSession: { cookie, name: "Taro" } });

    const started = await start(pot);

    expect(started.status).toBe(204);
    expect(await viewOf(pot)).toMatchObject({ stage: "draw", round: { number: 1 } });
  });

  it("ログインユーザーの参加者は、奉行ではないので、開始できない（403）", async () => {
    const { cookie } = await signIn("github", { name: "Taro" });
    const pot = await openPot({ capacity: 3, joined: 2 });
    const joined = await request(`/api/pots/${pot.potId}/members`, {
      method: "POST",
      cookie,
      body: { inviteToken: pot.inviteToken },
    });
    expect(joined.status).toBe(201);

    const response = await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie });

    expect(response.status).toBe(403);
  });
});

describe("同時の操作", () => {
  it("開始を同時に2回送っても、開始は1回だけ成功し、ラウンドと割り当ては1組だけできる", async () => {
    const pot = await openPot({ capacity: 4 });

    const statuses = (await Promise.all([start(pot), start(pot)])).map(
      (response) => response.status,
    );

    expect(statuses.sort()).toEqual([204, 409]);
    expect(await roundRows(pot.potId)).toHaveLength(1);
    expect(await assignmentRows(pot.potId)).toHaveLength(4);
  });
});

describe("開始の回数の制限", () => {
  const missingPot = "0".repeat(64);

  it("同じ IP から60秒に30回を超えると 429 を返す", async () => {
    const ip = crypto.randomUUID();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 31; attempt++) {
      statuses.push(
        (await request(`/api/pots/${missingPot}/start`, { method: "POST", ip })).status,
      );
    }

    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(404));
    expect(statuses[30]).toBe(429);
  });
});
