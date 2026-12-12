export const maxUserNameLength = 20;

const fallbackUserName = "名無し";

// \p{Cf} から U+200C と U+200D だけを除くのは、ペルシア語などの語の区切りと、絵文字の連結に使われるため。
// 点字の空白とハングルの埋め草は、空白に見えるのに \p{Cf} でも空白でもないので、別に挙げる
const forbidden =
  /[\p{Cc}\p{Cs}\u2028\u2029\u115F\u1160\u2800\u3164\uFFA0[\p{Cf}--[\u200C\u200D]]]/gv;

const visible = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\p{M}]/u;

export type UserNameError = "empty" | "forbidden" | "tooLong";

// String の length で数えないのは、絵文字などが2文字になるため
const lengthOf = (text: string) => [...text].length;

export function parseUserName(input: string): { name: string } | { error: UserNameError } {
  const name = input.trim();
  // コードポイントを数える前に断るのは、巨大な入力を配列にするとメモリを使い切るため。
  // UTF-16 では、1コードポイントは最大2単位
  if (name.length > maxUserNameLength * 2) {
    return { error: "tooLong" };
  }
  if (name.search(forbidden) >= 0) {
    return { error: "forbidden" };
  }
  if (!visible.test(name)) {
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
  for (const { segment } of new Intl.Segmenter().segment(input.replace(forbidden, "").trim())) {
    if (lengthOf(name + segment) > maxUserNameLength) {
      break;
    }
    name += segment;
  }
  const parsed = parseUserName(name);
  return "name" in parsed ? parsed.name : fallbackUserName;
}
