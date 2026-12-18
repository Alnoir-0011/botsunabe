import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { origin } from "@test/worker/sign-in.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PotServerMessage } from "@/shared/pot-messages.ts";
import type { PotView } from "@/shared/pot-view.ts";
import { absentAfterMs, staleAfterMs } from "@/worker/pot.ts";

const handSize = 3;

type Credential = { cookie: string; nickname: string };

type Pot = { potId: string; inviteToken: string; host: Credential; members: Credential[] };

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
        `${nickname}の説明${index}`,
        `${nickname}の理由${index}`,
      );
    }
  });
}

async function openPot({
  capacity,
  drawnCards = "keep",
}: {
  capacity: number;
  drawnCards?: "keep" | "remove";
}): Promise<Pot> {
  const opened = await request("/api/pots", {
    method: "POST",
    body: { capacity, rounds: 2, handSize, drawnCards, nickname: "奉行" },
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

async function startedPot(capacity: number, drawnCards: "keep" | "remove" = "keep") {
  const pot = await openPot({ capacity, drawnCards });
  const response = await request(`/api/pots/${pot.potId}/start`, {
    method: "POST",
    cookie: pot.host.cookie,
  });
  expect(response.status).toBe(204);
  return pot;
}

const draw = (pot: Pot, who: Credential, position: unknown = 0, ip?: string) =>
  request(`/api/pots/${pot.potId}/draw`, {
    method: "POST",
    cookie: who.cookie,
    body: { position },
    ip,
  });

const viewOf = async (pot: Pot, who: Credential) =>
  (await request(`/api/pots/${pot.potId}`, { cookie: who.cookie })).json<
    Extract<PotView, { stage: "draw" }>
  >();

type AssignmentRow = {
  id: string;
  drawer_id: string;
  drawee_id: string;
  drawn_hand_id: string | null;
  drawn_by_server: number;
};

const assignmentRows = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql
      .exec("SELECT id, drawer_id, drawee_id, drawn_hand_id, drawn_by_server FROM assignment")
      .toArray(),
  ) as Promise<AssignmentRow[]>;

const memberIdOf = (potId: string, nickname: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT id FROM member WHERE nickname = ?", nickname).one()
        .id as string,
  );

const handIdsOf = (potId: string, memberId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) =>
    state.storage.sql
      .exec("SELECT id FROM hand WHERE member_id = ?", memberId)
      .toArray()
      .map((row) => row.id as string),
  );

const setOfflineSince = (potId: string, nickname: string, value: number | null) =>
  runInDurableObject(stubOf(potId), (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE member SET offline_since = ? WHERE nickname = ?",
      value,
      nickname,
    );
  });

const offlineSinceOf = (potId: string, nickname: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT offline_since FROM member WHERE nickname = ?", nickname).one()
        .offline_since as number | null,
  );

const alarmOf = (potId: string) =>
  runInDurableObject(stubOf(potId), (_instance, state) => state.storage.getAlarm());

const deleteAtOf = (potId: string) =>
  runInDurableObject(
    stubOf(potId),
    (_instance, state) =>
      state.storage.sql.exec("SELECT delete_at FROM pot").one().delete_at as number,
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
  const settle = (waitMs = 150) => new Promise((resolve) => setTimeout(resolve, waitMs));
  return {
    ws,
    received,
    // 接続の直後に届く全体を待つ
    ready: async () => {
      await settle();
      return received.length;
    },
    lastView: () => {
      const last = received.at(-1);
      return last ? (JSON.parse(last) as PotServerMessage).view : undefined;
    },
    settle,
  };
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("札を引く", () => {
  it("開始直後は、誰も引いておらず、自分の分の裏向きの札が持ち込み枚数だけ並ぶ", async () => {
    const pot = await startedPot(3);

    for (const member of pot.members) {
      expect((await viewOf(pot, member)).draw).toEqual({
        drawnCount: 0,
        memberCount: 3,
        hasDrawn: false,
        slotCount: handSize,
        seats: [0, 1, 2].map((seat) => ({ seat, hasDrawn: false, isSelecting: false })),
      });
    }
  });

  it("位置を選ぶと、割り当てられた相手の手札を1枚引き、204 を返す（本文は返さない）", async () => {
    const pot = await startedPot(3);
    const hostId = await memberIdOf(pot.potId, pot.host.nickname);
    const assignment = (await assignmentRows(pot.potId)).find((row) => row.drawer_id === hostId);

    const response = await draw(pot, pot.host, 1);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const after = (await assignmentRows(pot.potId)).find((row) => row.drawer_id === hostId);
    expect(after?.drawn_hand_id).not.toBeNull();
    expect(await handIdsOf(pot.potId, assignment?.drawee_id ?? "")).toContain(after?.drawn_hand_id);
    expect(after?.drawn_by_server).toBe(0);
  });

  it("引いたあとの自分の画面は、引き済みで、裏向きの札がなくなる。引き終わった人数が増える", async () => {
    const pot = await startedPot(3);

    await draw(pot, pot.host);

    const hostDraw = (await viewOf(pot, pot.host)).draw;
    expect(hostDraw).toMatchObject({ drawnCount: 1, memberCount: 3, hasDrawn: true, slotCount: 0 });
    expect(hostDraw.seats.map(({ seat, hasDrawn }) => [seat, hasDrawn])).toEqual([
      [0, true],
      [1, false],
      [2, false],
    ]);
    expect((await viewOf(pot, pot.members[1] as Credential)).draw).toMatchObject({
      drawnCount: 1,
      memberCount: 3,
      hasDrawn: false,
      slotCount: handSize,
    });
  });

  it("全員が引くと、全員の画面で、引き終わった人数が全員分になる", async () => {
    const pot = await startedPot(4);

    for (const member of pot.members) {
      expect((await draw(pot, member, 2)).status).toBe(204);
    }

    for (const member of pot.members) {
      expect((await viewOf(pot, member)).draw).toMatchObject({ drawnCount: 4, memberCount: 4 });
    }
  });

  it("同じラウンドで2回は引けない（409）。引いた札は変わらない", async () => {
    const pot = await startedPot(2);
    await draw(pot, pot.host, 0);
    const before = await assignmentRows(pot.potId);

    const second = await draw(pot, pot.host, 1);

    expect(second.status).toBe(409);
    expect(await assignmentRows(pot.potId)).toEqual(before);
  });

  it("同時に2回送っても、引けるのは1回だけ", async () => {
    const pot = await startedPot(2);

    const statuses = (await Promise.all([draw(pot, pot.host, 0), draw(pot, pot.host, 1)])).map(
      (response) => response.status,
    );

    expect(statuses.sort()).toEqual([204, 409]);
    expect((await viewOf(pot, pot.host)).draw.drawnCount).toBe(1);
  });

  it.each([
    ["持ち込み枚数以上の位置", handSize],
    ["負の位置", -1],
    ["小数", 0.5],
    ["文字列", "0"],
    ["null", null],
  ])("位置が%sなら、400 で断る", async (_name, position) => {
    const pot = await startedPot(2);

    expect((await draw(pot, pot.host, position)).status).toBe(400);
    expect((await viewOf(pot, pot.host)).draw.hasDrawn).toBe(false);
  });

  it("本文に知らない項目があると、400 で断る", async () => {
    const pot = await startedPot(2);

    const response = await request(`/api/pots/${pot.potId}/draw`, {
      method: "POST",
      cookie: pot.host.cookie,
      body: { position: 0, handId: "x" },
    });

    expect(response.status).toBe(400);
  });

  it("JSON でない本文は、400 で断る", async () => {
    const pot = await startedPot(2);

    const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/draw`, {
      method: "POST",
      headers: {
        Origin: origin,
        Cookie: pot.host.cookie,
        "Content-Type": "application/json",
        "cf-connecting-ip": crypto.randomUUID(),
      },
      body: "{",
    });

    expect(response.status).toBe(400);
  });

  it("本文が256バイトを超えると、読む前に 413 で断る", async () => {
    const pot = await startedPot(2);

    const response = await request(`/api/pots/${pot.potId}/draw`, {
      method: "POST",
      cookie: pot.host.cookie,
      body: { position: 0, padding: "x".repeat(300) },
    });

    expect(response.status).toBe(413);
  });

  it("開始する前は、引けない（409）", async () => {
    const pot = await openPot({ capacity: 2 });

    expect((await draw(pot, pot.host)).status).toBe(409);
  });

  it("参加していない人は、404 で断る", async () => {
    const pot = await startedPot(2);

    expect((await draw(pot, { cookie: "", nickname: "部外者" })).status).toBe(404);
  });

  it("存在しない鍋は、404 で断る", async () => {
    const response = await request(`/api/pots/${"0".repeat(64)}/draw`, {
      method: "POST",
      body: { position: 0 },
    });

    expect(response.status).toBe(404);
  });

  it("Origin が違う POST は、403 で断る", async () => {
    const pot = await startedPot(2);

    const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/draw`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        Cookie: pot.host.cookie,
        // フォーム送信として送れる Content-Type（text/plain）で送る。JSON は、別オリジンからは事前確認で止まるため、検査の対象はこちら
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ position: 0 }),
    });

    expect(response.status).toBe(403);
    expect((await viewOf(pot, pot.host)).draw.hasDrawn).toBe(false);
  });

  it("POST 以外は、405 と Allow を返す", async () => {
    const pot = await startedPot(2);

    const response = await request(`/api/pots/${pot.potId}/draw`, { cookie: pot.host.cookie });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });

  it("同じ IP から60秒に30回を超えると 429 を返す", async () => {
    const ip = crypto.randomUUID();
    const missingPot = "0".repeat(64);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 31; attempt++) {
      statuses.push(
        (
          await request(`/api/pots/${missingPot}/draw`, {
            method: "POST",
            body: { position: 0 },
            ip,
          })
        ).status,
      );
    }

    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(404));
    expect(statuses[30]).toBe(429);
  });
});

describe("裏向きの並び", () => {
  type SlotRow = { assignment_id: string; position: number; hand_id: string };

  const slotRows = (potId: string) =>
    runInDurableObject(stubOf(potId), (_instance, state) =>
      state.storage.sql.exec("SELECT assignment_id, position, hand_id FROM draw_slot").toArray(),
    ) as Promise<SlotRow[]>;

  it("引く人ごとに、割り当てられた相手の手札だけが、0 から始まる位置に並ぶ", async () => {
    const pot = await startedPot(4);
    const slots = await slotRows(pot.potId);

    for (const assignment of await assignmentRows(pot.potId)) {
      const mine = slots.filter((slot) => slot.assignment_id === assignment.id);
      const draweeHands = await handIdsOf(pot.potId, assignment.drawee_id);

      expect(mine.map((slot) => slot.position).sort()).toEqual([0, 1, 2]);
      expect(mine.map((slot) => slot.hand_id).sort()).toEqual([...draweeHands].sort());
    }
  });

  it("開始のあとも並びは変わらない（画面を開き直しても、同じ位置が同じ札を指す）", async () => {
    const pot = await startedPot(3);
    const before = await slotRows(pot.potId);

    await viewOf(pot, pot.host);
    await draw(pot, pot.members[1] as Credential, 0);

    expect(await slotRows(pot.potId)).toEqual(before);
  });

  it("選んだ位置の手札を引く", async () => {
    const pot = await startedPot(3);
    const hostId = await memberIdOf(pot.potId, pot.host.nickname);
    const assignment = (await assignmentRows(pot.potId)).find((row) => row.drawer_id === hostId);
    const slots = await slotRows(pot.potId);
    const expected = slots.find(
      (slot) => slot.assignment_id === assignment?.id && slot.position === 2,
    )?.hand_id;

    await draw(pot, pot.host, 2);

    const after = (await assignmentRows(pot.potId)).find((row) => row.drawer_id === hostId);
    expect(after?.drawn_hand_id).toBe(expected);
  });

  it("並びの乱数に、Math.random を使わない", async () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random は使えません");
    });

    const pot = await startedPot(4);

    expect((await draw(pot, pot.host)).status).toBe(204);
  });

  it("全員の手札の持ち主は、自分の手札が引かれる位置を知れない（自分の並びに、自分の手札は含まれない）", async () => {
    const pot = await startedPot(3);
    const slots = await slotRows(pot.potId);

    for (const assignment of await assignmentRows(pot.potId)) {
      const mine = slots.filter((slot) => slot.assignment_id === assignment.id);
      const ownHands = await handIdsOf(pot.potId, assignment.drawer_id);

      expect(mine.some((slot) => ownHands.includes(slot.hand_id))).toBe(false);
    }
  });
});

describe("離脱した人の分を、サーバーが代わりに引く", () => {
  const targetOf = (pot: Pot, index: number) => pot.members[index] as Credential;

  it("開始の時点で接続のない人には、離脱の印を付け、接続している人には付けない", async () => {
    const pot = await openPot({ capacity: 2 });
    const socket = await connect(pot, pot.host);
    await socket.ready();

    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    expect(await offlineSinceOf(pot.potId, targetOf(pot, 1).nickname)).not.toBeNull();
    socket.ws.close();
  });

  it("全員が接続していれば、アラームは、生存確認が途絶える時刻（削除の期限より前）に置く", async () => {
    const pot = await openPot({ capacity: 2 });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await Promise.all(sockets.map((socket) => socket.ready()));

    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });

    const alarm = (await alarmOf(pot.potId)) ?? 0;
    expect(alarm).toBeGreaterThan(Date.now());
    expect(alarm).toBeLessThanOrEqual(Date.now() + staleAfterMs);
    expect(alarm).toBeLessThan(await deleteAtOf(pot.potId));
    for (const socket of sockets) {
      socket.ws.close();
    }
  });

  it("接続が全部切れると、その人に離脱の印を付け、90秒後にアラームを置く", async () => {
    const pot = await openPot({ capacity: 2 });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await Promise.all(sockets.map((socket) => socket.ready()));
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });
    const before = Date.now();

    sockets[1]?.ws.close(1000, "bye");
    await sockets[1]?.settle(300);

    const since = await offlineSinceOf(pot.potId, targetOf(pot, 1).nickname);
    expect(since).toBeGreaterThanOrEqual(before);
    expect((await alarmOf(pot.potId)) ?? 0).toBeLessThanOrEqual((since ?? 0) + absentAfterMs);
    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    sockets[0]?.ws.close();
  });

  it("接続が1本でも残っていれば、離脱の印を付けない", async () => {
    const pot = await openPot({ capacity: 2 });
    const first = await connect(pot, pot.host);
    const second = await connect(pot, pot.host);
    const other = await connect(pot, targetOf(pot, 1));
    await Promise.all([first.ready(), second.ready(), other.ready()]);
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });

    first.ws.close(1000, "bye");
    await first.settle(300);

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    second.ws.close();
    other.ws.close();
  });

  it("つなぎ直すと、離脱の印を消す", async () => {
    const pot = await startedPot(2);
    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).not.toBeNull();

    const socket = await connect(pot, pot.host);
    await socket.ready();

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    socket.ws.close();
  });

  it("待合の間の切断では、離脱の印を付けない", async () => {
    const pot = await openPot({ capacity: 2 });
    const socket = await connect(pot, pot.host);
    await socket.ready();

    socket.ws.close(1000, "bye");
    await socket.settle(300);

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
  });

  it("切れてから90秒たっていなければ、アラームが鳴っても引かない", async () => {
    const pot = await startedPot(3);
    await setOfflineSince(
      pot.potId,
      targetOf(pot, 1).nickname,
      Date.now() - (absentAfterMs - 10_000),
    );
    await setOfflineSince(pot.potId, targetOf(pot, 2).nickname, Date.now());
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now());

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await assignmentRows(pot.potId)).every((row) => row.drawn_hand_id === null)).toBe(true);
  });

  it("切れてから90秒たった人の分は、代わりに引き、「サーバーが引いた」印を付ける。引いた手札は割り当て相手のもの", async () => {
    const pot = await startedPot(3);
    const away = targetOf(pot, 1);
    const now = Date.now();
    await setOfflineSince(pot.potId, away.nickname, now - absentAfterMs - 1000);
    await setOfflineSince(pot.potId, targetOf(pot, 2).nickname, now);
    await setOfflineSince(pot.potId, pot.host.nickname, now);

    await runDurableObjectAlarm(stubOf(pot.potId));

    const awayId = await memberIdOf(pot.potId, away.nickname);
    const rows = await assignmentRows(pot.potId);
    const awayRow = rows.find((row) => row.drawer_id === awayId);
    expect(awayRow?.drawn_hand_id).not.toBeNull();
    expect(awayRow?.drawn_by_server).toBe(1);
    expect(await handIdsOf(pot.potId, awayRow?.drawee_id ?? "")).toContain(awayRow?.drawn_hand_id);
    expect(rows.filter((row) => row.drawer_id !== awayId).every((row) => !row.drawn_hand_id)).toBe(
      true,
    );
    expect((await viewOf(pot, pot.host)).draw.drawnCount).toBe(1);
  });

  it("代わりに引いたことは、全員の WebSocket に配信する（人数だけが増える）", async () => {
    const pot = await openPot({ capacity: 2 });
    const host = await connect(pot, pot.host);
    await host.ready();
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });
    await host.settle();
    await setOfflineSince(pot.potId, targetOf(pot, 1).nickname, Date.now() - absentAfterMs - 1000);

    await runDurableObjectAlarm(stubOf(pot.potId));
    await host.settle();

    expect(host.lastView()).toMatchObject({ draw: { drawnCount: 1, hasDrawn: false } });
    host.ws.close();
  });

  it("接続が戻っている人は、離脱の印が古くても引かず、印を消す", async () => {
    const pot = await startedPot(2);
    const socket = await connect(pot, pot.host);
    await socket.ready();
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await assignmentRows(pot.potId)).every((row) => row.drawn_hand_id === null)).toBe(true);
    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    socket.ws.close();
  });

  it("すでに引いた人は、離脱していても、代わりには引かない", async () => {
    const pot = await startedPot(2);
    await draw(pot, pot.host, 0);
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);
    const before = await assignmentRows(pot.potId);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await assignmentRows(pot.potId)).toEqual(before);
  });

  it("引ける札がない人の分は、例外にせず、離脱の印を消して、アラームを次の期限に置き直す", async () => {
    const pot = await startedPot(2);
    await runInDurableObject(stubOf(pot.potId), (_instance, state) => {
      state.storage.sql.exec("DELETE FROM draw_slot");
    });
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);
    const before = await assignmentRows(pot.potId);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await assignmentRows(pot.potId)).toEqual(before);
    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    const guestSince = await offlineSinceOf(pot.potId, targetOf(pot, 1).nickname);
    expect(await alarmOf(pot.potId)).toBe((guestSince ?? 0) + absentAfterMs);
  });

  it("代わりに引いた後に戻った人は、もう引けない（409）", async () => {
    const pot = await startedPot(2);
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);
    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await draw(pot, pot.host, 0)).status).toBe(409);
  });

  it("次のアラームは、まだ引かれていない離脱者の期限に置く。引き終わったあとは、そこから90秒後に置く", async () => {
    const pot = await startedPot(3);
    const now = Date.now();
    await setOfflineSince(pot.potId, pot.host.nickname, now - absentAfterMs - 1000);
    await setOfflineSince(pot.potId, targetOf(pot, 1).nickname, now - 1000);
    await setOfflineSince(pot.potId, targetOf(pot, 2).nickname, now);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await alarmOf(pot.potId)).toBe(now - 1000 + absentAfterMs);

    const beforeLastDraw = Date.now();
    await draw(pot, targetOf(pot, 1));
    await draw(pot, targetOf(pot, 2));
    await runDurableObjectAlarm(stubOf(pot.potId));
    // 全員が引き終わった時点から、離脱の時計を数え直すので、投票の段階の期限は、そこから90秒後になる
    const alarm = (await alarmOf(pot.potId)) ?? 0;
    expect(alarm).toBeGreaterThanOrEqual(beforeLastDraw + absentAfterMs);
    expect(alarm).toBeLessThanOrEqual(Date.now() + absentAfterMs);
  });

  it("離脱判定で鳴ったアラームは、削除の期限が来ていなければ、鍋を削除しない", async () => {
    const pot = await startedPot(2);
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await request(`/api/pots/${pot.potId}`, { cookie: pot.host.cookie })).status).toBe(200);
  });

  it("代わりに引く乱数に、Math.random を使わない", async () => {
    const pot = await startedPot(2);
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random は使えません");
    });
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect((await assignmentRows(pot.potId)).some((row) => row.drawn_by_server === 1)).toBe(true);
  });
});

describe("引いた札の秘匿", () => {
  const secrets = (pot: Pot) =>
    runInDurableObject(stubOf(pot.potId), (_instance, state) => {
      const ids = (sql: string) =>
        state.storage.sql
          .exec(sql)
          .toArray()
          .map((row) => row.id as string);
      return {
        handIds: ids("SELECT id FROM hand"),
        assignmentIds: ids("SELECT id FROM assignment"),
        memberIds: ids("SELECT id FROM member"),
      };
    });

  it("引いたあとの、全員の WebSocket のメッセージに、手札の中身、手札と割り当ての ID、引かれた手札の印が含まれない", async () => {
    const pot = await openPot({ capacity: 3 });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await Promise.all(sockets.map((socket) => socket.ready()));
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });

    for (const member of pot.members) {
      await draw(pot, member, 1);
    }
    await sockets[0]?.settle();

    const { handIds, assignmentIds, memberIds } = await secrets(pot);
    for (const socket of sockets) {
      const text = socket.received.join("\n");
      for (const secret of [...handIds, ...assignmentIds, ...memberIds]) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toContain("の札");
      expect(text).not.toContain("の説明");
      expect(text).not.toContain("の理由");
      expect(text).not.toMatch(/drawn(Hand|ByServer)|drawee|drawer|assignment/i);
    }
    for (const socket of sockets) {
      socket.ws.close();
    }
  });

  it("鍋のビューにも、手札と割り当ての ID、引いた札を表す項目が含まれない", async () => {
    const pot = await startedPot(3);
    await draw(pot, pot.host);

    const { handIds, assignmentIds } = await secrets(pot);
    for (const member of pot.members) {
      const text = JSON.stringify(await viewOf(pot, member));
      for (const secret of [...handIds, ...assignmentIds]) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toMatch(/drawn(Hand|ByServer)|drawee|drawer|assignment/i);
    }
  });

  it("引く前後で、持ち主の手札の取得の応答が変わらない（どの札が引かれたかを知れない）", async () => {
    const pot = await startedPot(3, "remove");
    const handOf = async (who: Credential) =>
      (await request(`/api/pots/${pot.potId}/hand`, { cookie: who.cookie })).json();
    const before = await Promise.all(pot.members.map(handOf));

    for (const member of pot.members) {
      await draw(pot, member, 0);
    }

    expect(await Promise.all(pot.members.map(handOf))).toEqual(before);
  });

  // 引き終わった人数と、席ごとの引き終わりは、画面に出すために返す。それ以外は、引く前と同じでなければならない
  const withoutDrawProgress = (view: Extract<PotView, { stage: "draw" }>) => ({
    ...view,
    draw: { ...view.draw, drawnCount: 0, seats: [] },
  });

  it("引いた札を持つ人の画面は、引かれる前と同じ（枚数も、引く札の数も変わらない）", async () => {
    const pot = await startedPot(2);
    const guest = pot.members[1] as Credential;
    const before = await viewOf(pot, guest);

    // 奉行が、ゲストの手札から引く（2人なので、互いの手札を引き合う）
    await draw(pot, pot.host);

    expect(withoutDrawProgress(await viewOf(pot, guest))).toEqual(withoutDrawProgress(before));
  });

  it("引いた人が違っても、他の人の画面の差は、引き終わった人数と、引き終わった席の印だけになる", async () => {
    const pot = await startedPot(4);
    const watcher = pot.members[3] as Credential;
    const before = await viewOf(pot, watcher);

    await draw(pot, pot.host);
    await draw(pot, pot.members[1] as Credential);
    const after = await viewOf(pot, watcher);

    expect(withoutDrawProgress(after)).toEqual(withoutDrawProgress(before));
    expect(after.draw.seats.map(({ hasDrawn }) => hasDrawn)).toEqual([true, true, false, false]);
  });
});

describe("「消す」の鍋", () => {
  it("引かれた手札も、手札の行は消えず、持ち主の手札の枚数は変わらない", async () => {
    const pot = await startedPot(2, "remove");

    await draw(pot, pot.host);
    await draw(pot, pot.members[1] as Credential);

    for (const member of pot.members) {
      expect((await viewOf(pot, member)).members.map((entry) => entry.handCount)).toEqual([
        handSize,
        handSize,
      ]);
    }
    const count = await runInDurableObject(
      stubOf(pot.potId),
      (_instance, state) => state.storage.sql.exec("SELECT COUNT(*) AS n FROM hand").one().n,
    );
    expect(count).toBe(handSize * 2);
  });
});

describe("生存確認が途絶えた接続", () => {
  const targetOf = (pot: Pot, index: number) => pot.members[index] as Credential;

  // 閉じの通知が来ない接続は、テストでは作れないので、接続した時刻を古くして、生存確認が途絶えた状態にする
  const makeStale = async (potId: string, nickname: string) => {
    const memberId = await memberIdOf(potId, nickname);
    await runInDurableObject(stubOf(potId), (_instance, state) => {
      for (const ws of state.getWebSockets(memberId)) {
        const attachment = ws.deserializeAttachment() as { connectedAt: number };
        ws.serializeAttachment({
          ...attachment,
          connectedAt: Date.now() - staleAfterMs - 1000,
        });
      }
    });
  };

  async function connectedPot() {
    const pot = await openPot({ capacity: 2 });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await Promise.all(sockets.map((socket) => socket.ready()));
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });
    await sockets[0]?.settle();
    return { pot, sockets };
  }

  const closeAll = (sockets: Awaited<ReturnType<typeof connect>>[]) => {
    for (const socket of sockets) {
      socket.ws.close();
    }
  };

  it("閉じの通知が来なくても、生存確認が途絶えた人には、アラームで離脱の印を付ける", async () => {
    const { pot, sockets } = await connectedPot();
    await makeStale(pot.potId, pot.host.nickname);
    const before = Date.now();

    await runDurableObjectAlarm(stubOf(pot.potId));

    const since = await offlineSinceOf(pot.potId, pot.host.nickname);
    expect(since).toBeGreaterThanOrEqual(before);
    expect(await offlineSinceOf(pot.potId, targetOf(pot, 1).nickname)).toBeNull();
    expect((await alarmOf(pot.potId)) ?? 0).toBeLessThanOrEqual((since ?? 0) + absentAfterMs);
    closeAll(sockets);
  });

  it("途絶えたまま90秒たった人の分は、サーバーが代わりに引く", async () => {
    const { pot, sockets } = await connectedPot();
    await makeStale(pot.potId, pot.host.nickname);
    await setOfflineSince(pot.potId, pot.host.nickname, Date.now() - absentAfterMs - 1000);

    await runDurableObjectAlarm(stubOf(pot.potId));

    const hostId = await memberIdOf(pot.potId, pot.host.nickname);
    const row = (await assignmentRows(pot.potId)).find((entry) => entry.drawer_id === hostId);
    expect(row?.drawn_hand_id).not.toBeNull();
    expect(row?.drawn_by_server).toBe(1);
    closeAll(sockets);
  });

  it("ping に応答した接続は、接続してから時間がたっていても、生きているとみなす", async () => {
    const { pot, sockets } = await connectedPot();
    const host = sockets[0] as (typeof sockets)[number];
    host.ws.send("ping");
    await host.settle(200);
    await makeStale(pot.potId, pot.host.nickname);

    await runDurableObjectAlarm(stubOf(pot.potId));

    expect(await offlineSinceOf(pot.potId, pot.host.nickname)).toBeNull();
    closeAll(sockets);
  });

  it("途絶えた接続の選択中は、全員の画面から消える", async () => {
    const { pot, sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];
    guest.ws.send(JSON.stringify({ type: "selecting", selecting: true }));
    await host.settle();
    await makeStale(pot.potId, targetOf(pot, 1).nickname);

    await runDurableObjectAlarm(stubOf(pot.potId));
    await host.settle();

    const seats = (host.lastView() as Extract<PotView, { stage: "draw" }>).draw.seats;
    expect(seats[1]?.isSelecting).toBe(false);
    closeAll(sockets);
  });
});

describe("選択中の通知", () => {
  const selecting = (socket: Awaited<ReturnType<typeof connect>>, value: boolean) =>
    socket.ws.send(JSON.stringify({ type: "selecting", selecting: value }));

  const seatsOf = (socket: Awaited<ReturnType<typeof connect>>) =>
    (socket.lastView() as Extract<PotView, { stage: "draw" }>).draw.seats;

  async function connectedPot(capacity = 2) {
    const pot = await openPot({ capacity });
    const sockets = await Promise.all(pot.members.map((member) => connect(pot, member)));
    await Promise.all(sockets.map((socket) => socket.ready()));
    await request(`/api/pots/${pot.potId}/start`, { method: "POST", cookie: pot.host.cookie });
    await sockets[0]?.settle();
    return { pot, sockets };
  }

  const closeAll = (sockets: Awaited<ReturnType<typeof connect>>[]) => {
    for (const socket of sockets) {
      socket.ws.close();
    }
  };

  it("札を選んでいる人の席が、全員の画面で「選択中」になり、選ぶのをやめると戻る", async () => {
    const { sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];

    selecting(guest, true);
    await host.settle();
    expect(seatsOf(host).map(({ isSelecting }) => isSelecting)).toEqual([false, true]);
    expect(seatsOf(guest).map(({ isSelecting }) => isSelecting)).toEqual([false, true]);

    await guest.settle(300);
    selecting(guest, false);
    await host.settle();
    expect(seatsOf(host).map(({ isSelecting }) => isSelecting)).toEqual([false, false]);
    closeAll(sockets);
  });

  it("引くと、選択中は下り、引き終わりの印が付く", async () => {
    const { pot, sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];
    selecting(guest, true);
    await host.settle();

    await draw(pot, pot.members[1] as Credential);
    await host.settle();

    expect(seatsOf(host)[1]).toEqual({ seat: 1, hasDrawn: true, isSelecting: false });
    closeAll(sockets);
  });

  it("引き済みの人が選択中を送っても、無視する（配信もしない）", async () => {
    const { pot, sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];
    await draw(pot, pot.members[1] as Credential);
    await host.settle();
    const received = host.received.length;

    selecting(guest, true);
    await host.settle();

    expect(host.received).toHaveLength(received);
    expect(seatsOf(host)[1]?.isSelecting).toBe(false);
    closeAll(sockets);
  });

  it("選択中の人の接続が切れると、選択中が消える", async () => {
    const { sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];
    selecting(guest, true);
    await host.settle();
    expect(seatsOf(host)[1]?.isSelecting).toBe(true);

    guest.ws.close(1000, "bye");
    await host.settle(300);

    expect(seatsOf(host)[1]?.isSelecting).toBe(false);
    host.ws.close();
  });

  it("開始前の待合では、選択中を送っても、状態は変わらず、配信もしない", async () => {
    const pot = await openPot({ capacity: 2 });
    const host = await connect(pot, pot.host);
    await host.ready();
    const received = host.received.length;

    selecting(host, true);
    await host.settle();

    expect(host.received).toHaveLength(received);
    host.ws.close();
  });

  it("選択中にする切り替えを続けて送っても、500ミリ秒の間に届いた分は捨てる。やめる切り替えは捨てない", async () => {
    const { sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];

    selecting(guest, true);
    selecting(guest, false);
    selecting(guest, true);
    await host.settle();

    expect(seatsOf(host)[1]?.isSelecting).toBe(false);
    closeAll(sockets);
  });

  it("同じ人の別の接続が選択中を切り替えても、参加者として変わらなければ、配信しない", async () => {
    const { pot, sockets } = await connectedPot();
    const [host, guest] = sockets as [(typeof sockets)[number], (typeof sockets)[number]];
    const second = await connect(pot, pot.members[1] as Credential);
    await second.ready();
    selecting(guest, true);
    await host.settle();
    const received = host.received.length;

    selecting(second, true);
    await host.settle();
    selecting(second, false);
    await host.settle();

    expect(host.received).toHaveLength(received);
    expect(seatsOf(host)[1]?.isSelecting).toBe(true);
    second.ws.close();
    closeAll(sockets);
  });

  it("選択中の通知に、割り当てと手札の中身は含まれない", async () => {
    const { pot, sockets } = await connectedPot(3);
    const guest = sockets[1] as (typeof sockets)[number];
    selecting(guest, true);
    await guest.settle();

    for (const socket of sockets) {
      const text = socket.received.join("\n");
      expect(text).not.toContain("の札");
      expect(text).not.toMatch(/drawee|drawer|assignment|handId/i);
    }
    expect(pot.members).toHaveLength(3);
    closeAll(sockets);
  });
});
