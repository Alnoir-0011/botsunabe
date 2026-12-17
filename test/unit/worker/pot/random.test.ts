import { describe, expect, it } from "vitest";
import { createRandomInt, randomInt } from "@/worker/pot/random.ts";

describe("createRandomInt", () => {
  it("乱数の値を、範囲の大きさで割った余りにする", () => {
    expect(createRandomInt(() => 10)(9)).toBe(1);
  });

  it("割り切れない範囲で、偏りが出る端の値を捨てて、引き直す", () => {
    const values = [2 ** 32 - 1, 2 ** 32 - 4, 5];
    const next = () => values.shift() ?? 0;

    expect(createRandomInt(next)(9)).toBe(5);
    expect(values).toEqual([]);
  });

  it("捨てる端の、すぐ下の値は使う", () => {
    expect(createRandomInt(() => 2 ** 32 - 5)(9)).toBe((2 ** 32 - 5) % 9);
  });

  it.each([0, -1, 1.5, 2 ** 32 + 1])("範囲の大きさが %s なら、例外にする", (max) => {
    expect(() => createRandomInt(() => 0)(max)).toThrow(RangeError);
  });
});

describe("randomInt", () => {
  it("0 以上、範囲の大きさ未満の整数を返す", () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const value = randomInt(9);

      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(9);
    }
  });
});
