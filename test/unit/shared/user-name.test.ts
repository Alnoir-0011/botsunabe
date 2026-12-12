import { describe, expect, it, vi } from "vitest";
import { parseUserName, sanitizeUserName } from "@/shared/user-name.ts";

const family = "👨‍👩‍👧‍👦";

describe("表示名の検証", () => {
  it("前後の空白（全角を含む）を除いた名前にする", () => {
    expect(parseUserName("　 Taro \t")).toEqual({ name: "Taro" });
  });

  it.each([
    ["1文字", "a"],
    ["20文字", "あ".repeat(20)],
    ["UTF-16 では2単位になる文字が20文字", "🍲".repeat(20)],
    ["合成された絵文字", family],
    ["間の空白", "没鍋 太郎"],
    ["絵文字をつなぐ文字を含む名前", "a\u200Db"],
    ["ペルシア語の単語をつなぐ文字を含む名前", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"],
  ])("%sは使える", (_case, name) => {
    expect(parseUserName(name)).toEqual({ name });
  });

  it.each([
    ["空文字", ""],
    ["空白だけ", " 　 "],
    ["絵文字をつなぐ文字だけ", "\u200D"],
    ["単語をつなぐ文字だけ", "\u200C"],
    ["結合文字だけ", "\u0301"],
  ])("%sは、空として拒否する", (_case, name) => {
    expect(parseUserName(name)).toEqual({ error: "empty" });
  });

  it.each([
    ["改行", "Taro\nYamada"],
    ["タブ", "Taro\tYamada"],
    ["NUL", "Ta\u0000ro"],
    ["行区切り", "Ta\u2028ro"],
    ["右から左へ上書きする制御文字", "Ta\u202Ero"],
    ["向きを分離する制御文字", "Ta\u2067ro"],
    ["向きの目印", "Ta\u200Fro"],
    ["対になっていないサロゲート", "Ta\uD800ro"],
    ["ゼロ幅の空白", "Ta\u200Bro"],
    ["ゼロ幅の空白だけ", "\u200B\u200B"],
    ["名前の途中のバイト順マーク", "Ta\uFEFFro"],
    ["ソフトハイフン", "Ta\u00ADro"],
    ["単語の結合を禁じる文字", "Ta\u2060ro"],
    ["ルビの制御文字", "Ta\uFFF9ro"],
    ["見えないタグ文字", `Ta${String.fromCodePoint(0xe0067)}ro`],
    ["ハングルの埋め草", "Ta\u3164ro"],
    ["ハングルの埋め草だけ", "\u3164"],
    ["点字の空白", "Ta\u2800ro"],
    ["点字の空白だけ", "\u2800"],
  ])("%sを含む名前は拒否する", (_case, name) => {
    expect(parseUserName(name)).toEqual({ error: "forbidden" });
  });

  it("21文字は拒否する", () => {
    expect(parseUserName("あ".repeat(21))).toEqual({ error: "tooLong" });
  });

  it("巨大な入力も、長すぎるとして拒否する", () => {
    expect(parseUserName("a".repeat(1_000_000))).toEqual({ error: "tooLong" });
  });

  it("巨大な入力は、文字ごとに分解せずに拒否する", () => {
    const iterate = vi.spyOn(String.prototype, Symbol.iterator);

    parseUserName("a".repeat(1_000_000));

    expect(iterate).not.toHaveBeenCalled();
    iterate.mockRestore();
  });
});

describe("ログインで受け取った名前を整える", () => {
  it("制約に合う名前は変えない", () => {
    expect(sanitizeUserName("Taro Yamada")).toBe("Taro Yamada");
  });

  it("使えない文字と前後の空白を除く", () => {
    expect(sanitizeUserName(" Ta\u202Ero\nYamada ")).toBe("TaroYamada");
  });

  it("見えない文字を除く", () => {
    expect(sanitizeUserName("Ta\u200Bro\u3164")).toBe("Taro");
  });

  it("20文字に切り詰める", () => {
    expect(sanitizeUserName("a".repeat(39))).toBe("a".repeat(20));
  });

  it("合成された絵文字の途中では切らない", () => {
    expect(sanitizeUserName(`${"a".repeat(18)}${family}`)).toBe("a".repeat(18));
  });

  it("切り詰めた結果の末尾の空白は残さない", () => {
    expect(sanitizeUserName(`${"a".repeat(19)} b`)).toBe("a".repeat(19));
  });

  it.each([
    ["空", ""],
    ["見えない文字だけ", "\u200B"],
    ["1文字で上限を超える", `a${"\u0301".repeat(30)}`],
  ])("%sなら「名無し」にする", (_case, name) => {
    expect(sanitizeUserName(name)).toBe("名無し");
  });
});
