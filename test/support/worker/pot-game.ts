import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { origin } from "@test/worker/sign-in.ts";
import { expect, vi } from "vitest";
import type { PotView } from "@/shared/pot-view.ts";
import { type ClosingStep, overrideClosingStepsForTest } from "@/worker/pot/closing.ts";

export const handSize = 3;

export type Credential = { cookie: string; nickname: string };

export type GamePot = {
  potId: string;
  inviteToken: string;
  host: Credential;
  members: Credential[];
};

export const cookieOf = (response: Response) =>
  (response.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";

type RequestOptions = { method?: string; body?: unknown; cookie?: string };

// IP を呼び出しごとに変えるのは、回数制限に、ほかのテストが巻き込まれないため
export function request(path: string, { method = "GET", body, cookie = "" }: RequestOptions = {}) {
  return exports.default.fetch(`${origin}${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": crypto.randomUUID(),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const stubOf = (potId: string) => exports.Pot.get(exports.Pot.idFromString(potId));

export const sql = <T>(potId: string, query: string, ...bindings: (string | number | null)[]) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) => state.storage.sql.exec(query, ...bindings).toArray() as T[],
  );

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

type OpenOptions = { rounds?: number; drawnCards?: "keep" | "remove"; handSize?: number };

// 開始前の、手札をそろえたゲストだけの鍋
export async function openedPot(
  capacity: number,
  { rounds = 2, drawnCards = "keep", handSize: cardsPerMember = handSize }: OpenOptions = {},
): Promise<GamePot> {
  const opened = await request("/api/pots", {
    method: "POST",
    body: { capacity, rounds, handSize: cardsPerMember, drawnCards, nickname: "奉行" },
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
    await giveHands(potId, member.nickname, cardsPerMember);
  }
  return { potId, inviteToken, host, members };
}

export async function startedPot(capacity: number, options?: OpenOptions): Promise<GamePot> {
  const pot = await openedPot(capacity, options);
  const started = await request(`/api/pots/${pot.potId}/start`, {
    method: "POST",
    cookie: pot.host.cookie,
  });
  expect(started.status).toBe(204);
  return pot;
}

export const viewOf = async (pot: GamePot, who: Credential) =>
  (await request(`/api/pots/${pot.potId}`, { cookie: who.cookie })).json<PotView>();

export const post = (pot: GamePot, path: string, who: Credential, body?: unknown) =>
  request(`/api/pots/${pot.potId}/${path}`, { method: "POST", cookie: who.cookie, body });

export const nextRound = (pot: GamePot, who: Credential = pot.host) => post(pot, "next-round", who);

export const setOfflineSince = (potId: string, nickname: string, value: number | null) =>
  sql(potId, "UPDATE member SET offline_since = ? WHERE nickname = ?", value, nickname);

// 全員が引き、全員が投票して、実食か焦げになるまで進める。
// 離脱の印を消すのは、接続のない人が、投票の猶予で除かれたり、代わりに引かれたりしないため
export async function playRound(pot: GamePot, seasoning = "kids"): Promise<void> {
  for (const member of pot.members) {
    expect((await post(pot, "draw", member, { position: 0 })).status).toBe(204);
  }
  for (const member of pot.members) {
    await setOfflineSince(pot.potId, member.nickname, null);
  }
  for (const member of pot.members) {
    expect((await post(pot, "seasoning-vote", member, { seasoning })).status).toBe(204);
  }
  await vi.waitFor(
    async () => {
      const view = await viewOf(pot, pot.host);
      expect(view.stage === "reveal" || (view.stage === "simmer" && view.simmer.burnt)).toBe(true);
    },
    { timeout: 5000 },
  );
}

export const roundCount = async (potId: string) =>
  (await sql<{ count: number }>(potId, "SELECT COUNT(*) AS count FROM round"))[0]?.count;

// 最終ラウンドまで遊んで、結果（finished）にした鍋
export async function finishedPot(capacity = 2): Promise<GamePot> {
  const pot = await startedPot(capacity, { rounds: 1 });
  await playRound(pot);
  expect((await nextRound(pot)).status).toBe(204);
  return pot;
}

export async function connect(pot: GamePot, who: Credential) {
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
  let closeCode: number | undefined;
  ws.addEventListener("message", (event) => {
    received.push(event.data as string);
  });
  ws.addEventListener("close", (event) => {
    closeCode = event.code;
  });
  ws.accept();
  return { ws, received, closeCode: () => closeCode };
}

const addedClosingSteps: ClosingStep[] = [];

// 閉じる前の処理を差し替える。使い終わったら resetClosingSteps() で戻す（テストファイルの afterEach で呼ぶ）
export function addClosingStep(...steps: ClosingStep[]): void {
  addedClosingSteps.push(...steps);
  overrideClosingStepsForTest(addedClosingSteps);
}

export function resetClosingSteps(): void {
  addedClosingSteps.splice(0);
  overrideClosingStepsForTest(undefined);
}

// 遊び終えたゲストの参加者を、ログインユーザーの参加者に差し替える（D1 にユーザーも作る）。
// 差し替えたあとは、ゲストの Cookie で鍋を呼べない。閉じる前の処理を確かめる直前に使う
export async function linkMembersToUsers(
  pot: GamePot,
  nicknames: string[] = pot.members.map((member) => member.nickname),
): Promise<Map<string, string>> {
  const userIds = new Map<string, string>();
  for (const nickname of nicknames) {
    const userId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
      .bind(userId, nickname, `${userId}@example.com`)
      .run();
    await sql(
      pot.potId,
      "UPDATE member SET user_id = ?, guest_token_digest = NULL WHERE nickname = ?",
      userId,
      nickname,
    );
    userIds.set(nickname, userId);
  }
  return userIds;
}
