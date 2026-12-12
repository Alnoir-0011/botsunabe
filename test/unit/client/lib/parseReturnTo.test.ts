import { describe, expect, it } from "vitest";
import { parseReturnTo } from "@/client/lib/parseReturnTo.ts";

describe("parseReturnTo", () => {
  it.each([["/"], ["/settings"], ["/history/abc"], ["/pots/new"]])(
    "通常のパス %s は、そのまま返す",
    (path) => {
      expect(parseReturnTo(path)).toBe(path);
    },
  );

  it("検索パラメーターとハッシュが付いたパスは、そのまま返す", () => {
    const path = "/history/abc?x=1&y=%E3%81%82#top";

    expect(parseReturnTo(path)).toBe(path);
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["数値", 1],
    ["真偽値", true],
    ["オブジェクト", { path: "/settings" }],
    ["配列", ["/settings"]],
  ])("文字列でない値（%s）は、例外を投げずに / にする", (_label, value) => {
    expect(parseReturnTo(value)).toBe("/");
  });

  it("空文字は、/ にする", () => {
    expect(parseReturnTo("")).toBe("/");
  });

  it.each([["https://evil.example"], ["evil"], ["javascript:alert(1)"]])(
    "/ で始まらない値 %s は、/ にする",
    (value) => {
      expect(parseReturnTo(value)).toBe("/");
    },
  );

  it.each([["//evil.example"], ["/\\evil.example"]])(
    "別のオリジンへ移れる値 %s は、/ にする",
    (value) => {
      expect(parseReturnTo(value)).toBe("/");
    },
  );

  it.each([["/login"], ["/login?returnTo=%2F"], ["/login#x"], ["/login/"]])(
    "ログイン画面自身 %s は、/ にする",
    (value) => {
      expect(parseReturnTo(value)).toBe("/");
    },
  );

  it("/login で始まるだけの別のパス /loginx は、そのまま返す", () => {
    expect(parseReturnTo("/loginx")).toBe("/loginx");
  });

  it.each([["/api"], ["/api/"], ["/api/auth/get-session"]])(
    "API の経路 %s は、/ にする",
    (value) => {
      expect(parseReturnTo(value)).toBe("/");
    },
  );

  it("/api で始まるだけの別のパス /apix は、そのまま返す", () => {
    expect(parseReturnTo("/apix")).toBe("/apix");
  });

  it.each([
    ["改行", "/a\nb"],
    ["タブ", "/a\tb"],
  ])("%s を含む値は、/ にする", (_label, value) => {
    expect(parseReturnTo(value)).toBe("/");
  });
  it.each([
    ["ドットセグメントで /api へ戻る", "/x/../api/auth/get-session"],
    ["エンコードされたドットセグメントで /api へ戻る", "/%2e%2e/api/health"],
    ["カレントディレクトリを示す . で /api に着く", "/./api/health"],
    ["ドットセグメントで /login へ戻る", "/x/../login"],
    ["大文字の /LOGIN", "/LOGIN"],
    ["大文字の /API/x", "/API/x"],
    ["クエリ付きの /api", "/api?x=1"],
    ["ハッシュ付きの /api", "/api#x"],
  ])("%s値は、/ にする", (_label, value) => {
    expect(parseReturnTo(value)).toBe("/");
  });

  it.each([
    ["パスの途中のバックスラッシュ", "/a\\b"],
    ["C1 制御文字", "/a\u0085b"],
    ["エンコードされたスラッシュ", "/a%2Fb"],
    ["エンコードされたバックスラッシュ", "/a%5Cb"],
  ])("better-auth が拒否する %s を含む値は、/ にする", (_label, value) => {
    expect(parseReturnTo(value)).toBe("/");
  });

  it("エンコード済みの日本語のパスは、そのまま返す", () => {
    const path = "/history/%E3%81%82?x=1";

    expect(parseReturnTo(path)).toBe(path);
  });
});
