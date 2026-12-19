import { describe, expect, it } from "vitest";
import {
  assertD1Provisioned,
  parseProductionVariables,
  requiredProductionVariables,
} from "../../../scripts/deploy-env.ts";

const siteUrl = "https://botsunabe.example.workers.dev";

function validVariables(): Record<string, string> {
  return Object.fromEntries([
    ...requiredProductionVariables.map((name) => [name, `value-of-${name}`]),
    ["BETTER_AUTH_URL", siteUrl],
    ["VITE_SITE_URL", siteUrl],
  ]);
}

describe("本番の変数の検査", () => {
  it("すべてそろっていれば、公開するオリジンを返す", () => {
    expect(parseProductionVariables(validVariables())).toEqual({ siteUrl });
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
});

describe("本番の D1 の ID の検査", () => {
  it("未設定の印のままなら拒否する", () => {
    expect(() => assertD1Provisioned("unprovisioned", "unprovisioned")).toThrow("未設定");
  });

  it("印と違う ID なら通す", () => {
    expect(() => assertD1Provisioned("real-id", "unprovisioned")).not.toThrow();
  });
});
