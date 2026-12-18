import { describe, expect, it } from "vitest";
import { createRandomInt } from "@/worker/pot/random.ts";
import { leadingSeasonings, tallySeasoning } from "@/worker/pot/tally.ts";

const noRandom = () => {
  throw new Error("乱数は不要です");
};

describe("leadingSeasonings", () => {
  it("最多得票の味付けだけを、味付けの定義順に返す", () => {
    expect(leadingSeasonings(["tool", "junkApp", "kids"])).toEqual(["junkApp", "kids", "tool"]);
  });

  it("最多でない味付けは、含めない", () => {
    expect(leadingSeasonings(["kids", "kids", "tool", "tool", "plain"])).toEqual(["kids", "tool"]);
  });

  it("1つだけが最多なら、その味付けだけを返す", () => {
    expect(leadingSeasonings(["kids", "tool", "kids"])).toEqual(["kids"]);
  });

  it("票がないと、空の候補を返さずに、例外にする", () => {
    expect(() => leadingSeasonings([])).toThrow(RangeError);
  });
});

describe("tallySeasoning", () => {
  it("最多得票の味付けに決まり、乱数を使わない", () => {
    expect(tallySeasoning(["kids", "tool", "kids"], noRandom)).toBe("kids");
  });

  it("1票だけでも、その味付けに決まる", () => {
    expect(tallySeasoning(["plain"], noRandom)).toBe("plain");
  });

  it("票がないと、決められない", () => {
    expect(() => tallySeasoning([], noRandom)).toThrow(RangeError);
  });

  it("同率1位なら、乱数が選んだ候補に決まる（全ての乱数の値を試す）", () => {
    const votes = ["tool", "junkApp", "kids"] as const;

    const winners = [0, 1, 2].map((index) => tallySeasoning(votes, () => index));

    expect(winners).toEqual(["junkApp", "kids", "tool"]);
  });

  it("同率1位の候補の数だけを、乱数の範囲として渡す", () => {
    const ranges: number[] = [];

    tallySeasoning(["tool", "kids"], (max) => {
      ranges.push(max);
      return 0;
    });

    expect(ranges).toEqual([2]);
  });

  it("乱数の端の値は捨てて引き直すので、候補の選ばれ方に偏りが出ない", () => {
    const rejected = 2 ** 32 - (2 ** 32 % 3);
    const draws = [rejected, 2];

    const winner = tallySeasoning(
      ["plain", "junkApp", "kids"],
      createRandomInt(() => draws.shift() ?? 0),
    );

    expect(winner).toBe("kids");
    expect(draws).toEqual([]);
  });
});
