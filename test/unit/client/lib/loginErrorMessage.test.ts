import { describe, expect, it } from "vitest";
import { toLoginErrorMessage } from "@/client/lib/loginErrorMessage.ts";

const genericMessage = "ログインできませんでした。もう一度お試しください。";
const notLinkedMessage =
  "このメールアドレスは、別の方法で登録されています。前回と同じ方法でログインしてください。";

describe("ログイン失敗のメッセージ", () => {
  it("同じメールが別の方法で登録されているときは、前回の方法を促す", () => {
    expect(toLoginErrorMessage("account_not_linked")).toBe(notLinkedMessage);
  });

  it.each([["state_mismatch"], ["unable_to_link_account"], ["access_denied"], [""]])(
    "%s など、それ以外のコードは、もう一度の試しを促す",
    (code) => {
      expect(toLoginErrorMessage(code)).toBe(genericMessage);
    },
  );

  it("コードがなくても、もう一度の試しを促す", () => {
    expect(toLoginErrorMessage(undefined)).toBe(genericMessage);
  });

  it.each([
    ["account_not_linked"],
    ["state_mismatch"],
    ["<script>alert(1)</script>"],
    ["https://example.com/?token=secret"],
  ])("%s を渡しても、コードや URL の文字列は含めない", (code) => {
    expect(toLoginErrorMessage(code)).not.toContain(code);
  });
});
