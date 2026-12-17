import { describe, expect, it } from "vitest";
import {
  createGuestToken,
  createInviteToken,
  digestGuestToken,
  isSignedInviteToken,
} from "@/worker/pot/tokens.ts";

describe("招待トークン", () => {
  it("URL にそのまま置ける33文字（乱数22文字と署名11文字）で、毎回違う", async () => {
    const tokens = await Promise.all(Array.from({ length: 100 }, createInviteToken));

    expect(tokens.every((token) => /^[A-Za-z0-9_-]{33}$/.test(token))).toBe(true);
    expect(new Set(tokens).size).toBe(100);
  });

  it("発行したトークンは、署名の検証を通る", async () => {
    expect(await isSignedInviteToken(await createInviteToken())).toBe(true);
  });

  it.each([
    // 元の先頭と同じ文字に置き換えない。先頭が A のトークン（約 1/64）で、何も書き換えないことになるため
    [
      "乱数を書き換えた",
      (token: string) => `${token.startsWith("A") ? "B" : "A"}${token.slice(1)}`,
    ],
    [
      "署名を書き換えた",
      (token: string) => `${token.slice(0, 32)}${token.endsWith("A") ? "B" : "A"}`,
    ],
    ["署名を削った", (token: string) => token.slice(0, 22)],
    ["署名を足した", (token: string) => `${token}A`],
    ["使えない文字を含む", (token: string) => `${token.slice(0, 32)}!`],
  ])("%s トークンは、署名の検証を通らない", async (_name, tamper) => {
    expect(await isSignedInviteToken(tamper(await createInviteToken()))).toBe(false);
  });

  it("でたらめな33文字は、署名の検証を通らない", async () => {
    expect(await isSignedInviteToken("n".repeat(33))).toBe(false);
  });
});

describe("ゲストトークン", () => {
  it("Cookie にそのまま置ける43文字で、毎回違う", () => {
    const tokens = Array.from({ length: 100 }, createGuestToken);

    expect(tokens.every((token) => /^[A-Za-z0-9_-]{43}$/.test(token))).toBe(true);
    expect(new Set(tokens).size).toBe(100);
  });

  it("ダイジェストは、同じトークンなら同じ、違えば違う64桁の16進数になる", async () => {
    const first = await digestGuestToken("token-a");

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await digestGuestToken("token-a")).toBe(first);
    expect(await digestGuestToken("token-b")).not.toBe(first);
  });

  it("ダイジェストは、SHA-256 の既知の値と一致する", async () => {
    expect(await digestGuestToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
