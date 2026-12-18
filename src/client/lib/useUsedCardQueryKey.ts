import { useMemo } from "react";
import { authClient } from "./authClient.ts";
import { usePotConnection } from "./PotConnectionContext.ts";

// ユーザーの ID とラウンドの番号をキーに入れるのは、別タブのログインで利用者が入れ替わっても、
// ラウンドが進んでも、前の利用者や前のラウンドの札を見せないため
export function useUsedCardQueryKey(round: number) {
  const { potId } = usePotConnection();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "guest";
  return useMemo(
    () => ["pots", potId, "used-card", userId, round] as const,
    [potId, userId, round],
  );
}
