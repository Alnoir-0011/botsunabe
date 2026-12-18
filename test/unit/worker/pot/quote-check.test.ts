import { describe, expect, it } from "vitest";
import { quoteMinLength, quotesCard } from "@/worker/pot/quote-check.ts";

const reason = "締切の三日前に取引先の仕様が全部ひっくり返ったので作り直す時間がなかった";
const card = { title: "出社日表明アプリ", description: "出社する日を共有する", reason };
const cards = [card];

describe("quotesCard", () => {
  it("札の文を15字以上そのまま含む出力を、写したとみなす", () => {
    expect(quotesCard([`この案は${reason}という話から始まる`], cards)).toBe(true);
  });

  it("一部だけの引用でも、連続して15字以上が一致すれば、写したとみなす", () => {
    expect(quotesCard(["取引先の仕様が全部ひっくり返ったので作り直す"], cards)).toBe(true);
  });

  it("句読点、空白、改行、全角半角の違いがあっても、写したとみなす", () => {
    expect(
      quotesCard(
        ["締切の三日前に、取引先の仕様が\n全部 ひっくり返ったので、作り直す時間が…"],
        cards,
      ),
    ).toBe(true);
    expect(
      quotesCard(
        [reason.replace("三日", "３日")],
        [{ ...card, reason: reason.replace("三日", "3日") }],
      ),
    ).toBe(true);
  });

  it("一致が14字までなら、写したとみなさない", () => {
    expect(quoteMinLength).toBe(15);
    expect(quotesCard(["取引先の仕様が全部ひっくり"], cards)).toBe(false);
  });

  it("関係のない出力は、写したとみなさない", () => {
    expect(quotesCard(["会議が長引くほど画面が暗くなるビデオ会議"], cards)).toBe(false);
  });

  it("15字に満たない札の文は、そのまま含まれていても、写したとみなさない", () => {
    expect(quotesCard(["出社日表明アプリ、出社する日を共有する"], cards)).toBe(false);
  });

  it("どの札の、どの項目でも調べる", () => {
    const other = { title: "短い", description: reason, reason: "短い理由" };
    expect(quotesCard([reason], [card, other])).toBe(true);
    expect(quotesCard([reason], [{ title: reason, description: "短い", reason: "短い理由" }])).toBe(
      true,
    );
  });

  it("出力が複数の文のときは、文をまたいだ一致をみなさない", () => {
    expect(quotesCard(["締切の三日前に取引先の仕", "様が全部ひっくり返った"], cards)).toBe(false);
  });
});
