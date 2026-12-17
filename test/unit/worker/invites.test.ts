import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { runExpiredAlarm } from "@test/worker/expire-pot.ts";
import { origin } from "@test/worker/sign-in.ts";
import { describe, expect, it } from "vitest";
import { createInviteToken } from "@/worker/pot/tokens.ts";

const settings = { capacity: 3, rounds: 3, handSize: 3, drawnCards: "keep" } as const;

function getInvite(inviteToken: string, ip = crypto.randomUUID()) {
  return exports.default.fetch(`${origin}/api/invites/${inviteToken}`, {
    headers: { "cf-connecting-ip": ip },
  });
}

async function openPot(inviteToken?: string) {
  const token = inviteToken ?? (await createInviteToken());
  const stub = exports.Pot.getByName(token);
  await stub.open({
    inviteToken: token,
    settings,
    host: { kind: "guest", guestTokenDigest: `digest-${token}`, nickname: "奉行太郎" },
  });
  return { inviteToken: token, stub };
}

const join = (stub: Awaited<ReturnType<typeof openPot>>["stub"], inviteToken: string, n: number) =>
  stub.join({
    inviteToken,
    participant: {
      kind: "guest",
      guestTokenDigest: `digest-${n}-${inviteToken}`,
      nickname: `参加者${n}`,
    },
  });

describe("招待の取得", () => {
  it("鍋の ID と、奉行名・人数・参加できる状態を返す", async () => {
    const { inviteToken, stub } = await openPot();

    const response = await getInvite(inviteToken);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      potId: stub.id.toString(),
      hostName: "奉行太郎",
      capacity: 3,
      memberCount: 1,
      status: "open",
    });
  });

  it("参加者が増えると、人数が増える", async () => {
    const { inviteToken, stub } = await openPot();
    await join(stub, inviteToken, 1);

    const body = await (await getInvite(inviteToken)).json<{ memberCount: number }>();

    expect(body.memberCount).toBe(2);
  });

  it("定員に達したら、状態を full にする", async () => {
    const { inviteToken, stub } = await openPot();
    await join(stub, inviteToken, 1);
    await join(stub, inviteToken, 2);

    const body = await (await getInvite(inviteToken)).json<{ status: string }>();

    expect(body.status).toBe("full");
  });

  it.each(["playing", "finished"])("鍋が %s なら、状態を started にする", async (status) => {
    const { inviteToken, stub } = await openPot();
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = ?", status),
    );

    const body = await (await getInvite(inviteToken)).json<{ status: string }>();

    expect(body.status).toBe("started");
  });

  it("開始後は、満員でも started にする", async () => {
    const { inviteToken, stub } = await openPot();
    await join(stub, inviteToken, 1);
    await join(stub, inviteToken, 2);
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec("UPDATE pot SET status = 'playing'"),
    );

    const body = await (await getInvite(inviteToken)).json<{ status: string }>();

    expect(body.status).toBe("started");
  });

  it("署名が正しくても、開かれていない鍋の招待トークンは 404 を返す", async () => {
    const response = await getInvite(await createInviteToken());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
  });

  it.each([
    ["署名のないでたらめな33文字", () => Promise.resolve("n".repeat(33))],
    ["短すぎる", () => Promise.resolve("abc")],
    ["22文字（署名なし）", () => Promise.resolve("a".repeat(22))],
    ["使えない文字を含む", () => Promise.resolve(`${"a".repeat(32)}!`)],
    ["長すぎる", () => Promise.resolve("a".repeat(34))],
    [
      "署名を書き換えた",
      async () => {
        const token = await createInviteToken();
        return `${token.slice(0, 32)}${token.endsWith("A") ? "B" : "A"}`;
      },
    ],
  ])("%s トークンは 404 を返す", async (_name, makeToken) => {
    const response = await getInvite(await makeToken());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
  });

  it("DO の getInvite は、招待トークンが違えば null を返す", async () => {
    const { stub } = await openPot();

    expect(await stub.getInvite("x".repeat(33))).toBeNull();
  });

  it("期限切れで削除された鍋は 404 を返す", async () => {
    const { inviteToken, stub } = await openPot();
    await runExpiredAlarm(stub);

    expect((await getInvite(inviteToken)).status).toBe(404);
  });

  it("ダイジェストや、ほかの参加者の名前を含めない", async () => {
    const { inviteToken, stub } = await openPot();
    await join(stub, inviteToken, 1);

    const body = await (await getInvite(inviteToken)).text();

    expect(body).not.toContain("digest");
    expect(body).not.toContain("参加者1");
    expect(body).not.toContain(inviteToken);
  });

  it("GET と HEAD 以外のメソッドは、405 と Allow で断る", async () => {
    const { inviteToken } = await openPot();

    const response = await exports.default.fetch(`${origin}/api/invites/${inviteToken}`, {
      method: "POST",
      headers: { Origin: origin },
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
  });

  it("no-store を付けて返す", async () => {
    const { inviteToken } = await openPot();

    expect((await getInvite(inviteToken)).headers.get("Cache-Control")).toBe("no-store");
  });

  it("同じ IP から60秒に60回を超えると 429 を返す", async () => {
    const { inviteToken } = await openPot();
    const ip = crypto.randomUUID();
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      statuses.push((await getInvite(inviteToken, ip)).status);
    }

    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(200));
    expect(statuses[60]).toBe(429);
  });
});
