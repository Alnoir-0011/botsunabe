import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { closeAllToasts, loggedOutMessage, useToast } from "../lib/toast.ts";

export function UserMenu() {
  const { data: session } = authClient.useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const onProtectedScreen = useRouterState({
    select: (state) => state.matches.some((match) => match.routeId === "/_authed"),
  });
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  if (!session) {
    return null;
  }

  async function logOut() {
    if (!window.confirm("ログアウトしますか？")) {
      return;
    }
    setLeaving(true);
    // 戻り値の error だけを見ないのは、通信できないと例外になり、失敗が伝わらないため
    const loggedOut = await authClient.signOut().then(
      ({ error }) => !error,
      () => false,
    );
    setLeaving(false);
    if (!loggedOut) {
      toast.error("ログアウトできませんでした。もう一度お試しください。");
      return;
    }
    // 無効化にしないのは、再取得が終わるまで前の人の札が表示されるため
    queryClient.clear();
    closeAllToasts();
    toast.success(loggedOutMessage);
    // 戻り先を付けずに移すのは、共用の端末で次にログインする人を、前の人が見ていた画面へ移さないため。
    // 期限切れなどで未ログインに変わったときの移動は useResetCacheOnUserChange が担い、そちらは戻り先を付ける
    if (onProtectedScreen) {
      navigate({ to: "/login", replace: true });
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-3">
      {/* static のままにしないのは、truncate が絶対配置の sr-only を切り取らず、画面の外にはみ出して横スクロールが出るため */}
      <Link to="/settings" className="relative truncate underline">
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
  );
}
