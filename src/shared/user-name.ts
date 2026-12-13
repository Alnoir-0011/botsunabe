import { forbiddenCharacters, lengthOf, visibleCharacter } from "./text-characters.ts";

export const maxUserNameLength = 20;

const fallbackUserName = "名無し";

export type UserNameError = "empty" | "forbidden" | "tooLong";

export function parseUserName(input: string): { name: string } | { error: UserNameError } {
  const name = input.trim();
  // コードポイントを数える前に断るのは、巨大な入力を配列にするとメモリを使い切るため。
  // UTF-16 では、1コードポイントは最大2単位
  if (name.length > maxUserNameLength * 2) {
    return { error: "tooLong" };
  }
  if (name.search(forbiddenCharacters) >= 0) {
    return { error: "forbidden" };
  }
  if (!visibleCharacter.test(name)) {
    return { error: "empty" };
  }
  if (lengthOf(name) > maxUserNameLength) {
    return { error: "tooLong" };
  }
  return { name };
}

export function sanitizeUserName(input: string): string {
  let name = "";
  // コードポイントで切らないのは、合成された絵文字が途中で分かれて別の絵文字になるため
  for (const { segment } of new Intl.Segmenter().segment(
    input.replace(forbiddenCharacters, "").trim(),
  )) {
    if (lengthOf(name + segment) > maxUserNameLength) {
      break;
    }
    name += segment;
  }
  const parsed = parseUserName(name);
  return "name" in parsed ? parsed.name : fallbackUserName;
}
