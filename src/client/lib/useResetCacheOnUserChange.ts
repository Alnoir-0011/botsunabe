import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { authClient } from "./authClient.ts";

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
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);
}
