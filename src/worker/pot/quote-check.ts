import type { SimmerCard } from "./simmer-prompt.ts";

// 偶然の一致で、正しい一品を断らないための長さ。この長さの一致は、言い換えずに写したとみなす
export const quoteMinLength = 15;

// 空白、記号、全角半角の違いを除くのは、モデルが句読点や空白だけを変えて写しても、見つけるため
function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

// 札の文の指示に従って、他人の札の原文が一品に写ると、引かれた札の中身を誰にも返さないルールを破る。
// プロンプトの指示だけでは防げないので、生成のあとに、出力側でも確かめる
export function quotesCard(outputs: readonly string[], cards: readonly SimmerCard[]): boolean {
  const output = outputs.map(normalize).join("\n");
  return cards.some((card) =>
    [card.title, card.description, card.reason].some((text) => {
      const characters = Array.from(normalize(text));
      for (let start = 0; start + quoteMinLength <= characters.length; start++) {
        if (output.includes(characters.slice(start, start + quoteMinLength).join(""))) {
          return true;
        }
      }
      return false;
    }),
  );
}
