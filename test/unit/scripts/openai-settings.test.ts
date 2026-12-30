import { describe, expect, it } from "vitest";
import { openAiVariablesFor, parseOpenAiSettings } from "../../../scripts/openai-settings.ts";

describe("OpenAI の設定", () => {
  it.each([
    ["未設定", {}],
    ["空", { OPENAI_MODEL: "", OPENAI_REASONING_EFFORT: "" }],
  ])("%sなら、gpt-6-luna と low を使う", (_name, variables) => {
    expect(parseOpenAiSettings(variables)).toEqual({
      model: "gpt-6-luna",
      reasoningEffort: "low",
    });
  });

  it.each(["none", "low", "medium", "high", "xhigh", "max"])(
    "effort の %s を受け付ける",
    (effort) => {
      expect(parseOpenAiSettings({ OPENAI_REASONING_EFFORT: effort }).reasoningEffort).toBe(effort);
    },
  );

  it.each(["minimal", "extreme"])("effort の %s は拒否する", (effort) => {
    expect(() => parseOpenAiSettings({ OPENAI_REASONING_EFFORT: effort })).toThrow(
      "OPENAI_REASONING_EFFORT",
    );
  });
});

describe("OpenAI の設定を読む場所", () => {
  const processVariables = { OPENAI_MODEL: "from-process" };
  const developmentVariables = () => ({ OPENAI_MODEL: "from-env-file" });

  it.each([
    ["production", processVariables],
    ["development", { OPENAI_MODEL: "from-env-file" }],
    ["e2e", {}],
    ["test", {}],
    [undefined, {}],
  ])("mode が %s のときの読み込み元", (mode, expected) => {
    expect(openAiVariablesFor(mode, processVariables, developmentVariables)).toEqual(expected);
  });
});
