import { describe, expect, it } from "vitest";
import { formatClosedAt, formatClosedDate } from "@/client/lib/formatClosedAt.ts";

// ローカル時間で組むのは、表示がブラウザのローカル時間で、実行する環境のタイムゾーンに左右されないようにするため
const at = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 12).getTime();
const now = new Date(2026, 11, 19, 12);

describe("formatClosedAt（S-09 の行の日付）", () => {
  it("今年の鍋は、年を省いて、曜日を付ける", () => {
    expect(formatClosedAt(at(2026, 12, 10), now)).toBe("12月10日（木）");
    expect(formatClosedAt(at(2026, 11, 28), now)).toBe("11月28日（土）");
  });

  it("月と日は、0 埋めしない", () => {
    expect(formatClosedAt(at(2026, 1, 5), now)).toBe("1月5日（月）");
  });

  it("去年以前の鍋は、同じ月日を見分けるため、年を付ける", () => {
    expect(formatClosedAt(at(2025, 12, 10), now)).toBe("2025年12月10日（水）");
  });
});

describe("formatClosedDate（S-10 の見出しの日付）", () => {
  it("今年の鍋は、曜日と年を付けない", () => {
    expect(formatClosedDate(at(2026, 12, 10), now)).toBe("12月10日");
  });

  it("去年以前の鍋は、年を付ける", () => {
    expect(formatClosedDate(at(2025, 12, 10), now)).toBe("2025年12月10日");
  });
});
