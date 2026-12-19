import { parseSiteUrl } from "./site-url.ts";

export const requiredProductionVariables = [
  "OPENAI_API_KEY",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "VITE_SITE_URL",
] as const;

// 変数の値は、エラーに含めない。シークレットが端末のログに残るため
export function parseProductionVariables(variables: Record<string, string | undefined>): {
  siteUrl: string;
} {
  const missing = requiredProductionVariables.filter((name) => !variables[name]);
  if (missing.length > 0) {
    throw new Error(`本番の変数が未設定です: ${missing.join(", ")}`);
  }
  const siteUrl = parseSiteUrl(variables.VITE_SITE_URL);
  // 一致を確かめるのは、OAuth のコールバックと og:image が別のオリジンを指したまま公開しないため
  if (variables.BETTER_AUTH_URL !== siteUrl) {
    throw new Error("BETTER_AUTH_URL と VITE_SITE_URL が同じオリジンではありません");
  }
  return { siteUrl };
}

export function assertD1Provisioned(databaseId: string, unprovisionedId: string): void {
  if (databaseId === unprovisionedId) {
    throw new Error(
      "本番の D1 の ID が未設定です。infra/ で terraform apply し、scripts/production-d1.ts に写します",
    );
  }
}
