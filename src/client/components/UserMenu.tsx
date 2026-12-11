import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { authClient } from "../lib/authClient.ts";

export function UserMenu() {
  const { data: session } = authClient.useSession();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);

  if (!session) {
    return null;
  }

  async function logOut() {
    if (!window.confirm("ログアウトしますか？")) {
      return;
    }
    setFailed(false);
    const { error } = await authClient.signOut();
    if (error) {
      setFailed(true);
      return;
    }
    // 無効化にしないのは、再取得が終わるまで前の人の札が表示されるため
    queryClient.clear();
  }

  return (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <span className="truncate">{session.user.name}</span>
        <button type="button" className="shrink-0 underline" onClick={logOut}>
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
