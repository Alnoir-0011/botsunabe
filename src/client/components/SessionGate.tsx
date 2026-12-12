import { type ReactNode, useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { SessionCheckFailed } from "./SessionCheckFailed.tsx";
import { Spinner } from "./Spinner.tsx";

type Session = ReturnType<typeof authClient.useSession>["data"];

export function SessionGate({ children }: { children: (session: Session) => ReactNode }) {
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();

  // isPending だけで出し分けないのは、未ログインのままタブに戻るたびに取り直しが走り、
  // ボタンが読み込み中の表示に置き換わるため
  const [checked, setChecked] = useState(!isPending && !sessionError);
  if (!isPending && !sessionError && !checked) {
    setChecked(true);
  }
  const checking = isPending && !checked;
  const checkFailed = !isPending && !checked && !session && Boolean(sessionError);

  if (checking) {
    return (
      <p role="status" className="mt-4 flex items-center gap-2">
        <Spinner />
        読み込み中…
      </p>
    );
  }
  if (checkFailed) {
    return <SessionCheckFailed onRetry={() => refetch()} />;
  }
  return children(session);
}
