import { describe, expect, it } from "vitest";
import { toReturnTo } from "@/client/lib/toReturnTo.ts";

describe("toReturnTo", () => {
  it.each([["/"], ["/settings"], ["/history/abc?x=1&y=%E3%81%82#top"], ["/settings?welcome=true"]])(
    "ログインの結果がない %s は、そのまま返す",
    (href) => {
      expect(toReturnTo(href)).toBe(href);
    },
  );

  it.each([
    ["/?login=success", "/"],
    ["/settings?error=access_denied", "/settings"],
    ["/settings?error=x&error_description=y&login=success", "/settings"],
    ["/settings?welcome=true&login=success", "/settings?welcome=true"],
    ["/history/abc?login=success&x=1#top", "/history/abc?x=1#top"],
    ["/a?%6Cogin=success&x=1", "/a?x=1"],
  ])("%s は、ログインの結果の検索パラメーターを除く", (href, expected) => {
    expect(toReturnTo(href)).toBe(expected);
  });

  it("残す検索パラメーターを、エンコードし直さない", () => {
    expect(toReturnTo("/a?q=%E3%81%82+b&login=success&r=%2F")).toBe("/a?q=%E3%81%82+b&r=%2F");
  });
});
