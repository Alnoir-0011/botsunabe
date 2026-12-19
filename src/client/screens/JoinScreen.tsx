import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { type SyntheticEvent, useState } from "react";
import type { InviteView } from "../../shared/pot-settings.ts";
import { parseUserName, type UserNameError } from "../../shared/user-name.ts";
import { LegalConsentNote } from "../components/LegalConsentNote.tsx";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { NicknameField } from "../components/NicknameField.tsx";
import { Screen } from "../components/Screen.tsx";
import { SessionCheckFailed } from "../components/SessionCheckFailed.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { fetchInvite, fetchMembership, joinPot, PotsApiError } from "../lib/potsApi.ts";
import { useSessionCheck } from "../lib/useSessionCheck.ts";

const route = getRouteApi("/join/$inviteToken");

const primaryButtonClass =
  "flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 text-lg font-bold text-accent-ink hover:brightness-110 disabled:opacity-60";

function joinFailureMessage(error: unknown) {
  if (error instanceof PotsApiError && error.status === 429) {
    return "短い間に参加しようとしすぎています。しばらく待ってから、もう一度お試しください。";
  }
  if (error instanceof PotsApiError && error.status === 409) {
    return "参加できませんでした。人数がいっぱいか、すでに始まっています。";
  }
  if (error instanceof PotsApiError && error.status === 404) {
    return "この招待URLでは参加できません。";
  }
  if (error instanceof PotsApiError && error.status === 400) {
    return "ニックネームを確かめて、もう一度お試しください。";
  }
  return "参加できませんでした。もう一度お試しください。";
}

function Loading() {
  return (
    <p role="status" className="mt-4 flex items-center gap-2">
      <Spinner />
      読み込み中…
    </p>
  );
}

function LoadFailure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const gone = error instanceof PotsApiError && error.status === 404;
  return (
    <div className="mt-4">
      <p role="alert">
        {gone
          ? "この招待URLは使えません。URLが違うか、開始されないまま削除された鍋です。"
          : "招待を読み込めませんでした。"}
      </p>
      {!gone && (
        <button
          type="button"
          className="mt-2 rounded border border-ink px-4 py-2"
          onClick={onRetry}
        >
          もう一度読み込む
        </button>
      )}
    </div>
  );
}

function PotSummary({ invite }: { invite: InviteView }) {
  return (
    <p className="mt-4">
      {invite.hostName}の鍋に招待されています。（{invite.memberCount}/{invite.capacity}人）
    </p>
  );
}

function JoinForm({ invite, inviteToken }: { invite: InviteView; inviteToken: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, sessionChecked, sessionCheckFailed, asGuest, refetch } = useSessionCheck();
  const [nickname, setNickname] = useState("");
  const [nicknameError, setNicknameError] = useState<UserNameError>();
  const [failure, setFailure] = useState<string>();

  // isPending を使わないのは、useMutation の状態の反映が次の描画まで遅れ、素早く2回押すと参加者が2人できるため
  const [submitted, setSubmitted] = useState(false);
  const joining = useMutation({
    mutationFn: (input: { nickname?: string }) => joinPot(invite.potId, { inviteToken, ...input }),
    onError: (error) => {
      setFailure(joinFailureMessage(error));
      setSubmitted(false);
      if (error instanceof PotsApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["invites", inviteToken] });
      }
    },
  });

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (submitted) {
      return;
    }
    setFailure(undefined);
    const parsed = asGuest ? parseUserName(nickname) : undefined;
    setNicknameError(parsed && "error" in parsed ? parsed.error : undefined);
    if (parsed && "error" in parsed) {
      return;
    }
    setSubmitted(true);
    joining.mutate(parsed && "name" in parsed ? { nickname: parsed.name } : {}, {
      // mutate のコールバックに置くのは、画面を離れたあとに完了した結果で、別の画面へ移さないため。
      // replace で移るのは、戻るボタンで招待URLに戻り、招待トークンが履歴に残らないようにするため
      onSuccess: ({ potId }) => {
        void navigate({ to: "/pots/$potId", params: { potId }, replace: true });
      },
    });
  }

  return (
    <form className="mt-4 space-y-5" onSubmit={submit}>
      {sessionCheckFailed && <SessionCheckFailed onRetry={() => refetch()} />}
      {session && <p>「{session.user.name}」として参加します。</p>}
      {asGuest && (
        <NicknameField
          value={nickname}
          onChange={setNickname}
          readOnly={submitted}
          error={nicknameError}
        />
      )}
      {failure !== undefined && <p role="alert">{failure}</p>}
      <LegalConsentNote action="参加する" />
      <button type="submit" className={primaryButtonClass} disabled={submitted || !sessionChecked}>
        参加する
        {(submitted || !sessionChecked) && <Spinner />}
      </button>
      {asGuest && (
        <div>
          <p className="text-sm text-ink/70">アカウントで参加することもできます。</p>
          <LoginButtons returnTo={`/join/${inviteToken}`} />
        </div>
      )}
    </form>
  );
}

function JoinBody({ invite, inviteToken }: { invite: InviteView; inviteToken: string }) {
  // 参加の判定を、招待の取得とは別にするのは、ゲストの Cookie が、鍋の経路（/api/pots/<potId>）にしか送られないため。
  // 参加済みの人にも、満員や開始済みでなく、部屋へ戻る案内を出す
  const membership = useQuery({
    queryKey: ["invites", inviteToken, "membership"],
    queryFn: () => fetchMembership(invite.potId),
    retry: false,
    // 0 にするのは、参加した直後の「未参加」の結果が残り、あとで招待URLを開き直したときに、一瞬だけ参加の入力欄が出るため
    gcTime: 0,
  });

  if (membership.isPending) {
    return <Loading />;
  }
  // data が空のときだけ失敗にするのは、取得済みで再取得だけ失敗しても status が error になり、入力中のフォームが消えるため
  if (membership.isError && membership.data === undefined) {
    return <LoadFailure error={membership.error} onRetry={() => membership.refetch()} />;
  }
  if (membership.data) {
    return (
      <div className="mt-4 space-y-4">
        <p>すでに参加しています。</p>
        <Link
          to="/pots/$potId"
          params={{ potId: invite.potId }}
          replace
          className={primaryButtonClass}
        >
          部屋に戻る
        </Link>
      </div>
    );
  }
  if (invite.status === "full") {
    return <p className="mt-4">この鍋は、人数がいっぱいです。</p>;
  }
  if (invite.status === "started") {
    return <p className="mt-4">この鍋は、すでに始まっています。</p>;
  }
  return <JoinForm invite={invite} inviteToken={inviteToken} />;
}

export function JoinScreen() {
  const { inviteToken } = route.useParams();
  const invite = useQuery({
    queryKey: ["invites", inviteToken],
    queryFn: () => fetchInvite(inviteToken),
    // retry しないのは、失敗の表示までに数秒かかるため。「もう一度読み込む」で人が再試行する
    retry: false,
  });

  // 取得済みでも、取り直しで 404 になれば、鍋がもうないので、エラーに切り替える
  const gone = invite.error instanceof PotsApiError && invite.error.status === 404;
  // 取得済みの表示を残すのは、参加者がニックネームを入力中に、取り直しの一時的な失敗で入力欄が消えるため
  const showFailure = invite.isError && (invite.data === undefined || gone);

  return (
    <Screen title="参加">
      {invite.isPending && <Loading />}
      {showFailure && <LoadFailure error={invite.error} onRetry={() => invite.refetch()} />}
      {invite.data && !gone && (
        <>
          <PotSummary invite={invite.data} />
          <JoinBody invite={invite.data} inviteToken={inviteToken} />
        </>
      )}
    </Screen>
  );
}
