import { useMemo } from "react";
import { authClient } from "./authClient.ts";
import { usePotConnection } from "./PotConnectionContext.ts";

// ユーザーの ID をキーに入れるのは、別タブのログインでこのタブの利用者が入れ替わっても、前の利用者の手札のキャッシュを、次の利用者に見せないため。
// 手札の枚数は入れない。枚数ごとにキャッシュが残ると、枚数が戻ったときに古い一覧が出る。
// メモ化するのは、描画のたびに新しい配列を返すと、キーを依存に持つ useEffect が毎回走るため
export function useHandQueryKey() {
  const { potId } = usePotConnection();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "guest";
  return useMemo(() => ["pots", potId, "hand", userId] as const, [potId, userId]);
}
