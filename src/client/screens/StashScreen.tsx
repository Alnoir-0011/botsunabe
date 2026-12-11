import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";

export function StashScreen() {
  const { data: session, isPending } = authClient.useSession();
  const { error } = useSearch({ strict: false }) as { error?: unknown };
  // isPending だけで出し分けないのは、未ログインのままタブに戻るたびに取り直しが走り、
  // ボタンが読み込み中の表示に置き換わるため
  const [checked, setChecked] = useState(!isPending);
  if (!isPending && !checked) {
    setChecked(true);
  }
  const checking = isPending && !checked;

  return (
    <Screen title="手札置き場">
      {checking && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {!checking && !session && (
        <>
          <p className="mt-4">札を貯めるには、ログインしてください。</p>
          <LoginButtons returnTo="/" errorCode={error === undefined ? undefined : String(error)} />
        </>
      )}
    </Screen>
  );
}
