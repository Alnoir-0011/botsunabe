import { describe, expect, it } from "vitest";
import { type PotSettings, parsePotSettings } from "@/shared/pot-settings.ts";

const valid: PotSettings = { capacity: 4, rounds: 3, handSize: 3, drawnCards: "keep" };

describe("鍋の設定", () => {
  it("範囲内の設定を受け付け、設定の4項目だけを返す", () => {
    const parsed = parsePotSettings({ ...valid, extra: "x" } as PotSettings);

    expect(parsed).toEqual({ settings: valid });
  });

  it.each([2, 3, 4])("人数 %i を受け付ける", (capacity) => {
    expect(parsePotSettings({ ...valid, capacity })).toEqual({
      settings: { ...valid, capacity },
    });
  });

  it.each([0, 1, 5, 2.5, Number.NaN])("人数 %s を断る", (capacity) => {
    expect(parsePotSettings({ ...valid, capacity })).toEqual({
      errors: { capacity: "outOfRange" },
    });
  });

  it.each([0, 6, 1.5])("ラウンド数 %s を断る", (rounds) => {
    const parsed = parsePotSettings({ ...valid, rounds });

    expect(parsed).toEqual({ errors: { rounds: "outOfRange" } });
  });

  it("持ち込み枚数は、ラウンド数以上 7 以下にする", () => {
    expect(parsePotSettings({ ...valid, rounds: 5, handSize: 5 })).toHaveProperty("settings");
    expect(parsePotSettings({ ...valid, rounds: 5, handSize: 7 })).toHaveProperty("settings");
    expect(parsePotSettings({ ...valid, rounds: 5, handSize: 4 })).toEqual({
      errors: { handSize: "outOfRange" },
    });
    expect(parsePotSettings({ ...valid, rounds: 1, handSize: 8 })).toEqual({
      errors: { handSize: "outOfRange" },
    });
  });

  it("複数の項目が範囲外なら、すべて返す", () => {
    expect(parsePotSettings({ ...valid, capacity: 9, rounds: 9, handSize: 9 })).toEqual({
      errors: { capacity: "outOfRange", rounds: "outOfRange", handSize: "outOfRange" },
    });
  });
});

describe("鍋の設定（引かれた札の扱い）", () => {
  it.each(["keep", "remove"] as const)("%s を受け付ける", (drawnCards) => {
    expect(parsePotSettings({ ...valid, drawnCards })).toEqual({
      settings: { ...valid, drawnCards },
    });
  });

  it.each(["", "throw", "KEEP"])("知らない値 %j を断る", (drawnCards) => {
    const parsed = parsePotSettings({
      ...valid,
      drawnCards: drawnCards as PotSettings["drawnCards"],
    });

    expect(parsed).toEqual({ errors: { drawnCards: "outOfRange" } });
  });
});
