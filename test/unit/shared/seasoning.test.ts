import { describe, expect, it } from "vitest";
import { isSeasoningId, seasoningIds, seasoningLabels } from "@/shared/seasoning.ts";

describe("味付け", () => {
  it("6種類ある", () => {
    expect([...seasoningIds]).toEqual(["plain", "junkApp", "soloDev", "kids", "miniGame", "tool"]);
  });

  it("どの味付けにも、空でない表示名がある", () => {
    for (const id of seasoningIds) {
      expect(seasoningLabels[id].trim()).not.toBe("");
    }
  });

  it("素焼きの表示名は、味付けなしだと分かる", () => {
    expect(seasoningLabels.plain).toContain("味付けなし");
  });

  it.each([...seasoningIds])("%s は、味付けの ID として受け付ける", (id) => {
    expect(isSeasoningId(id)).toBe(true);
  });

  it.each(["", "dashi", "Plain", "toString"])("%s は、味付けの ID として受け付けない", (value) => {
    expect(isSeasoningId(value)).toBe(false);
  });
});
