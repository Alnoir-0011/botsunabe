import { useQuery } from "@tanstack/react-query";
import { type MemberView, waitingTimeoutMinutes } from "../../shared/pot-settings.ts";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { fetchPotView, PotsApiError } from "../lib/potsApi.ts";
import { useToast } from "../lib/toast.ts";

function unavailableMessage(error: unknown) {
  if (error instanceof PotsApiError && error.status === 404) {
    return `この鍋を表示できません。開始されない鍋は、開いてから${waitingTimeoutMinutes}分で削除されます。削除されたか、この端末は参加していません。`;
  }
  return "鍋を読み込めませんでした。";
}

function MemberNotice({ view }: { view: MemberView }) {
  return (
    <div className="mt-4">
      <p>
        {view.hostName}の鍋に、「{view.nickname}」として参加しました。
      </p>
      <p className="mt-1 text-sm text-ink/70">
        {view.memberCount}/{view.capacity}
        人が参加しています。奉行が始めるまで、このままお待ちください。
      </p>
    </div>
  );
}

function InviteUrl({ inviteToken }: { inviteToken: string }) {
  const toast = useToast();
  const inviteUrl = `${window.location.origin}/join/${encodeURIComponent(inviteToken)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success("招待URLをコピーしました。");
    } catch {
      toast.error("コピーできませんでした。URLを選んでコピーしてください。");
    }
  }

  return (
    <div className="mt-4">
      <label htmlFor="invite-url">招待URL</label>
      <div className="mt-1 flex gap-2">
        <input
          id="invite-url"
          type="text"
          readOnly
          value={inviteUrl}
          className="min-w-0 flex-1 rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" className="rounded border border-ink px-4 py-2" onClick={copy}>
          コピー
        </button>
      </div>
      <p className="mt-1 text-sm text-ink/70">
        このURLを、一緒に遊ぶ人に送ってください。開始しない鍋は、{waitingTimeoutMinutes}
        分で削除されます。
      </p>
    </div>
  );
}

function PotContent({ potId }: { potId: string }) {
  const potView = useQuery({
    queryKey: ["pots", potId, "view"],
    queryFn: () => fetchPotView(potId),
    // retry しないのは、失敗の表示までに数秒かかるため。「もう一度読み込む」で人が再試行する
    retry: false,
  });

  // 取得済みの表示を残すのは、タブに戻った取り直しの一時的な失敗で、コピーする前のURLが消えるため。
  // 404 は鍋がもうないか参加していないので、取得済みでもエラーに切り替える
  const gone = potView.error instanceof PotsApiError && potView.error.status === 404;
  if (potView.data === undefined || gone) {
    if (potView.isPending) {
      return (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      );
    }
    return (
      <div className="mt-4">
        <p role="alert">{unavailableMessage(potView.error)}</p>
        <button
          type="button"
          className="mt-2 rounded border border-ink px-4 py-2"
          onClick={() => potView.refetch()}
        >
          もう一度読み込む
        </button>
      </div>
    );
  }
  return potView.data.role === "host" ? (
    <InviteUrl inviteToken={potView.data.inviteToken} />
  ) : (
    <MemberNotice view={potView.data} />
  );
}

export function WaitingScreen({ potId }: { potId: string }) {
  return (
    <Screen title="待合">
      <PotContent potId={potId} />
    </Screen>
  );
}
