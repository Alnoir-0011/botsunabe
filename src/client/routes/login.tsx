import { createFileRoute, redirect } from "@tanstack/react-router";
import { fetchSession } from "../lib/fetchSession.ts";
import { pageHead } from "../lib/pageTitle.ts";
import { parseReturnTo } from "../lib/parseReturnTo.ts";
import { LoginScreen } from "../screens/LoginScreen.tsx";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } =>
    search.returnTo === undefined ? {} : { returnTo: parseReturnTo(search.returnTo) },
  beforeLoad: async ({ search }) => {
    // 失敗を握りつぶすのは、確認できなくても、ログインのボタンが一番必要な画面のため
    const session = await fetchSession().catch(() => null);
    if (session) {
      throw redirect({ href: search.returnTo ?? "/" });
    }
  },
  head: () => pageHead("ログイン"),
  component: LoginScreen,
});
