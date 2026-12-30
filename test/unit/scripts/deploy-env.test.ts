import { describe, expect, it } from "vitest";
import {
  parseProductionVariables,
  pickWorkerSecrets,
  requiredProductionVariables,
} from "../../../scripts/deploy-env.ts";

const siteUrl = "https://botsunabe.example.workers.dev";
const databaseId = "00000000-0000-4000-8000-0000000000aa";

function validVariables(): Record<string, string> {
  return Object.fromEntries([
    ...requiredProductionVariables.map((name) => [name, `value-of-${name}`]),
    ["BETTER_AUTH_URL", siteUrl],
    ["VITE_SITE_URL", siteUrl],
    ["PRODUCTION_D1_ID", databaseId],
  ]);
}

describe("本番の変数の検査", () => {
  it("すべてそろっていれば、公開するオリジンと D1 の ID を返す", () => {
    expect(parseProductionVariables(validVariables())).toEqual({
      siteUrl,
      databaseId,
      measurementId: "",
      siteVerification: "",
      openAiModel: "gpt-6-luna",
      openAiReasoningEffort: "low",
    });
  });

  it.each(requiredProductionVariables)("%s が未設定なら、その名前を挙げて拒否する", (name) => {
    const variables = { ...validVariables(), [name]: "" };
    expect(() => parseProductionVariables(variables)).toThrow(name);
  });

  it("エラーに、変数の値を含めない", () => {
    const variables = { ...validVariables(), OPENAI_API_KEY: "", BETTER_AUTH_SECRET: "" };
    expect(() => parseProductionVariables(variables)).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining("value-of-") }),
    );
  });

  it("BETTER_AUTH_URL が VITE_SITE_URL と違うオリジンなら拒否する", () => {
    const variables = { ...validVariables(), BETTER_AUTH_URL: "https://other.example.com" };
    expect(() => parseProductionVariables(variables)).toThrow("同じオリジン");
  });

  it("VITE_SITE_URL が https のオリジンでなければ拒否する", () => {
    const variables = {
      ...validVariables(),
      BETTER_AUTH_URL: "http://botsunabe.example.com",
      VITE_SITE_URL: "http://botsunabe.example.com",
    };
    expect(() => parseProductionVariables(variables)).toThrow("https");
  });

  it.each([
    ["ローカル用の ID でもなく、UUID でもない値", "not-a-uuid"],
    ["前後に空白がある値", ` ${databaseId} `],
    ["ハイフンのない値", databaseId.replaceAll("-", "")],
  ])("PRODUCTION_D1_ID が UUID でない（%s）なら拒否する", (_name, value) => {
    const variables = { ...validVariables(), PRODUCTION_D1_ID: value };
    expect(() => parseProductionVariables(variables)).toThrow("UUID");
  });
});

describe("GA4 の測定 ID", () => {
  it("未設定でも受け付け、空として返す（GA を使わない公開）", () => {
    expect(parseProductionVariables(validVariables()).measurementId).toBe("");
  });

  it("G- で始まる測定 ID を、そのまま返す", () => {
    const variables = { ...validVariables(), VITE_GA_MEASUREMENT_ID: "G-ABC123DEF4" };

    expect(parseProductionVariables(variables).measurementId).toBe("G-ABC123DEF4");
  });

  it.each([
    ["Universal Analytics の ID", "UA-12345-1"],
    ["前後に空白がある値", " G-ABC123DEF4 "],
    ["小文字", "g-abc123def4"],
    ["短すぎる値", "G-ABC"],
  ])("測定 ID の形でない（%s）なら、値を含めずに拒否する", (_name, value) => {
    const variables = { ...validVariables(), VITE_GA_MEASUREMENT_ID: value };

    expect(() => parseProductionVariables(variables)).toThrow("VITE_GA_MEASUREMENT_ID");
    expect(() => parseProductionVariables(variables)).not.toThrow(value.trim() || "x");
  });
});

describe("Search Console の確認コード（本番の変数）", () => {
  const code = "abcDEF0123456789_-abcDEF0123456789_-XYZ";

  it("設定されていれば、そのまま返す", () => {
    const variables = { ...validVariables(), VITE_GOOGLE_SITE_VERIFICATION: code };

    expect(parseProductionVariables(variables).siteVerification).toBe(code);
  });

  it("確認コードの形でなければ、デプロイ前に拒否する", () => {
    const variables = { ...validVariables(), VITE_GOOGLE_SITE_VERIFICATION: "<meta>" };

    expect(() => parseProductionVariables(variables)).toThrow("VITE_GOOGLE_SITE_VERIFICATION");
  });
});

describe("OpenAI の設定（本番の変数）", () => {
  it("指定したモデルと effort を返す", () => {
    const variables = {
      ...validVariables(),
      OPENAI_MODEL: "gpt-6.1-terra",
      OPENAI_REASONING_EFFORT: "medium",
    };

    expect(parseProductionVariables(variables)).toMatchObject({
      openAiModel: "gpt-6.1-terra",
      openAiReasoningEffort: "medium",
    });
  });

  it("対応していない effort は、デプロイ前に拒否する", () => {
    const variables = { ...validVariables(), OPENAI_REASONING_EFFORT: "Low" };

    expect(() => parseProductionVariables(variables)).toThrow("OPENAI_REASONING_EFFORT");
  });

  it("シークレットには含めない", () => {
    const secrets = pickWorkerSecrets({
      ...validVariables(),
      OPENAI_MODEL: "gpt-6.1-terra",
      OPENAI_REASONING_EFFORT: "medium",
    });

    expect(secrets).not.toHaveProperty("OPENAI_MODEL");
    expect(secrets).not.toHaveProperty("OPENAI_REASONING_EFFORT");
  });
});

describe("Worker にアップロードするシークレットの選択", () => {
  it("ビルドと設定にだけ使う値（VITE_SITE_URL、PRODUCTION_D1_ID）を含めない", () => {
    expect(Object.keys(pickWorkerSecrets(validVariables()))).not.toEqual(
      expect.arrayContaining(["VITE_SITE_URL"]),
    );
    expect(Object.keys(pickWorkerSecrets(validVariables()))).not.toEqual(
      expect.arrayContaining(["PRODUCTION_D1_ID"]),
    );
  });

  it("残りの7つのシークレットを、値そのままで含める", () => {
    const secrets = pickWorkerSecrets(validVariables());

    expect(Object.keys(secrets).sort()).toEqual(
      [
        "OPENAI_API_KEY",
        "BETTER_AUTH_SECRET",
        "BETTER_AUTH_URL",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
      ].sort(),
    );
    expect(secrets.BETTER_AUTH_URL).toBe(siteUrl);
  });

  it("変数のファイルにあるそれ以外のキーを含めない", () => {
    const secrets = pickWorkerSecrets({
      ...validVariables(),
      UNRELATED: "x",
      VITE_GA_MEASUREMENT_ID: "G-ABC123DEF4",
      VITE_GOOGLE_SITE_VERIFICATION: "abcDEF0123456789_-abcDEF0123456789_-XYZ",
    });

    expect(secrets).not.toHaveProperty("UNRELATED");
    expect(secrets).not.toHaveProperty("VITE_GA_MEASUREMENT_ID");
    expect(secrets).not.toHaveProperty("VITE_GOOGLE_SITE_VERIFICATION");
  });
});
