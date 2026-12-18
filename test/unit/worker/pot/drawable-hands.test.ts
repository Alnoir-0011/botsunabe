import { describe, expect, it } from "vitest";
import { selectDrawableHandIds } from "@/worker/pot/drawable-hands.ts";

const handIds = ["h1", "h2", "h3"];

describe("selectDrawableHandIds", () => {
  it("「残す」の鍋では、引かれた手札も、また引ける", () => {
    expect(
      selectDrawableHandIds({ drawnCards: "keep", handIds, drawnHandIds: new Set(["h2"]) }),
    ).toEqual(["h1", "h2", "h3"]);
  });

  it("「消す」の鍋では、一度引かれた手札を除く", () => {
    expect(
      selectDrawableHandIds({ drawnCards: "remove", handIds, drawnHandIds: new Set(["h2"]) }),
    ).toEqual(["h1", "h3"]);
  });

  it("「消す」の鍋でも、まだ引かれていなければ、全部の手札を並べる", () => {
    expect(
      selectDrawableHandIds({ drawnCards: "remove", handIds, drawnHandIds: new Set() }),
    ).toEqual(["h1", "h2", "h3"]);
  });

  it("手札の並びの順を保つ（並べ替えは呼び出し側の役目）", () => {
    expect(
      selectDrawableHandIds({
        drawnCards: "remove",
        handIds: ["z", "a", "m"],
        drawnHandIds: new Set(),
      }),
    ).toEqual(["z", "a", "m"]);
  });
});
