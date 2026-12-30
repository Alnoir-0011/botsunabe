import OpenAI from "openai";
import type { SeasoningId } from "../../shared/seasoning.ts";
import {
  type DishOutput,
  dishJsonSchema,
  dishSchema,
  dishTexts,
  publicDishTexts,
} from "./dish-schema.ts";
import { quotesCard } from "./quote-check.ts";
import {
  buildSimmerPrompt,
  type PromptVariant,
  promptVersionOf,
  type SimmerCard,
} from "./simmer-prompt.ts";

// 1回の煮込みで OpenAI へ送れる回数。
// 自動で再試行するのは、一品が Moderation に引っかかったときの1回だけ（別のプロンプトで送る）。
// ほかの失敗を自動で再試行しないのは、OpenAI の一時的な障害でも、再試行するかを奉行の判断（煮込み直し）にして、呼び出しを抑えるため
export const maxSimmerAttempts = 2;

export const simmerTimeoutMs = 60_000;

// 試行を数える前後の保存が失敗したときの待ち。続けて鳴らさないための、長めの値
export const simmerUnexpectedErrorDelayMs = 60_000;

// 生成より短いのは、分類だけで、30秒の目安に足す時間を小さくするため
const moderationTimeoutMs = 10_000;

export type SimmerFailureKind =
  | "request"
  | "incomplete"
  | "invalid"
  | "cardUsageCount"
  | "flagged"
  | "cardsFlagged"
  | "quote"
  | "moderation";

// メッセージを持たないのは、OpenAI のエラーや検査の失敗の文に、札の文が入りうるため。ログには種類だけを出す
export class SimmerFailure extends Error {
  // status は、OpenAI が返した HTTP の状態。通信の失敗や打ち切りでは undefined
  constructor(
    readonly kind: SimmerFailureKind,
    readonly status?: number,
  ) {
    super(kind);
    this.name = "SimmerFailure";
  }
}

export type GeneratedDish = {
  dish: DishOutput;
  model: string;
  promptVersion: string;
};

type SimmerEnv = Pick<
  Env,
  "OPENAI_API_KEY" | "OPENAI_BASE_URL" | "OPENAI_MODEL" | "OPENAI_REASONING_EFFORT"
>;

type ModelSettings = { model: string; effort: OpenAI.ReasoningEffort };

// 値をここで検査しないのは、cloudflare.config.ts が、ビルドの時点で検査するため
function modelSettingsOf(env: SimmerEnv): ModelSettings {
  return {
    model: env.OPENAI_MODEL,
    effort: env.OPENAI_REASONING_EFFORT as OpenAI.ReasoningEffort,
  };
}

// 自動の再試行を SDK に任せない（maxRetries: 0）のは、再試行の回数を、鍋が数える試行（上限3回）にそろえるため。
// SDK の再試行が重なると、1回の煮込みで、数えていない呼び出しが増える
function createClient(env: SimmerEnv): OpenAI {
  return new OpenAI({ apiKey: env.OPENAI_API_KEY, baseURL: env.OPENAI_BASE_URL, maxRetries: 0 });
}

async function requestDish(
  client: OpenAI,
  { model, effort }: ModelSettings,
  seasoning: SeasoningId,
  cards: readonly SimmerCard[],
  variant: PromptVariant,
): Promise<DishOutput> {
  const prompt = buildSimmerPrompt(seasoning, cards, variant);
  let output: string;
  try {
    const response = await client.responses.create(
      {
        model,
        instructions: prompt.instructions,
        input: prompt.input,
        reasoning: { effort },
        // 保存しないのは、札の文を、OpenAI の側に残さないため
        store: false,
        text: {
          format: { type: "json_schema", name: "dish", strict: true, schema: dishJsonSchema },
        },
      },
      { timeout: simmerTimeoutMs },
    );
    if (response.status === "incomplete") {
      throw new SimmerFailure("incomplete");
    }
    output = response.output_text;
  } catch (error) {
    if (error instanceof SimmerFailure) {
      throw error;
    }
    const status = error instanceof OpenAI.APIError ? error.status : undefined;
    throw new SimmerFailure("request", status);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new SimmerFailure("invalid");
  }
  const result = dishSchema.safeParse(parsed);
  if (!result.success) {
    throw new SimmerFailure("invalid");
  }
  if (result.data.card_usages.length !== cards.length) {
    throw new SimmerFailure("cardUsageCount");
  }
  return result.data;
}

// 確認できなかったとき（通信の失敗を含む）も失敗にするのは、確認していないものを、生成にも全員の画面にも回さないため
async function isFlagged(client: OpenAI, texts: string[]): Promise<boolean> {
  try {
    const moderation = await client.moderations.create(
      { model: "omni-moderation-latest", input: texts },
      { timeout: moderationTimeoutMs },
    );
    return moderation.results.some((result) => result.flagged);
  } catch {
    throw new SimmerFailure("moderation");
  }
}

// 生成の前に札を確認するのは、Moderation が無料で、引っかかる札に生成の費用をかけないため。
// 鍋が開けるのは未ログインでも誰でもなので、わざと引っかかる札で、生成を最大3回起こされるのを防ぐ
async function ensureCardsAppropriate(client: OpenAI, cards: readonly SimmerCard[]): Promise<void> {
  if (
    await isFlagged(
      client,
      cards.flatMap(({ title, description, reason }) => [title, description, reason]),
    )
  ) {
    throw new SimmerFailure("cardsFlagged");
  }
}

async function ensureAppropriate(client: OpenAI, dish: DishOutput): Promise<void> {
  if (await isFlagged(client, dishTexts(dish))) {
    throw new SimmerFailure("flagged");
  }
}

async function produceDish(
  client: OpenAI,
  settings: ModelSettings,
  seasoning: SeasoningId,
  cards: readonly SimmerCard[],
  variant: PromptVariant,
): Promise<GeneratedDish> {
  const dish = await requestDish(client, settings, seasoning, cards, variant);
  // 出力の Moderation より先に確かめるのは、原文を写した一品を、無駄に分類にかけないため
  if (quotesCard(publicDishTexts(dish), cards)) {
    throw new SimmerFailure("quote");
  }
  await ensureAppropriate(client, dish);
  return { dish, model: settings.model, promptVersion: promptVersionOf(variant) };
}

export async function generateDish(
  env: SimmerEnv,
  seasoning: SeasoningId,
  cards: readonly SimmerCard[],
): Promise<GeneratedDish> {
  const client = createClient(env);
  await ensureCardsAppropriate(client, cards);
  return produceDish(client, modelSettingsOf(env), seasoning, cards, "standard");
}

// 一品が Moderation に引っかかったあとの再試行。同じプロンプトで送り直しても、同じ方向の案が返りやすいため、
// Moderation に触れない指示を足したプロンプトで送る。札の確認は、最初の generateDish で済んでいるので、やり直さない
export async function regenerateDishSafely(
  env: SimmerEnv,
  seasoning: SeasoningId,
  cards: readonly SimmerCard[],
): Promise<GeneratedDish> {
  return produceDish(createClient(env), modelSettingsOf(env), seasoning, cards, "safer");
}
