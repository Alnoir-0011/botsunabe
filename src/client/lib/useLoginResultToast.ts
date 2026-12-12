import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { authClient } from "./authClient.ts";
import { toLoginErrorMessage } from "./loginErrorMessage.ts";
import { closeToast, useToast } from "./toast.ts";

const rootRoute = getRouteApi("__root__");

// 失敗と成功の hook を別々にしないのは、別々に navigate すると、後の変更が先の変更を上書きして、
// 片方の検索パラメーターが URL に残るため
export function useLoginResultToast() {
  const { error, error_description, login } = rootRoute.useSearch();
  const { data: session, isPending, error: sessionError } = authClient.useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const isLoggedIn = Boolean(session);
  const sessionCheckFailed = !isLoggedIn && Boolean(sessionError);
  const shownErrorMessage = useRef<string | undefined>(undefined);
  const hasResult = error !== undefined || error_description !== undefined || login !== undefined;

  useEffect(() => {
    // 取得に失敗している間を、未ログインと同じに扱わないのは、
    // ログインできているのに、失敗のトーストを出して目印を捨ててしまうため
    if (!hasResult || isPending || sessionCheckFailed) {
      return;
    }
    // login=success の目印だけで成功のトーストを出さず、ログイン中かも確かめるのは、
    // URL を直接開いただけでは、ログインの結果とは限らないため
    if (error !== undefined) {
      if (!isLoggedIn) {
        const message = toLoginErrorMessage(error);
        toast.error(message);
        shownErrorMessage.current = message;
      }
    } else if (login === "success" && isLoggedIn) {
      toast.success("ログインしました。");
    }
    navigate({
      to: ".",
      search: ({ error: _error, error_description: _description, login: _login, ...rest }) => rest,
      // hash: true を省かないのは、省くとルーターが # 以降を捨て、招待 URL などのフラグメントが消えるため
      hash: true,
      replace: true,
    });
  }, [hasResult, error, login, isPending, sessionCheckFailed, isLoggedIn, navigate, toast]);

  useEffect(() => {
    if (isLoggedIn && shownErrorMessage.current !== undefined) {
      closeToast("error", shownErrorMessage.current);
      shownErrorMessage.current = undefined;
    }
  }, [isLoggedIn]);
}
