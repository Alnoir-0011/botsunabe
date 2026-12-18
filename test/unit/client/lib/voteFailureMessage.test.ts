import { describe, expect, it } from "vitest";
import { tooManyRequestsMessage } from "@/client/lib/cardsApi.ts";
import { PotsApiError } from "@/client/lib/potsApi.ts";
import { voteFailureMessage } from "@/client/lib/voteFailureMessage.ts";

describe("味付けの投票の失敗の文言", () => {
  it("参加していないか鍋がない（404）は、読み込み直しを促す", () => {
    expect(voteFailureMessage(new PotsApiError(404))).toContain("ページを読み込み直してください");
  });

  it("投票済みか、いまは投票できない（409）ことを伝える", () => {
    expect(voteFailureMessage(new PotsApiError(409))).toBe(
      "すでに投票したか、いまは投票できません。",
    );
  });

  it("回数制限（429）は、操作が多すぎると伝える", () => {
    expect(voteFailureMessage(new PotsApiError(429))).toBe(tooManyRequestsMessage);
  });

  it.each([
    ["知らない状態", new PotsApiError(500)],
    ["通信の失敗", new TypeError("Failed to fetch")],
  ])("%s は、もう一度試すよう伝える", (_name, error) => {
    expect(voteFailureMessage(error)).toBe("うまくいきませんでした。もう一度お試しください。");
  });
});
