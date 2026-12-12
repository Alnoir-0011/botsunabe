import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { authClient } from "../lib/authClient.ts";

export function UserMenu() {
  const { data: session } = authClient.useSession();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (!session) {
    return null;
  }

  async function logOut() {
    if (!window.confirm("ログアウトしますか？")) {
      return;
    }
    setFailed(false);
    setLeaving(true);
    // 戻り値の error だけを見ないのは、通信できないと例外になり、失敗が伝わらないため
    const loggedOut = await authClient.signOut().then(
      ({ error }) => !error,
      () => false,
    );
    setLeaving(false);
    if (!loggedOut) {
      setFailed(true);
      return;
    }
    // 無効化にしないのは、再取得が終わるまで前の人の札が表示されるため
    queryClient.clear();
  }

  return (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <Link to="/settings" className="truncate underline">
          {session.user.name}
          <span className="sr-only">（設定）</span>
        </Link>
        <button
          type="button"
          className="shrink-0 underline disabled:opacity-60"
          disabled={leaving}
          onClick={logOut}
        >
          ログアウト
        </button>
      </div>
      {failed && (
        <p role="alert" className="basis-full">
          ログアウトできませんでした。もう一度お試しください。
        </p>
      )}
    </>
  );
}
