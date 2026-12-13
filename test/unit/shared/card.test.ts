import { describe, expect, it } from "vitest";
import { type CardInput, parseCard } from "@/shared/card.ts";

const valid: CardInput = { title: "没鍋", description: "没ネタを煮込む", reason: "時間がなかった" };

describe("札の検証", () => {
  it("前後の空白を除いた札にする", () => {
    expect(parseCard({ title: "　没鍋 ", description: " 説明\n", reason: "\t理由" })).toEqual({
      card: { title: "没鍋", description: "説明", reason: "理由" },
    });
  });

  it.each([
    ["タイトル40字", { ...valid, title: "あ".repeat(40) }],
    ["説明140字", { ...valid, description: "あ".repeat(140) }],
    ["理由140字", { ...valid, reason: "あ".repeat(140) }],
    ["UTF-16 では2単位になる文字が40字", { ...valid, title: "🍲".repeat(40) }],
  ])("%sは使える", (_case, input) => {
    expect(parseCard(input)).toEqual({ card: input });
  });

  it.each([
    ["title", "あ".repeat(41)],
    ["description", "あ".repeat(141)],
    ["reason", "あ".repeat(141)],
    ["title", "🍲".repeat(41)],
    ["description", "あ".repeat(100_000)],
  ])("%s が長すぎると tooLong", (field, value) => {
    expect(parseCard({ ...valid, [field]: value })).toEqual({ errors: { [field]: "tooLong" } });
  });

  it.each(["title", "description", "reason"])("%s が空白だけだと empty", (field) => {
    expect(parseCard({ ...valid, [field]: " \n　" })).toEqual({ errors: { [field]: "empty" } });
  });

  it("タイトルの改行は forbidden", () => {
    expect(parseCard({ ...valid, title: "a\nb" })).toEqual({ errors: { title: "forbidden" } });
  });

  it("説明と理由の改行は使え、CRLF は LF にそろえる", () => {
    expect(parseCard({ ...valid, description: "a\r\nb", reason: "c\nd" })).toEqual({
      card: { ...valid, description: "a\nb", reason: "c\nd" },
    });
  });

  it.each([
    ["説明の単独の CR", "description", "a\rb"],
    ["理由の NUL", "reason", "a\u0000b"],
    ["説明の向きを変える制御文字", "description", "a\u202Eb"],
    ["タイトルのタブ", "title", "a\tb"],
  ])("%sは forbidden", (_case, field, value) => {
    expect(parseCard({ ...valid, [field]: value })).toEqual({ errors: { [field]: "forbidden" } });
  });

  it("複数の項目の誤りを、まとめて返す", () => {
    expect(parseCard({ title: "", description: "あ".repeat(141), reason: "ok" })).toEqual({
      errors: { title: "empty", description: "tooLong" },
    });
  });

  it("説明と理由の連続する空行は、1つの空行にまとめる", () => {
    expect(parseCard({ ...valid, description: "a\n\n\n\nb", reason: "c\r\n\r\n\r\nd" })).toEqual({
      card: { ...valid, description: "a\n\nb", reason: "c\n\nd" },
    });
  });

  it("改行だけの長い入力も、まとめたあとの文字数で数える", () => {
    const input = { ...valid, description: `${"a\n".repeat(60)}b` };

    expect(parseCard(input)).toEqual({ card: input });
  });

  it("余分なキーは、返す札に残さない", () => {
    const input = { ...valid, ownerId: "x" } as CardInput;

    expect(parseCard(input)).toEqual({ card: valid });
  });

  it("HTML はそのまま通す", () => {
    const input = { ...valid, description: "<script>alert(1)</script>" };

    expect(parseCard(input)).toEqual({ card: input });
  });
});
