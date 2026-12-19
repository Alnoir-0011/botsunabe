import { createRootRoute, HeadContent, Outlet } from "@tanstack/react-router";
import { AppLayout } from "../components/AppLayout.tsx";
import { siteName } from "../lib/pageTitle.ts";
import { NotFoundScreen } from "../screens/NotFoundScreen.tsx";

export const Route = createRootRoute({
  validateSearch: (
    search: Record<string, unknown>,
  ): { error?: string; error_description?: string; login?: "success" } => ({
    // String() にも読み取った値のままにもしないのは、ルーターが JSON として読んだオブジェクトでは String() が例外を投げて画面全体がエラーになり、
    // ?error=123 や ?error=null は数値や null に読み替えられて、型に合わないため
    ...(search.error !== undefined
      ? { error: typeof search.error === "string" ? search.error : "" }
      : {}),
    // error_description を true などの印にしないのは、URL に残っている間、ルーターが値を書き換えて表示するため
    ...(search.error_description !== undefined
      ? {
          error_description:
            typeof search.error_description === "string" ? search.error_description : "",
        }
      : {}),
    ...(search.login === "success" ? { login: "success" as const } : {}),
  }),
  head: () => ({ meta: [{ title: siteName }] }),
  component: () => (
    <>
      <HeadContent />
      <AppLayout>
        <Outlet />
      </AppLayout>
    </>
  ),
  notFoundComponent: NotFoundScreen,
});
