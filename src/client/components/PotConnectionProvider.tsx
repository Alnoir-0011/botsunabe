import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PotClientMessage } from "../../shared/pot-messages.ts";
import type { PotView } from "../../shared/pot-view.ts";
import { authClient } from "../lib/authClient.ts";
import { connectPot, type PotConnectionStatus } from "../lib/connectPot.ts";
import { PotConnectionContext } from "../lib/PotConnectionContext.ts";

export function PotConnectionProvider({ potId, children }: { potId: string; children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user.id;
  const [status, setStatus] = useState<PotConnectionStatus>("connecting");
  const [view, setView] = useState<PotView | undefined>();
  const [attempt, setAttempt] = useState(0);
  // ref に持つのは、接続を張り直しても、画面が持つ send の参照を変えないため。張り直しのたびに、選択中の送り直しが走らないようにする
  const sendRef = useRef<(message: PotClientMessage) => void>(() => {});
  // isPending を直接の依存にしないのは、タブに戻るたびの取り直しで、未ログインの人は isPending が true に戻り、
  // 同じ人の接続を張り直して、待合が一瞬スピナーに戻るため。確認が終わった時点のユーザーだけを見る
  const [identity, setIdentity] = useState<{ userId: string | undefined } | undefined>();

  useEffect(() => {
    if (!isPending) {
      setIdentity((previous) => (previous && previous.userId === userId ? previous : { userId }));
    }
  }, [isPending, userId]);

  // identity を依存に入れるのは、ログアウトや別のユーザーへの切り替えで、前の人の状態を受け取り続けないため
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity と attempt は本体で読まないが、変わったら張り直すために依存に入れる
  useEffect(() => {
    if (identity === undefined) {
      return;
    }
    setStatus("connecting");
    setView(undefined);
    const socket = connectPot(potId, { onView: setView, onStatus: setStatus });
    sendRef.current = socket.send;
    return () => {
      sendRef.current = () => {};
      socket.stop();
    };
  }, [potId, identity, attempt]);

  // useCallback で安定させるのは、retry を依存に持つ useRetryWhenStuck が、状態が変わるたびに待ち時間をやり直さないため
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const send = useCallback((message: PotClientMessage) => sendRef.current(message), []);
  const value = useMemo(
    () => ({ potId, status, view, retry, send }),
    [potId, status, view, retry, send],
  );
  return <PotConnectionContext.Provider value={value}>{children}</PotConnectionContext.Provider>;
}
