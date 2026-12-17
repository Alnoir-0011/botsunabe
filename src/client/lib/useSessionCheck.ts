import { useState } from "react";
import { authClient } from "./authClient.ts";

// ログイン状態を確かめてから、ゲストとして扱うかを決める画面（鍋を開く、参加する）の共通処理
export function useSessionCheck() {
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();

  // isPending だけで出し分けないのは、タブに戻るたびに取り直しが走り、入力中のニックネーム欄が消えるため
  const [sessionChecked, setSessionChecked] = useState(!isPending && !sessionError);
  if (!isPending && !sessionError && !sessionChecked) {
    setSessionChecked(true);
  }
  // 確認に失敗したまま未ログインとみなさないのは、ログイン中の人にニックネームを求め、本文のニックネームを無視される形になるため
  const sessionCheckFailed = !isPending && !sessionChecked && !session && Boolean(sessionError);
  const asGuest = sessionChecked && !session;

  return { session, sessionChecked, sessionCheckFailed, asGuest, refetch };
}
