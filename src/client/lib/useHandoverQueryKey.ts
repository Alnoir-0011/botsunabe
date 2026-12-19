import { useMemo } from "react";
import { authClient } from "./authClient.ts";
import { usePotConnection } from "./PotConnectionContext.ts";

// ユーザーの ID を入れるのは、登録の前（ゲスト）と後（ユーザー）の結果を、取り違えないため
export function useHandoverQueryKey() {
  const { potId } = usePotConnection();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "guest";
  return useMemo(() => ["pots", potId, "handover", userId] as const, [potId, userId]);
}
