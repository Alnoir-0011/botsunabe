import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { runExpiredAlarm } from "@test/worker/expire-pot.ts";
import { origin, signIn } from "@test/worker/sign-in.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PotServerMessage } from "@/shared/pot-messages.ts";

const settings = { capacity: 4, rounds: 3, handSize: 3, drawnCards: "keep" };

const post = (path: string, body: unknown, cookie = "") =>
  exports.default.fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });

function cookieOf(response: Response) {
  return (response.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";
}

async function openPot(nickname = "奉行太郎") {
  const response = await post("/api/pots", { ...settings, nickname });
  const { potId } = await response.json<{ potId: string }>();
  const cookie = cookieOf(response);
  const view = await (
    await exports.default.fetch(`${origin}/api/pots/${potId}`, {
      headers: { Cookie: cookie, "cf-connecting-ip": crypto.randomUUID() },
    })
  ).json<{ inviteToken: string }>();
  return { potId, cookie, inviteToken: view.inviteToken };
}

type Pot = Awaited<ReturnType<typeof openPot>>;

async function joinAsGuest(pot: Pot, nickname: string) {
  const response = await post(`/api/pots/${pot.potId}/members`, {
    inviteToken: pot.inviteToken,
    nickname,
  });
  return { cookie: cookieOf(response) };
}

async function joinAsUser(pot: Pot, cookie: string) {
  await post(`/api/pots/${pot.potId}/members`, { inviteToken: pot.inviteToken }, cookie);
}

type ConnectOptions = { cookie?: string; origin?: string | null; ip?: string };

function requestSocket(
  potId: string,
  { cookie = "", origin: requestOrigin = origin, ip = crypto.randomUUID() }: ConnectOptions = {},
) {
  const headers: Record<string, string> = {
    Upgrade: "websocket",
    Cookie: cookie,
    "cf-connecting-ip": ip,
  };
  if (requestOrigin !== null) {
    headers.Origin = requestOrigin;
  }
  return exports.default.fetch(`${origin}/api/pots/${potId}/ws`, { headers });
}

async function connect(potId: string, options: ConnectOptions = {}) {
  const response = await requestSocket(potId, options);
  const ws = response.webSocket;
  if (!ws) {
    throw new Error(`接続できません: ${response.status}`);
  }
  const received: string[] = [];
  const waiting: ((text: string) => void)[] = [];
  let closed: { code: number } | undefined;
  const onClose: ((event: { code: number }) => void)[] = [];
  ws.addEventListener("message", (event) => {
    const text = event.data as string;
    const resolve = waiting.shift();
    if (resolve) {
      resolve(text);
    } else {
      received.push(text);
    }
  });
  ws.addEventListener("close", (event) => {
    closed = { code: event.code };
    for (const listener of onClose) {
      listener(closed);
    }
  });
  ws.accept();

  const nextText = (timeoutMs = 1000) =>
    new Promise<string>((resolve, reject) => {
      const queued = received.shift();
      if (queued !== undefined) {
        resolve(queued);
        return;
      }
      const timer = setTimeout(() => reject(new Error("メッセージが届きません")), timeoutMs);
      waiting.push((text) => {
        clearTimeout(timer);
        resolve(text);
      });
    });

  const drain = async (waitMs = 200) => {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return received.splice(0);
  };

  return {
    ws,
    nextText,
    drain,
    next: async () => JSON.parse(await nextText()) as PotServerMessage,
    nextView: async () => (JSON.parse(await nextText()) as PotServerMessage).view,
    closeCode: () =>
      new Promise<number>((resolve, reject) => {
        if (closed) {
          resolve(closed.code);
          return;
        }
        const timer = setTimeout(() => reject(new Error("閉じません")), 1000);
        onClose.push((event) => {
          clearTimeout(timer);
          resolve(event.code);
        });
      }),
  };
}

const stubOf = (potId: string) => exports.Pot.get(exports.Pot.idFromString(potId));

function addHands(potId: string, nickname: string, titles: string[]) {
  return runInDurableObject(stubOf(potId), (instance, state) => {
    const row = state.storage.sql
      .exec("SELECT id FROM member WHERE nickname = ?", nickname)
      .one() as { id: string };
    for (const title of titles) {
      state.storage.sql.exec(
        "INSERT INTO hand (id, member_id, source_card_id, title, description, reason) VALUES (?, ?, NULL, ?, ?, ?)",
        crypto.randomUUID(),
        row.id,
        title,
        `${title}の説明`,
        `${title}の理由`,
      );
    }
    instance.broadcast();
  });
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

describe("WebSocket の接続", () => {
  it("ゲストの参加者は、接続の直後に、自分向けの状態を受け取る", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");

    const socket = await connect(pot.potId, { cookie: guest.cookie });

    expect(await socket.next()).toEqual({
      type: "state",
      view: {
        role: "member",
        capacity: 4,
        rounds: 3,
        handSize: 3,
        stage: "waiting",
        round: null,
        members: [
          { seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 0 },
          { seat: 1, nickname: "ゲスト花子", isHost: false, isMe: true, handCount: 0 },
        ],
      },
    });
  });

  it("ログイン中の参加者も、セッションで接続できる", async () => {
    const pot = await openPot();
    const { cookie } = await signIn("github", { name: "Taro" });
    await joinAsUser(pot, cookie);

    const socket = await connect(pot.potId, { cookie });

    expect((await socket.nextView()).members).toContainEqual(
      expect.objectContaining({ nickname: "Taro", isMe: true }),
    );
  });

  it("奉行には、招待トークンと鍋の設定を含めた状態を送る", async () => {
    const pot = await openPot();

    const socket = await connect(pot.potId, { cookie: pot.cookie });

    expect(await socket.nextView()).toEqual({
      ...settings,
      role: "host",
      stage: "waiting",
      round: null,
      inviteToken: pot.inviteToken,
      members: [{ seat: 0, nickname: "奉行太郎", isHost: true, isMe: true, handCount: 0 }],
    });
  });

  it("Origin がリクエストの URL と違うと、403 で断る", async () => {
    const pot = await openPot();

    const response = await requestSocket(pot.potId, {
      cookie: pot.cookie,
      origin: "http://evil.example.com",
    });

    expect(response.status).toBe(403);
    expect(response.webSocket).toBeNull();
  });

  it("Origin がないと、403 で断る", async () => {
    const pot = await openPot();

    const response = await requestSocket(pot.potId, { cookie: pot.cookie, origin: null });

    expect(response.status).toBe(403);
  });

  it("WebSocket の要求でなければ、426 で断る", async () => {
    const pot = await openPot();

    const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/ws`, {
      headers: { Cookie: pot.cookie, Origin: origin, "cf-connecting-ip": crypto.randomUUID() },
    });

    expect(response.status).toBe(426);
    expect(await response.json()).toEqual({ error: "Upgrade Required" });
  });

  it("参加していない人は、404 で断る", async () => {
    const pot = await openPot();

    const response = await requestSocket(pot.potId);

    expect(response.status).toBe(404);
    expect(response.webSocket).toBeNull();
  });

  it("ログイン中でも参加者でない人は、別人のゲストの Cookie があっても、404 で断る", async () => {
    const pot = await openPot();
    const { cookie: sessionCookie } = await signIn("github", { name: "Taro" });

    const response = await requestSocket(pot.potId, { cookie: `${sessionCookie}; ${pot.cookie}` });

    expect(response.status).toBe(404);
    expect(response.webSocket).toBeNull();
  });

  it("別の鍋のゲストトークンでは、404 で断る", async () => {
    const first = await openPot();
    const second = await openPot();
    const stolen = `guest-${second.potId}=${first.cookie.split("=")[1]}`;

    expect((await requestSocket(second.potId, { cookie: stolen })).status).toBe(404);
  });

  it.each([
    ["改行などの制御文字", "%00"],
    ["Latin-1 の外の文字", "%E3%81%82"],
    ["途中の改行", "a%0Ab"],
    ["長さの違う値", "short"],
  ])("ゲストの Cookie が不正な値（%s）なら、500 でなく 404 で断る", async (_name, value) => {
    const pot = await openPot();

    const response = await requestSocket(pot.potId, { cookie: `guest-${pot.potId}=${value}` });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
  });

  it("利用者が x-pot-user-id を付けても、そのユーザーとしては接続できない", async () => {
    const { cookie } = await signIn("github", { name: "Taro" });
    const opened = await post("/api/pots", settings, cookie);
    const { potId } = await opened.json<{ potId: string }>();
    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();

    const response = await exports.default.fetch(`${origin}/api/pots/${potId}/ws`, {
      headers: {
        Upgrade: "websocket",
        Origin: origin,
        "x-pot-user-id": user?.id ?? "",
        "cf-connecting-ip": crypto.randomUUID(),
      },
    });

    expect(user?.id).toBeTruthy();
    expect(response.status).toBe(404);
  });

  it("形式の違う鍋の ID は、404 で断る", async () => {
    expect((await requestSocket("not-a-pot-id")).status).toBe(404);
  });

  it("同じ IP から60秒に30回を超えると、429 で断る", async () => {
    const pot = await openPot();
    const ip = crypto.randomUUID();
    const statuses: number[] = [];

    for (let i = 0; i < 31; i++) {
      statuses.push((await requestSocket(pot.potId, { ip })).status);
    }

    expect(statuses.slice(0, 30).every((status) => status === 404)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe("状態の配信", () => {
  it("参加すると、接続中の全員に、それぞれの視点の状態が1秒以内に届く", async () => {
    const pot = await openPot();
    const first = await joinAsGuest(pot, "ゲスト花子");
    const host = await connect(pot.potId, { cookie: pot.cookie });
    const guest = await connect(pot.potId, { cookie: first.cookie });
    await host.next();
    await guest.next();

    const startedAt = Date.now();
    await joinAsGuest(pot, "ゲスト次郎");
    const hostView = await host.nextView();
    const guestView = await guest.nextView();

    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(hostView).toEqual(
      expect.objectContaining({ role: "host", inviteToken: pot.inviteToken }),
    );
    expect(hostView.members.map((member) => [member.nickname, member.isMe])).toEqual([
      ["奉行太郎", true],
      ["ゲスト花子", false],
      ["ゲスト次郎", false],
    ]);
    expect(guestView.role).toBe("member");
    expect(guestView.members.map((member) => [member.nickname, member.isMe])).toEqual([
      ["奉行太郎", false],
      ["ゲスト花子", true],
      ["ゲスト次郎", false],
    ]);
  });

  it("手札の枚数が変わると、接続中の全員に、枚数だけが届く", async () => {
    const pot = await openPot();
    const joined = await joinAsGuest(pot, "ゲスト花子");
    const host = await connect(pot.potId, { cookie: pot.cookie });
    const guest = await connect(pot.potId, { cookie: joined.cookie });
    await host.next();
    await guest.next();

    await addHands(pot.potId, "ゲスト花子", ["タイトルA", "タイトルB"]);

    for (const view of [await host.nextView(), await guest.nextView()]) {
      expect(view.members.map((member) => [member.nickname, member.handCount])).toEqual([
        ["奉行太郎", 0],
        ["ゲスト花子", 2],
      ]);
    }
  });

  it("refresh を送ると、自分向けの状態がもう一度届く", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    const first = await socket.next();

    socket.ws.send(JSON.stringify({ type: "refresh" }));

    expect(await socket.next()).toEqual(first);
  });

  it("refresh を続けて送っても、2秒の間に届いた分には、状態を返さない", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();

    for (let i = 0; i < 5; i++) {
      socket.ws.send(JSON.stringify({ type: "refresh" }));
    }

    expect(await socket.drain()).toHaveLength(1);
  });

  it("ping には、DO を起こさず pong を返す", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();

    socket.ws.send("ping");

    expect(await socket.nextText()).toBe("pong");
  });

  it("同じ参加者が複数の接続を持っても、すべてに同じ状態が届く", async () => {
    const pot = await openPot();
    const tabs = [
      await connect(pot.potId, { cookie: pot.cookie }),
      await connect(pot.potId, { cookie: pot.cookie }),
    ];
    for (const tab of tabs) {
      await tab.next();
    }

    await joinAsGuest(pot, "ゲスト花子");

    for (const tab of tabs) {
      expect((await tab.nextView()).members).toHaveLength(2);
    }
  });

  it("1人あたり8本を超えて接続すると、いちばん古い接続を閉じ、新しい接続は受け付ける", async () => {
    const pot = await openPot();
    const sockets = [];
    for (let i = 0; i < 8; i++) {
      sockets.push(await connect(pot.potId, { cookie: pot.cookie }));
    }

    const ninth = await connect(pot.potId, { cookie: pot.cookie });

    expect(await sockets[0]?.closeCode()).toBe(1008);
    expect((await ninth.nextView()).role).toBe("host");
  });

  it("接続数の上限は、ほかの参加者の接続を巻き込まない", async () => {
    const pot = await openPot();
    const joined = await joinAsGuest(pot, "ゲスト花子");
    const guest = await connect(pot.potId, { cookie: joined.cookie });
    await guest.next();
    for (let i = 0; i < 9; i++) {
      await connect(pot.potId, { cookie: pot.cookie });
    }

    await joinAsGuest(pot, "ゲスト次郎");

    expect((await guest.nextView()).members).toHaveLength(3);
  });

  it("クライアントが閉じた接続は、配信の対象から外れる", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();
    const count = () =>
      runInDurableObject(stubOf(pot.potId), (_instance, state) => state.getWebSockets().length);
    expect(await count()).toBe(1);

    socket.ws.close(1000);
    await vi.waitFor(async () => expect(await count()).toBe(0));
  });

  it("配信中に1つの接続が壊れていても、ほかの参加者へ届き、参加は成功する", async () => {
    const pot = await openPot();
    const host = await connect(pot.potId, { cookie: pot.cookie });
    await host.next();
    const broken = {
      deserializeAttachment: () => {
        throw new Error("broken");
      },
      close: () => {
        throw new Error("already closed");
      },
    } as unknown as WebSocket;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runInDurableObject(stubOf(pot.potId), (_instance, state) => {
      const real = state.getWebSockets();
      vi.spyOn(state, "getWebSockets").mockReturnValue([broken, ...real]);
    });

    const response = await post(`/api/pots/${pot.potId}/members`, {
      inviteToken: pot.inviteToken,
      nickname: "ゲスト花子",
    });

    expect(response.status).toBe(201);
    expect((await host.nextView()).members).toHaveLength(2);
  });

  it("待合のまま鍋が削除されたら、接続を閉じる", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();

    await runExpiredAlarm(stubOf(pot.potId));

    expect(await socket.closeCode()).toBe(1001);
  });

  it("削除された鍋には、接続できない", async () => {
    const pot = await openPot();
    await runExpiredAlarm(stubOf(pot.potId));

    expect((await requestSocket(pot.potId, { cookie: pot.cookie })).status).toBe(404);
  });
});

describe("受け取るメッセージの検証", () => {
  it.each([
    ["JSON でない本文", "not json", 1008],
    ["知らない種類", JSON.stringify({ type: "start" }), 1008],
    ["知らない項目がある", JSON.stringify({ type: "refresh", extra: 1 }), 1008],
    ["selecting に真偽値がない", JSON.stringify({ type: "selecting" }), 1008],
    ["selecting が文字列", JSON.stringify({ type: "selecting", selecting: "true" }), 1008],
    [
      "selecting に知らない項目がある",
      JSON.stringify({ type: "selecting", selecting: true, extra: 1 }),
      1008,
    ],
    ["配列", "[]", 1008],
    ["大きすぎる本文", JSON.stringify({ type: "refresh", pad: "a".repeat(300) }), 1009],
  ])("%sは、接続を閉じる", async (_name, text, code) => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();

    socket.ws.send(text);

    expect(await socket.closeCode()).toBe(code);
  });

  it("バイナリのメッセージは、接続を閉じる", async () => {
    const pot = await openPot();
    const socket = await connect(pot.potId, { cookie: pot.cookie });
    await socket.next();

    socket.ws.send(new Uint8Array([1, 2, 3]));

    expect(await socket.closeCode()).toBe(1008);
  });
});

describe("秘匿性", () => {
  it("手札の中身は、持ち主にも他の参加者にも届かず、枚数だけが届く", async () => {
    const pot = await openPot();
    const joined = await joinAsGuest(pot, "ゲスト花子");
    const host = await connect(pot.potId, { cookie: pot.cookie });
    const guest = await connect(pot.potId, { cookie: joined.cookie });
    const hostTexts = [await host.nextText()];
    const guestTexts = [await guest.nextText()];

    await addHands(pot.potId, "奉行太郎", ["奉行の秘密札"]);
    await addHands(pot.potId, "ゲスト花子", ["ゲストの秘密札", "ゲストの二枚目"]);
    for (let i = 0; i < 2; i++) {
      hostTexts.push(await host.nextText());
      guestTexts.push(await guest.nextText());
    }

    const secrets = ["秘密札", "二枚目", "の説明", "の理由"];
    for (const text of [...hostTexts, ...guestTexts]) {
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toContain("title");
      expect(text).not.toContain("description");
      expect(text).not.toContain("reason");
    }
    const last = JSON.parse(guestTexts.at(-1) ?? "{}") as PotServerMessage;
    expect(last.view.members.map((member) => member.handCount)).toEqual([1, 2]);
  });

  it("API で持ち込んだ手札の中身は、持ち主にも他の参加者にも WebSocket で届かず、枚数だけが届く", async () => {
    const pot = await openPot();
    const joined = await joinAsGuest(pot, "ゲスト花子");
    const host = await connect(pot.potId, { cookie: pot.cookie });
    const guest = await connect(pot.potId, { cookie: joined.cookie });
    const texts = [await host.nextText(), await guest.nextText()];

    const secretCard = { title: "秘密の題", description: "秘密の説明", reason: "秘密の理由" };
    const response = await post(
      `/api/pots/${pot.potId}/hand`,
      { cards: [secretCard] },
      joined.cookie,
    );
    texts.push(await host.nextText(), await guest.nextText());

    expect(response.status).toBe(201);
    for (const text of texts) {
      expect(text).not.toContain("秘密");
    }
    const last = JSON.parse(texts.at(-1) ?? "{}") as PotServerMessage;
    expect(last.view.members.map((member) => member.handCount)).toEqual([0, 1]);
  });

  it("API で手札を外すと、接続中の全員に、減った枚数だけが届く", async () => {
    const pot = await openPot();
    const joined = await joinAsGuest(pot, "ゲスト花子");
    const host = await connect(pot.potId, { cookie: pot.cookie });
    await host.next();
    const brought = await post(
      `/api/pots/${pot.potId}/hand`,
      { cards: [{ title: "外す札", description: "説明", reason: "理由" }] },
      joined.cookie,
    );
    const [handCard] = (await brought.json<{ hand: { id: string }[] }>()).hand;
    expect((await host.nextView()).members.map((member) => member.handCount)).toEqual([0, 1]);

    const removed = await exports.default.fetch(
      `${origin}/api/pots/${pot.potId}/hand/${handCard?.id}`,
      {
        method: "DELETE",
        headers: {
          Origin: origin,
          Cookie: joined.cookie,
          "cf-connecting-ip": crypto.randomUUID(),
        },
      },
    );

    expect(removed.status).toBe(204);
    expect((await host.nextView()).members.map((member) => member.handCount)).toEqual([0, 0]);
  });

  it("開始のあとに、全員の接続へ届くメッセージに、割り当ての中身が含まれない", async () => {
    const pot = await openPot();
    const guests = [
      await joinAsGuest(pot, "ゲスト花子"),
      await joinAsGuest(pot, "ゲスト次郎"),
      await joinAsGuest(pot, "ゲスト三郎"),
    ];
    for (const nickname of ["奉行太郎", "ゲスト花子", "ゲスト次郎", "ゲスト三郎"]) {
      await addHands(pot.potId, nickname, ["札1", "札2", "札3"]);
    }
    const sockets = await Promise.all(
      [pot.cookie, ...guests.map((guest) => guest.cookie)].map((cookie) =>
        connect(pot.potId, { cookie }),
      ),
    );
    await Promise.all(sockets.map((socket) => socket.drain()));

    const started = await post(`/api/pots/${pot.potId}/start`, undefined, pot.cookie);

    expect(started.status).toBe(204);
    const rows = (await runInDurableObject(stubOf(pot.potId), (_instance, state) =>
      state.storage.sql.exec("SELECT id, drawer_id, drawee_id FROM assignment").toArray(),
    )) as { id: string; drawer_id: string; drawee_id: string }[];
    expect(rows).toHaveLength(4);
    const secrets = rows.flatMap((row) => [row.id, row.drawer_id, row.drawee_id]);
    const lastViews: PotServerMessage["view"][] = [];
    for (const socket of sockets) {
      const texts = await socket.drain();
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) {
        for (const secret of secrets) {
          expect(text).not.toContain(secret);
        }
        expect(text).not.toMatch(/drawer|drawee|assignment/i);
      }
      lastViews.push((JSON.parse(texts.at(-1) ?? "{}") as PotServerMessage).view);
    }
    // 奉行を含めて比べるのは、席番号や名前の形で、特定の人のビューにだけ割り当てが混ざる回帰も検出するため
    const common = lastViews.map((view) => {
      const {
        role: _role,
        inviteToken: _inviteToken,
        drawnCards: _drawnCards,
        ...rest
      } = view as typeof view & { inviteToken?: string; drawnCards?: string };
      return { ...rest, members: view.members.map(({ isMe: _isMe, ...member }) => member) };
    });
    for (const view of common.slice(1)) {
      expect(view).toEqual(common[0]);
    }
    for (const view of lastViews) {
      expect(view).toMatchObject({ stage: "draw", round: { number: 1 } });
    }
  });

  it("奉行以外には、招待トークン、ユーザー ID、ダイジェストを送らない", async () => {
    const pot = await openPot();
    const { cookie } = await signIn("github", { name: "Taro" });
    await joinAsUser(pot, cookie);
    const guestJoined = await joinAsGuest(pot, "ゲスト花子");
    const user = await connect(pot.potId, { cookie });
    const guest = await connect(pot.potId, { cookie: guestJoined.cookie });
    const texts = [await user.nextText(), await guest.nextText()];

    await joinAsGuest(pot, "ゲスト次郎");
    texts.push(await user.nextText(), await guest.nextText());

    const guestToken = guestJoined.cookie.split("=")[1] ?? "";
    for (const text of texts) {
      expect(text).not.toContain(pot.inviteToken);
      expect(text).not.toContain("userId");
      expect(text).not.toContain("user_id");
      expect(text).not.toContain("digest");
      expect(text).not.toContain(guestToken);
      expect(text).not.toContain("drawnCards");
    }
  });
});
