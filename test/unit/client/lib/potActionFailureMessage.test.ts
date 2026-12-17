import { describe, expect, it } from "vitest";
import { tooManyRequestsMessage } from "@/client/lib/cardsApi.ts";
import { potActionFailureMessage } from "@/client/lib/potActionFailureMessage.ts";
import { PotsApiError } from "@/client/lib/potsApi.ts";

describe("鍋の操作の失敗の文言", () => {
  it("奉行以外の操作（403）は、奉行だけができると伝える", () => {
    expect(potActionFailureMessage(new PotsApiError(403))).toBe(
      "この操作ができるのは奉行だけです。",
    );
  });

  it("参加していないか鍋がない（404）は、読み込み直しを促す", () => {
    expect(potActionFailureMessage(new PotsApiError(404))).toContain(
      "ページを読み込み直してください",
    );
  });

  it("手札がそろっていないか、すでに始まっている（409）ことを伝える", () => {
    expect(potActionFailureMessage(new PotsApiError(409))).toBe(
      "手札がそろっていないか、鍋がすでに始まっています。",
    );
  });

  it("回数制限（429）は、操作が多すぎると伝える", () => {
    expect(potActionFailureMessage(new PotsApiError(429))).toBe(tooManyRequestsMessage);
  });

  it.each([
    ["知らない状態", new PotsApiError(500)],
    ["通信の失敗", new TypeError("Failed to fetch")],
  ])("%sは、もう一度の操作を促す", (_name, error) => {
    expect(potActionFailureMessage(error)).toBe("うまくいきませんでした。もう一度お試しください。");
  });
});
