import {
  forbiddenCharacters,
  forbiddenCharactersExceptNewline,
  lengthOf,
  visibleCharacter,
} from "./text-characters.ts";

export const cardLimits = { title: 40, description: 140, reason: 140 } as const;

export type CardField = keyof typeof cardLimits;
export type CardInput = Record<CardField, string>;
export type CardError = "empty" | "forbidden" | "tooLong";
export type CardErrors = Partial<Record<CardField, CardError>>;

const multilineFields: ReadonlySet<CardField> = new Set(["description", "reason"]);

function parseField(field: CardField, input: string): { value: string } | { error: CardError } {
  const multiline = multilineFields.has(field);
  // 空行を1つにまとめるのは、改行だけで一覧の札が極端に縦長になるため。文字数は、まとめたあとで数える
  const value = (
    multiline ? input.replaceAll("\r\n", "\n").replace(/\n{3,}/g, "\n\n") : input
  ).trim();
  // コードポイントを数える前に断るのは、巨大な入力を配列にするとメモリを使い切るため。
  // UTF-16 では、1コードポイントは最大2単位
  if (value.length > cardLimits[field] * 2) {
    return { error: "tooLong" };
  }
  if (value.search(multiline ? forbiddenCharactersExceptNewline : forbiddenCharacters) >= 0) {
    return { error: "forbidden" };
  }
  if (!visibleCharacter.test(value)) {
    return { error: "empty" };
  }
  if (lengthOf(value) > cardLimits[field]) {
    return { error: "tooLong" };
  }
  return { value };
}

export function parseCard(input: CardInput): { card: CardInput } | { errors: CardErrors } {
  // input を展開しないのは、余分なキーが紛れても、返す札に残さないため
  const card: CardInput = { title: "", description: "", reason: "" };
  const errors: CardErrors = {};
  for (const field of Object.keys(cardLimits) as CardField[]) {
    const parsed = parseField(field, input[field]);
    if ("error" in parsed) {
      errors[field] = parsed.error;
    } else {
      card[field] = parsed.value;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { card };
}
