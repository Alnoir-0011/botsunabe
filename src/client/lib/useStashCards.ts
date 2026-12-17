import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchCards } from "./cardsApi.ts";

export const stashQueryKey = ["cards"] as const;

export function useStashCards() {
  return useInfiniteQuery({
    queryKey: stashQueryKey,
    // 再試行しないのは、既定だと失敗の表示まで数秒かかり、401 などの再試行しても直らない失敗も繰り返すため。
    // 「もう一度読み込む」で人が再試行できる
    retry: false,
    queryFn: ({ pageParam }) => fetchCards(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
