// \p{Cf} から U+200C と U+200D だけを除くのは、ペルシア語などの語の区切りと、絵文字の連結に使われるため。
// 点字の空白とハングルの埋め草は、空白に見えるのに \p{Cf} でも空白でもないので、別に挙げる
// g を付けるのは、sanitizeUserName が replace で全部を取り除くため。
// lastIndex を持つので、.test() には使わない（.search と .replace だけ）
export const forbiddenCharacters =
  /[\p{Cc}\p{Cs}\u2028\u2029\u115F\u1160\u2800\u3164\uFFA0[\p{Cf}--[\u200C\u200D]]]/gv;

// 改行（LF）だけを許すのは、札の説明と理由が複数行になりうるため。
// CR は \p{Cc} に含まれるので、呼ぶ側で CRLF を LF にそろえてから使う。
// 文字の集まりを文字列から組み立てないのは、workerd で構文エラーになるため
export const forbiddenCharactersExceptNewline =
  /[[\p{Cc}--[\n]]\p{Cs}\u2028\u2029\u115F\u1160\u2800\u3164\uFFA0[\p{Cf}--[\u200C\u200D]]]/gv;

export const visibleCharacter = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\p{M}]/u;

// String の length で数えないのは、絵文字などが2文字になるため
export const lengthOf = (text: string) => [...text].length;
