import { describe, expect, it } from "vitest";
import { seasoningIds } from "@/shared/seasoning.ts";
import { seasoningInstructions } from "@/worker/pot/seasoning-instructions.ts";

describe("味付けの AI への指示文", () => {
  it("どの味付けにも、空でない指示文がある", () => {
    for (const id of seasoningIds) {
      expect(seasoningInstructions[id].trim()).not.toBe("");
    }
  });

  it("味付けの ID にない指示文は持たない", () => {
    expect(Object.keys(seasoningInstructions).sort()).toEqual([...seasoningIds].sort());
  });
});
