import { getRouteApi, Link } from "@tanstack/react-router";
import { type SyntheticEvent, useState } from "react";
import { maxUserNameLength, parseUserName, type UserNameError } from "../../shared/user-name.ts";
import { Screen } from "../components/Screen.tsx";
import { SessionGate } from "../components/SessionGate.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";
import { useToast } from "../lib/toast.ts";

const route = getRouteApi("/_authed/settings");

const inputErrors: Record<UserNameError, string> = {
  empty: "表示名を入力してください。",
  forbidden: "表示名に使えない文字が含まれています。",
  tooLong: `表示名は${maxUserNameLength}文字以内で入力してください。絵文字などは、複数の文字に数えることがあります。`,
};

function UserNameForm({ currentName }: { currentName: string }) {
  const { refetch } = authClient.useSession();
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    setError(undefined);
    const parsed = parseUserName(name);
    if ("error" in parsed) {
      setError(inputErrors[parsed.error]);
      return;
    }
    setSaving(true);
    // 戻り値の error だけを見ないのは、通信できないと例外になり、失敗が伝わらないため
    const outcome = await authClient.updateUser({ name: parsed.name }).then(
      ({ error }) => (error ? (error.status === 401 ? "expired" : "failed") : "saved"),
      () => "failed",
    );
    setSaving(false);
    if (outcome === "expired") {
      // 取り直すのは、この失敗ではセッションの変化が通知されず、ログインが切れたままの画面が残るため
      refetch();
      setError("ログインが切れました。ログインし直してください。");
      return;
    }
    if (outcome === "failed") {
      setError("保存できませんでした。もう一度お試しください。");
      return;
    }
    setName(parsed.name);
    toast.success("保存しました。");
  }

  return (
    <form className="mt-4 space-y-3" onSubmit={save}>
      {/* maxLength を付けないのは、数え方が違い、絵文字などが上限より手前で入らなくなるため */}
      <label className="block">
        表示名
        <input
          type="text"
          autoComplete="nickname"
          className="mt-1 block w-full rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink"
          value={name}
          readOnly={saving}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {error !== undefined && <p role="alert">{error}</p>}
      <button
        type="submit"
        className="flex items-center gap-2 rounded border border-ink px-4 py-2 disabled:opacity-60"
        disabled={saving}
      >
        保存する
        {saving && <Spinner />}
      </button>
    </form>
  );
}

export function SettingsScreen() {
  const { welcome, returnTo } = route.useSearch();

  return (
    <Screen title="設定">
      <SessionGate>
        {(session) =>
          session && (
            <>
              {welcome && (
                <p className="mt-4">表示名を確認してください。変えない場合は、このまま進めます。</p>
              )}
              {/* key を付けるのは、別のユーザーに切り替わったときに、前の人の入力を残さないため */}
              <UserNameForm key={session.user.id} currentName={session.user.name} />
            </>
          )
        }
      </SessionGate>
      {returnTo !== undefined && (
        <p className="mt-6">
          {/* Link でなく a にするのは、戻り先が型付きの経路でなく、parseReturnTo を通した同じオリジンのパスのため */}
          <a href={returnTo} className="underline">
            ログインする前の画面に戻る
          </a>
        </p>
      )}
      <p className="mt-6">
        <Link to="/cards" className="underline">
          手札置き場へ
        </Link>
      </p>
    </Screen>
  );
}
