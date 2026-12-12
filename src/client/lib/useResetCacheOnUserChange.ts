import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { authClient } from "./authClient.ts";
import { closeAllToasts, closeAllToastsExcept, loggedOutMessage } from "./toast.ts";

// 別のタブでのログインや、期限切れでユーザーが変わると、前のユーザーのデータが残るため消す
export function useResetCacheOnUserChange() {
  const { data: session } = authClient.useSession();
  const queryClient = useQueryClient();
  const userId = session?.user.id;
  const previousUserId = useRef(userId);

  useEffect(() => {
    if (previousUserId.current !== undefined && previousUserId.current !== userId) {
      // clear にしないのは、先に描画された子のクエリが取り直されないまま残るため
      queryClient.resetQueries();
      // 未ログインへ変わるときも全部閉じないのは、ログアウト成功のトーストまで消えるため。
      // 別のユーザーへ変わるときに残さないのは、前のユーザーのログアウトの通知が、次のユーザーの画面に残るため
      if (userId === undefined) {
        closeAllToastsExcept("success", loggedOutMessage);
      } else {
        closeAllToasts();
      }
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);
}
