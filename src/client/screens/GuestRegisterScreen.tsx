import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { SessionCheckFailed } from "../components/SessionCheckFailed.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { handoverFailureMessage } from "../lib/handoverFailureMessage.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { claimHandover, fetchHandover, leaveAsGuest, PotsApiError } from "../lib/potsApi.ts";
import { useHandoverQueryKey } from "../lib/useHandoverQueryKey.ts";
import { useSessionCheck } from "../lib/useSessionCheck.ts";

const visibleTitleCount = 3;

const primaryButtonClass =
  "flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink enabled:cursor-pointer enabled:hover:brightness-110 disabled:opacity-50";

function Loading() {
  return (
    <p role="status" className="mt-4 flex items-center gap-2">
      <Spinner />
      読み込み中…
    </p>
  );
}

function Illustration() {
  return (
    <div className="mt-4 rounded-3xl bg-panel px-4 py-6">
      <img src="/handover-illustration.svg" alt="" className="mx-auto h-32 w-auto" />
    </div>
  );
}

function Unavailable({ message }: { message: string }) {
  return (
    <div className="mt-4">
      <p role="alert">{message}</p>
      <Link to="/" className="mt-3 inline-block font-bold underline">
        トップへ
      </Link>
    </div>
  );
}

function Claimed({ count }: { count: number }) {
  return (
    <>
      <Illustration />
      <h2 className="mt-6 text-3xl font-bold">引き継ぎました</h2>
      <p role="status" className="mt-2 text-ink/70">
        {count}枚の札を、手札置き場に引き継ぎました。
      </p>
      <Link
        to="/cards"
        className="mt-6 block rounded-2xl bg-accent py-4 text-center text-xl font-bold text-accent-ink hover:brightness-110"
      >
        手札置き場へ
      </Link>
    </>
  );
}

function TitleList({ titles }: { titles: string[] }) {
  const rest = titles.length - visibleTitleCount;
  return (
    <>
      <p className="mt-6 text-sm text-ink/70">引き継がれる札 {titles.length}枚</p>
      <ul aria-label="引き継がれる札" className="mt-2 flex flex-col gap-2">
        {titles.slice(0, visibleTitleCount).map((title, index) => (
          <li
            // 同じタイトルの札を作れるので、タイトルだけでは key が重なる
            // biome-ignore lint/suspicious/noArrayIndexKey: 並びが変わらない固定の一覧のため
            key={`${index}-${title}`}
            className="rounded-2xl bg-card px-5 py-4 font-bold text-card-ink"
          >
            {title}
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="mt-2 text-sm text-ink/70">ほか{rest}枚</p>}
    </>
  );
}

type ClaimBarProps = {
  count: number;
  accountName: string;
  failure: string | undefined;
  submitted: boolean;
  onClaim: () => void;
};

function ClaimBar({ count, accountName, failure, submitted, onClaim }: ClaimBarProps) {
  return (
    <>
      <div className="h-48" aria-hidden="true" />
      <FixedActionBar>
        {failure !== undefined && (
          <p role="alert" className="mb-2 text-sm">
            {failure}
          </p>
        )}
        <p className="mb-2 text-sm text-ink/70">「{accountName}」のアカウントに引き継ぎます。</p>
        <button type="button" disabled={submitted} onClick={onClaim} className={primaryButtonClass}>
          {count}枚を手札置き場に引き継ぐ
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}

function GuestBar({ potId }: { potId: string }) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  // 先に Cookie を消すのは、共用の端末に残ったゲストの Cookie で、次にログインした人へ、札を引き継がせないため
  async function leave() {
    if (leaving) {
      return;
    }
    setLeaving(true);
    await leaveAsGuest(potId);
    await navigate({ to: "/" });
  }

  return (
    <>
      <div className="h-72" aria-hidden="true" />
      <FixedActionBar>
        <LoginButtons returnTo={`/pots/${potId}/register`} skipWelcome />
        <button
          type="button"
          disabled={leaving}
          onClick={leave}
          className="mt-4 block w-full text-center underline enabled:cursor-pointer"
        >
          登録せずに終わる
        </button>
        <p className="mt-3 text-center text-sm text-ink/70">
          登録しない札は、鍋が閉じると消えます。
        </p>
      </FixedActionBar>
    </>
  );
}

function Handover() {
  const { potId, retry } = usePotConnection();
  const { session, sessionChecked, sessionCheckFailed, refetch } = useSessionCheck();
  const queryKey = useHandoverQueryKey();
  const queryClient = useQueryClient();
  const [claimed, setClaimed] = useState<number>();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため
  const [submitted, setSubmitted] = useState(false);
  const handover = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchHandover(potId, signal),
    enabled: sessionChecked && claimed === undefined,
    retry: false,
    gcTime: 0,
    // 取り直さないのは、引き継いだあとの取得が 404 になり、成功の表示が失敗に変わるため。
    // 回線の復帰（refetchOnReconnect）でも、引き継ぎの通信中に取り直しが走り、同じことが起きる
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  // 引き継ぎをこの画面で持ち、ClaimBar に持たせないのは、通信中に取得が失敗して ClaimBar が外れると、
  // mutate に渡した onSuccess が呼ばれず、成功後の処理が抜けるため
  const claiming = useMutation({ mutationFn: () => claimHandover(potId) });

  function claim() {
    if (submitted) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    claiming.mutate(undefined, {
      onSuccess: ({ count }) => {
        void queryClient.invalidateQueries({ queryKey: ["cards"] });
        setClaimed(count);
        // ログインしてから引き継ぐまでの間に切れた鍋との接続を、ユーザーとして張り直す
        retry();
      },
      onError: (error) => {
        setFailure(handoverFailureMessage(error));
        setSubmitted(false);
        // 期限切れのままだと、引き継ぐボタンが出続け、押し直しても 401 になるため
        if (error instanceof PotsApiError && error.status === 401) {
          refetch();
        }
      },
    });
  }

  if (claimed !== undefined) {
    return <Claimed count={claimed} />;
  }
  if (sessionCheckFailed) {
    return <SessionCheckFailed onRetry={() => refetch()} />;
  }
  if (!sessionChecked || handover.isPending) {
    return <Loading />;
  }
  if (handover.isError) {
    const { error } = handover;
    if (error instanceof PotsApiError && error.status === 409) {
      return (
        <Unavailable message="この鍋は、まだ引き継げません。結果になってからお試しください。" />
      );
    }
    if (error instanceof PotsApiError && error.status === 404) {
      return (
        <Unavailable message="札を引き継げません。この端末のゲストではないか、すでに引き継いだか、鍋が閉じています。" />
      );
    }
    return (
      <div className="mt-4">
        <p role="alert">引き継げる札を読み込めませんでした。</p>
        <button
          type="button"
          className="mt-2 rounded border border-ink px-4 py-2"
          onClick={() => void handover.refetch()}
        >
          もう一度読み込む
        </button>
      </div>
    );
  }

  const titles = handover.data.cards.map(({ title }) => title);
  return (
    <>
      <Illustration />
      <h2 className="mt-6 text-3xl font-bold">札を持ち帰りませんか</h2>
      <p className="mt-2 text-ink/70">
        アカウントを作ると、この鍋で作った札を手札置き場に引き継げます。
      </p>
      <TitleList titles={titles} />
      {session ? (
        <ClaimBar
          count={titles.length}
          accountName={session.user.name}
          failure={failure}
          submitted={submitted}
          onClaim={claim}
        />
      ) : (
        <GuestBar potId={potId} />
      )}
    </>
  );
}

// 鍋との接続の状態（PotConnectionGate）を使わないのは、ログインしてから引き継ぐまでの間、
// ゲストだった人は、ユーザーとして鍋の参加者でなく、鍋の読み出しが 404 になるため
export function GuestRegisterScreen() {
  return (
    <>
      <h1 className="sr-only">登録の案内</h1>
      <Handover />
    </>
  );
}
