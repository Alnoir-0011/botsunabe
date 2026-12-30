import { parseOpenAiSettings } from "./openai-settings.ts";
import { parseSiteUrl } from "./site-url.ts";
import { parseSiteVerification } from "./site-verification.ts";

export const requiredProductionVariables = [
  "OPENAI_API_KEY",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "PRODUCTION_D1_ID",
  "VITE_SITE_URL",
] as const;

// ビルドと設定にだけ使う値。cf deploy --secrets-file は、ファイルにある全部のキーをシークレットとしてアップロードするので、渡すファイルから除く
const buildOnlyVariables = ["VITE_SITE_URL", "PRODUCTION_D1_ID"];

export function pickWorkerSecrets(
  variables: Record<string, string | undefined>,
): Record<string, string> {
  return Object.fromEntries(
    requiredProductionVariables
      .filter((name) => !buildOnlyVariables.includes(name))
      .map((name) => [name, variables[name] ?? ""]),
  );
}

// GA4 の測定 ID（G- に英数字）。公開される値だが、打ち間違えると計測が黙って空になるため、形を検査する
const measurementIdPattern = /^G-[A-Z0-9]{6,}$/;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 変数の値は、エラーに含めない。シークレットが端末のログに残るため
export function parseProductionVariables(variables: Record<string, string | undefined>): {
  siteUrl: string;
  databaseId: string;
  measurementId: string;
  siteVerification: string;
  openAiModel: string;
  openAiReasoningEffort: string;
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
  const databaseId = variables.PRODUCTION_D1_ID ?? "";
  if (!uuidPattern.test(databaseId)) {
    throw new Error(
      "PRODUCTION_D1_ID が UUID ではありません（terraform output d1_database_id の値）",
    );
  }
  // 任意にするのは、GA を使わない公開もあるため。空のままなら、画面は計測のスクリプトを読み込まない
  const measurementId = variables.VITE_GA_MEASUREMENT_ID ?? "";
  if (measurementId !== "" && !measurementIdPattern.test(measurementId)) {
    throw new Error("VITE_GA_MEASUREMENT_ID が測定 ID（G-XXXXXXXXXX）の形ではありません");
  }
  const openAi = parseOpenAiSettings(variables);
  return {
    openAiModel: openAi.model,
    openAiReasoningEffort: openAi.reasoningEffort,
    siteUrl,
    databaseId,
    measurementId,
    siteVerification: parseSiteVerification(variables.VITE_GOOGLE_SITE_VERIFICATION),
  };
}
