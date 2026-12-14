import { Menu } from "@base-ui/react/menu";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { authClient } from "../lib/authClient.ts";
import { closeAllToasts, loggedOutMessage, useToast } from "../lib/toast.ts";

const menuItemClass =
  "block cursor-default px-4 py-3 outline-none data-disabled:opacity-60 data-highlighted:bg-card-action data-highlighted:text-card";

// コードポイントで切らないのは、ZWJ でつないだ絵文字や国旗、結合文字が途中で分かれるため
function firstGrapheme(text: string): string | undefined {
  return new Intl.Segmenter().segment(text).containing(0)?.segment;
}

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
    <Menu.Root>
      <Menu.Trigger className="flex min-w-0 items-center gap-3 rounded-full pr-2 hover:bg-ink/10">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-ink"
        >
          {firstGrapheme(session.user.name)}
        </span>
        <span className="truncate text-ink/80">{session.user.name}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-40">
          <Menu.Popup className="min-w-40 overflow-hidden rounded-xl bg-card py-1 text-card-ink shadow-lg">
            <Menu.LinkItem closeOnClick render={<Link to="/settings" />} className={menuItemClass}>
              設定
            </Menu.LinkItem>
            <Menu.Item disabled={leaving} onClick={logOut} className={menuItemClass}>
              ログアウト
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
