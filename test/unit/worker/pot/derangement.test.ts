import { describe, expect, it } from "vitest";
import { pickDerangement } from "@/worker/pot/derangement.ts";

function countDerangements(size: number): number {
  let requested = 0;
  pickDerangement(size, (max) => {
    requested = max;
    return 0;
  });
  return requested;
}

function allDerangements(size: number): number[][] {
  return Array.from({ length: countDerangements(size) }, (_, index) =>
    pickDerangement(size, () => index),
  );
}

describe("pickDerangement", () => {
  it.each([
    [2, 1],
    [3, 2],
    [4, 9],
  ])("%i人のとき、自分を含まない並べ替えは %i 通りで、そのすべてから選ぶ", (size, count) => {
    expect(countDerangements(size)).toBe(count);
  });

  it.each([2, 3, 4])(
    "%i人のとき、乱数の値ごとに別の並べ替えを返す（どれも同じ確率で選ばれる）",
    (size) => {
      const keys = allDerangements(size).map((derangement) => derangement.join(","));

      expect(new Set(keys).size).toBe(keys.length);
    },
  );

  it.each([2, 3, 4])(
    "%i人のとき、どの並べ替えも、自分を含まず、全員がちょうど1回ずつ引かれる",
    (size) => {
      const everyone = Array.from({ length: size }, (_, index) => index);

      for (const derangement of allDerangements(size)) {
        expect(derangement.every((drawee, drawer) => drawee !== drawer)).toBe(true);
        expect([...derangement].sort()).toEqual(everyone);
      }
    },
  );

  it("2人のときは、互いの手札から引く（交換になる）", () => {
    expect(pickDerangement(2, () => 0)).toEqual([1, 0]);
  });

  it("人数が2人未満なら、並べ替えを作れないので例外にする", () => {
    expect(() => pickDerangement(1, () => 0)).toThrow(RangeError);
  });

  it("乱数が範囲外の値を返したら、例外にする", () => {
    expect(() => pickDerangement(3, () => 99)).toThrow(RangeError);
  });
});
