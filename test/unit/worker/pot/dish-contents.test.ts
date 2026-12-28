import { describe, expect, it } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";

describe("一品の本文の組み立て", () => {
  it.each(["\n", "\r\n", "\r"])("改行 %j は、前後をつなげず、改行として残す", (newline) => {
    const contents = buildDishContents({
      concept: `1行目${newline}2行目`,
      coreFeatures: ["a", "b", "c"],
      yamiPoint: "闇",
    });

    expect(contents).toContain("1行目\\\n2行目");
  });
});
