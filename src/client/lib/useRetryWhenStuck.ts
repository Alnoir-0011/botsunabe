import { useEffect } from "react";
import { usePotConnection } from "./PotConnectionContext.ts";

const stuckAfterMs = 3000;

// 成功してもすぐにつなぎ直さないのは、配信が普通に届くときに、健全な接続を切らないため。
// 待ってもこの画面が残っているのは、操作の結果を配信する WebSocket が切れていたときで、つなぎ直すと全体が届く
export function useRetryWhenStuck(succeeded: boolean) {
  const { retry } = usePotConnection();
  useEffect(() => {
    if (!succeeded) {
      return;
    }
    const timer = setTimeout(retry, stuckAfterMs);
    return () => clearTimeout(timer);
  }, [succeeded, retry]);
}
