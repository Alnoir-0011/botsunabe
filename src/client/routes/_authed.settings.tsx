import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { parseReturnTo } from "../lib/parseReturnTo.ts";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";

export const Route = createFileRoute("/_authed/settings")({
  validateSearch: (search: Record<string, unknown>): { welcome?: true; returnTo?: string } => {
    const returnTo = parseReturnTo(search.returnTo);
    return {
      ...(search.welcome === true ? { welcome: true as const } : {}),
      // returnTo を省かず undefined で返すのは、省くと、検査していない元の値が検索パラメーターに残るため。
      // 「/」を戻り先なしとして扱うのは、parseReturnTo が不正な値を「/」にするため
      returnTo: returnTo === "/" ? undefined : returnTo,
    };
  },
  head: () => pageHead("設定"),
  component: SettingsScreen,
});
