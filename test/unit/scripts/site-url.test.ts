import { describe, expect, it } from "vitest";
import { parseSiteUrl } from "../../../scripts/site-url.ts";

describe("本番のオリジン（VITE_SITE_URL）の検査", () => {
  it("https のオリジンは、そのまま返す", () => {
    expect(parseSiteUrl("https://botsunabe.example.com")).toBe("https://botsunabe.example.com");
  });

  it("localhost だけは、http のオリジンを通す", () => {
    expect(parseSiteUrl("http://localhost:4174")).toBe("http://localhost:4174");
  });

  it.each([undefined, ""])("未設定（%j）は拒否する", (value) => {
    expect(() => parseSiteUrl(value)).toThrow("未設定");
  });

  it.each([
    ["末尾の / がある", "https://botsunabe.example.com/"],
    ["パスがある", "https://botsunabe.example.com/app"],
    ["検索パラメーターがある", "https://botsunabe.example.com?a=1"],
    ["URL でない", "botsunabe.example.com"],
  ])("オリジンだけでない値（%s）は拒否する", (_name, value) => {
    expect(() => parseSiteUrl(value)).toThrow("オリジンだけ");
  });

  it("localhost 以外の http は拒否する", () => {
    expect(() => parseSiteUrl("http://botsunabe.example.com")).toThrow("https");
  });
});
