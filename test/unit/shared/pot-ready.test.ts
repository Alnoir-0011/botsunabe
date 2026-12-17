import { describe, expect, it } from "vitest";
import { isReadyToStart } from "@/shared/pot-ready.ts";

describe("開始できる条件", () => {
  it("定員がそろい、全員が持ち込み枚数に達していれば、開始できる", () => {
    expect(isReadyToStart({ handCounts: [3, 3, 3], capacity: 3, handSize: 3 })).toBe(true);
  });

  it("持ち込み枚数を超えている人がいても、達していれば開始できる", () => {
    expect(isReadyToStart({ handCounts: [3, 4], capacity: 2, handSize: 3 })).toBe(true);
  });

  it("定員に満たなければ、全員の手札がそろっていても、開始できない", () => {
    expect(isReadyToStart({ handCounts: [3, 3], capacity: 3, handSize: 3 })).toBe(false);
  });

  it("持ち込み枚数に1人でも足りなければ、開始できない", () => {
    expect(isReadyToStart({ handCounts: [3, 2, 3], capacity: 3, handSize: 3 })).toBe(false);
  });

  it("参加者がいなければ、開始できない", () => {
    expect(isReadyToStart({ handCounts: [], capacity: 2, handSize: 1 })).toBe(false);
  });
});
