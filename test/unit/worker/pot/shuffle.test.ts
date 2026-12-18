import { describe, expect, it } from "vitest";
import { createRandomInt } from "@/worker/pot/random.ts";
import { shuffle } from "@/worker/pot/shuffle.ts";

describe("shuffle", () => {
  it("要素を増やしも減らしもせず、並べ替えるだけにする", () => {
    const items = ["a", "b", "c", "d"];

    const result = shuffle(
      items,
      createRandomInt(() => 7),
    );

    expect([...result].sort()).toEqual(items);
  });

  it("元の配列を変えない", () => {
    const items = ["a", "b", "c"];

    shuffle(items, () => 0);

    expect(items).toEqual(["a", "b", "c"]);
  });

  it("空と1要素は、そのまま返し、乱数を使わない", () => {
    const randomInt = () => {
      throw new Error("乱数は不要です");
    };

    expect(shuffle([], randomInt)).toEqual([]);
    expect(shuffle(["a"], randomInt)).toEqual(["a"]);
  });

  it("n 要素の並びは、n! 通りのどれもが、同じ回数で出る（全ての乱数の列を試す）", () => {
    const counts = new Map<string, number>();
    // 後ろから、(i + 1) 通りの乱数を使うので、全ての列を数え上げる
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 3; b++) {
        for (let c = 0; c < 2; c++) {
          const draws = [a, b, c];
          const result = shuffle(["a", "b", "c", "d"], () => draws.shift() ?? 0);
          counts.set(result.join(""), (counts.get(result.join("")) ?? 0) + 1);
        }
      }
    }

    expect(counts.size).toBe(24);
    expect(new Set(counts.values())).toEqual(new Set([1]));
  });
});
