import { useEffect } from "react";
import { authClient } from "./authClient.ts";

// 取り直すのは、取得の失敗ではセッションの変化が通知されず、ログインが切れたままの画面が残るため
export function useRefetchSessionWhenExpired(expired: boolean) {
  const { refetch } = authClient.useSession();
  useEffect(() => {
    if (expired) {
      refetch();
    }
  }, [expired, refetch]);
}
