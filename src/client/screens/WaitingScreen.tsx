import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { isReadyToStart } from "../../shared/pot-ready.ts";
import { waitingTimeoutMinutes } from "../../shared/pot-settings.ts";
import type { PotView } from "../../shared/pot-view.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { MyHand } from "../components/MyHand.tsx";
import { PotConnectionGate } from "../components/PotConnectionGate.tsx";
import { PotTable } from "../components/PotTable.tsx";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { potActionFailureMessage } from "../lib/potActionFailureMessage.ts";
import { startPot } from "../lib/potsApi.ts";
import { useToast } from "../lib/toast.ts";
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";

const unavailableMessage = `この鍋を表示できません。開始されない鍋は、開いてから${waitingTimeoutMinutes}分で削除されます。削除されたか、この端末は参加していません。`;

function useInviteUrl(inviteToken: string | undefined) {
  const toast = useToast();
  const inviteUrl =
    inviteToken === undefined
      ? undefined
      : `${window.location.origin}/join/${encodeURIComponent(inviteToken)}`;

  async function copy() {
    if (inviteUrl === undefined) {
      return;
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success("招待URLをコピーしました。");
    } catch {
      toast.error("コピーできませんでした。URLを選んでコピーしてください。");
    }
  }

  return { inviteUrl, copy };
}

function InviteUrlField({ inviteUrl }: { inviteUrl: string }) {
  return (
    <div className="mt-4">
      <label htmlFor="invite-url">招待URL</label>
      <input
        id="invite-url"
        type="text"
        readOnly
        value={inviteUrl}
        className="mt-1 w-full rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink"
        onFocus={(event) => event.currentTarget.select()}
      />
      <p className="mt-1 text-sm text-ink/70">
        このURLを、一緒に遊ぶ人に送ってください。開始しない鍋は、{waitingTimeoutMinutes}
        分で削除されます。
      </p>
    </div>
  );
}

const isViewReady = (view: PotView) =>
  isReadyToStart({
    handCounts: view.members.map((member) => member.handCount),
    capacity: view.capacity,
    handSize: view.handSize,
  });

function Summary({ view, onCopy }: { view: PotView; onCopy: (() => void) | undefined }) {
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <p aria-live="polite" className="text-sm text-ink/70">
        {view.members.length} / {view.capacity}人{isViewReady(view) && "、手札がそろいました"}
      </p>
      {onCopy && (
        <button
          type="button"
          className="min-h-8 shrink-0 rounded-full border-[1.5px] border-ink/40 px-3 text-xs"
          onClick={onCopy}
        >
          招待URLをコピー
        </button>
      )}
    </div>
  );
}

function StartButton({ ready }: { ready: boolean }) {
  const { potId } = usePotConnection();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため
  const [submitted, setSubmitted] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  useRetryWhenStuck(succeeded);
  const starting = useMutation({
    mutationFn: () => startPot(potId),
    onSuccess: () => setSucceeded(true),
    onError: (error) => {
      setFailure(potActionFailureMessage(error));
      setSubmitted(false);
    },
  });

  function start() {
    if (submitted) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    // 成功しても submitted を戻さないのは、全員の画面が、サーバーからの配信で S-05 へ切り替わるため
    starting.mutate();
  }

  return (
    <>
      <div className="h-32" aria-hidden="true" />
      <FixedActionBar>
        {failure !== undefined && (
          <p role="alert" className="mb-2 text-sm">
            {failure}
          </p>
        )}
        <button
          type="button"
          disabled={!ready || submitted}
          onClick={start}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink disabled:opacity-50"
        >
          開始
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}

function Room({ view }: { view: PotView }) {
  const { inviteUrl, copy } = useInviteUrl(view.role === "host" ? view.inviteToken : undefined);
  return (
    <>
      <Summary view={view} onCopy={inviteUrl === undefined ? undefined : copy} />
      {inviteUrl !== undefined && <InviteUrlField inviteUrl={inviteUrl} />}
      <PotTable
        members={view.members}
        seatInfo={(member) => ({ detail: `${member.handCount} / ${view.handSize}枚` })}
      />
      <MyHand view={view} />
      {inviteUrl !== undefined && <StartButton ready={isViewReady(view)} />}
    </>
  );
}

export function WaitingScreen() {
  return (
    <Screen title="待合">
      <PotConnectionGate unavailableMessage={unavailableMessage}>
        {(view) => <Room view={view} />}
      </PotConnectionGate>
    </Screen>
  );
}
