const reasoningEfforts = ["none", "low", "medium", "high", "xhigh", "max"];

const defaultOpenAiModel = "gpt-6-luna";
const defaultOpenAiReasoningEffort = "low";

export type OpenAiSettings = { model: string; reasoningEffort: string };

// テストと E2E で何も読まないのは、手元の .env やシェルの値で、結果が変わらないようにするため
export function openAiVariablesFor(
  mode: string | undefined,
  processVariables: Record<string, string | undefined>,
  loadDevelopmentVariables: () => Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (mode === "production") {
    return processVariables;
  }
  return mode === "development" ? loadDevelopmentVariables() : {};
}

// モデルごとに使える effort の対応表を持たないのは、モデルが増えるたびに、表の更新が要るため
export function parseOpenAiSettings(variables: Record<string, string | undefined>): OpenAiSettings {
  const reasoningEffort = variables.OPENAI_REASONING_EFFORT || defaultOpenAiReasoningEffort;
  if (!reasoningEfforts.includes(reasoningEffort)) {
    throw new Error(`OPENAI_REASONING_EFFORT は ${reasoningEfforts.join(", ")} のいずれかにします`);
  }
  return { model: variables.OPENAI_MODEL || defaultOpenAiModel, reasoningEffort };
}
