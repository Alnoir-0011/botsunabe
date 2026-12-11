import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";

const route = getRouteApi("/");

export function StashScreen() {
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();
  const { error } = route.useSearch();
  const navigate = route.useNavigate();
  const [loginError, setLoginError] = useState(error);
  if (session && loginError !== undefined) {
    setLoginError(undefined);
  }
  // URL に残さないのは、再読み込みのたびに前の失敗が表示されるため
  useEffect(() => {
    if (error !== undefined) {
      navigate({ to: ".", search: {}, replace: true });
    }
  }, [error, navigate]);

  // isPending だけで出し分けないのは、未ログインのままタブに戻るたびに取り直しが走り、
  // ボタンが読み込み中の表示に置き換わるため
  const [checked, setChecked] = useState(!isPending && !sessionError);
  if (!isPending && !sessionError && !checked) {
    setChecked(true);
  }
  const checking = isPending && !checked;
  const checkFailed = !isPending && !checked && !session && Boolean(sessionError);

  return (
    <Screen title="手札置き場">
      {checking && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {checkFailed && (
        <div className="mt-4 space-y-3">
          <p role="alert">ログイン状態を確認できませんでした。</p>
          <button type="button" className="underline" onClick={() => refetch()}>
            もう一度確認する
          </button>
        </div>
      )}
      {!checking && !checkFailed && !session && (
        <>
          <p className="mt-4">札を貯めるには、ログインしてください。</p>
          <LoginButtons returnTo="/" errorCode={loginError} />
        </>
      )}
    </Screen>
  );
}
