import { z } from "zod";

const titleMaxLength = 30;
const coreFeatureCount = 3;

// OpenAI へ渡す形には、長さや件数の制約を入れない。strict の Structured Outputs が受け付ける制約は限られ、
// 受け付けない制約があると、要求そのものが断られるため。制約は説明文で伝え、返ってきた値を dishSchema で検査し直す
const outputShape = {
  title: z.string().describe(`案の名前。${titleMaxLength}字以内`),
  tagline: z.string().describe("一行説明"),
  concept: z.string().describe("どんなアプリか。3〜5文"),
  card_usages: z.array(z.string()).describe("札ごとの使い方。札と同じ順で、1枚につき1〜2文"),
  core_features: z.array(z.string()).describe(`主な機能。${coreFeatureCount}つ`),
  yami_point: z.string().describe("この案でいちばん無茶なところ。一言"),
};

// $schema を除くのは、OpenAI の json_schema に渡す形が、スキーマ本体だけのため
const { $schema: _draft, ...schemaBody } = z.toJSONSchema(z.strictObject(outputShape), {
  io: "output",
});
export const dishJsonSchema = schemaBody;

const text = z.string().trim().min(1);

export const dishSchema = z.strictObject({
  // コードポイントで数えるのは、z.string().max() が UTF-16 の単位で数え、絵文字を2文字に数えるため
  title: text.refine((value) => Array.from(value).length <= titleMaxLength),
  tagline: text,
  concept: text,
  card_usages: z.array(text),
  // 重複を断るのは、同じ機能が並ぶ案は、機能が3つそろっていないため
  core_features: z
    .array(text)
    .length(coreFeatureCount)
    .refine((features) => new Set(features).size === features.length),
  yami_point: text,
});

export type DishOutput = z.infer<typeof dishSchema>;

// プレイヤーに見せる文。card_usages は保存するだけで見せないので含めない
export function publicDishTexts(dish: DishOutput): string[] {
  return [dish.title, dish.tagline, dish.concept, ...dish.core_features, dish.yami_point];
}

// card_usages も含めるのは、プレイヤーに見せなくても、保存して後で扱う文なので、確認の対象から外さないため
export function dishTexts(dish: DishOutput): string[] {
  return [
    dish.title,
    dish.tagline,
    dish.concept,
    ...dish.card_usages,
    ...dish.core_features,
    dish.yami_point,
  ];
}
