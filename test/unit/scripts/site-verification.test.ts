import { describe, expect, it } from "vitest";
import { parseSiteVerification } from "../../../scripts/site-verification.ts";

const code = "abcDEF0123456789_-abcDEF0123456789_-XYZ";

describe("Search Console の確認コード", () => {
  it.each([undefined, ""])("%j なら、空を返す（Search Console を使わない公開）", (value) => {
    expect(parseSiteVerification(value)).toBe("");
  });

  it("英数字と - _ だけの確認コードを、そのまま返す", () => {
    expect(parseSiteVerification(code)).toBe(code);
  });

  it.each([
    ["meta の属性を閉じる引用符を含む値", `${code}"><script>`],
    ["前後に空白がある値", ` ${code} `],
    ["短すぎる値", "abc"],
    ["meta タグ全体", `<meta name="google-site-verification" content="${code}" />`],
  ])("確認コードの形でない（%s）なら、値を含めずに拒否する", (_name, value) => {
    expect(() => parseSiteVerification(value)).toThrow("VITE_GOOGLE_SITE_VERIFICATION");
    expect(() => parseSiteVerification(value)).not.toThrow(code);
  });
});
