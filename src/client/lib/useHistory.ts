import { useInfiniteQuery } from "@tanstack/react-query";
import { authClient } from "./authClient.ts";
import { fetchHistory } from "./historyApi.ts";

export function useHistory() {
  const { data: session } = authClient.useSession();
  // ユーザーの ID をキーに入れるのは、別タブのログインで利用者が入れ替わっても、前の利用者の履歴を見せないため
  const userId = session?.user.id ?? "";
  return useInfiniteQuery({
    queryKey: ["history", userId],
    // セッションが届くまで取得しないのは、ID が空のキーで取得して、届いたあとにキーが変わり、取り直しになるため
    enabled: userId !== "",
    // 再試行しないのは、既定だと失敗の表示まで数秒かかり、401 などの再試行しても直らない失敗も繰り返すため。
    // 「もう一度読み込む」で人が再試行できる
    retry: false,
    queryFn: ({ pageParam, signal }) => fetchHistory(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
