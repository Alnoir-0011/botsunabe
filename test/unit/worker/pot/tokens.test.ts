import { describe, expect, it } from "vitest";
import { createGuestToken, createInviteToken, digestGuestToken } from "@/worker/pot/tokens.ts";

describe("招待トークン", () => {
  it("URL にそのまま置ける22文字で、毎回違う", () => {
    const tokens = Array.from({ length: 100 }, createInviteToken);

    expect(tokens.every((token) => /^[A-Za-z0-9_-]{22}$/.test(token))).toBe(true);
    expect(new Set(tokens).size).toBe(100);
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
