import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { isReadyToStart } from "../../shared/pot-ready.ts";
import { waitingTimeoutMinutes } from "../../shared/pot-settings.ts";
import type { PotMemberView, PotView } from "../../shared/pot-view.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { MyHand } from "../components/MyHand.tsx";
import { PotConnectionGate } from "../components/PotConnectionGate.tsx";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { firstGrapheme } from "../lib/firstGrapheme.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { potActionFailureMessage } from "../lib/potActionFailureMessage.ts";
import { startPot } from "../lib/potsApi.ts";
import { type SeatPosition, seatMembers } from "../lib/seatLayout.ts";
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

// Tailwind は、組み立てた文字列のクラス名を拾えないため、すべて書き出す
const avatarClass = {
  host: "bg-seat-host text-seat-host-ink",
  1: "bg-seat-1 text-panel-ink",
  2: "bg-seat-2 text-panel-ink",
  3: "bg-seat-3 text-panel-ink",
} as const;

// 左右の席は、パネルの端までの幅が狭いので、長い名前は折り返す。折り返さないと、パネルの外へはみ出る
const seatClass: Record<SeatPosition, { place: string; label: string }> = {
  top: { place: "left-1/2 top-[12.09%]", label: "bottom-full mb-2 w-72 text-center" },
  left: {
    place: "left-[10.77%] top-[48.6%]",
    label: "top-full mt-2 w-16 break-all text-center",
  },
  right: {
    place: "left-[89.23%] top-[48.6%]",
    label: "top-full mt-2 w-16 break-all text-center",
  },
  bottom: { place: "left-1/2 top-[86.51%]", label: "top-full mt-3 w-72 text-center" },
};

function seatName(member: PotMemberView) {
  return `${member.isMe ? "あなた" : member.nickname}${member.isHost ? "（奉行）" : ""}`;
}

function Seat({
  member,
  position,
  handSize,
}: {
  member: PotMemberView;
  position: SeatPosition;
  handSize: number;
}) {
  const side = position === "left" || position === "right";
  const color = member.isHost ? avatarClass.host : avatarClass[(member.seat % 4) as 1 | 2 | 3];
  return (
    <li
      data-position={position}
      className={`absolute size-10 -translate-x-1/2 -translate-y-1/2 ${seatClass[position].place}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-10 items-center justify-center rounded-full text-base font-bold ${color}`}
      >
        {firstGrapheme(member.nickname)}
      </span>
      <span
        className={`absolute left-1/2 -translate-x-1/2 text-xs text-panel-ink ${seatClass[position].label}`}
      >
        <span>{seatName(member)}</span>
        <span className={side ? "block text-panel-muted" : "ml-2"}>
          {member.handCount} / {handSize}枚
        </span>
      </span>
    </li>
  );
}

// 文字に panel-ink を使うのは、ダークで surface や ink が入れ替わっても、固定色のイラストの上で読めるため
function Table({ view }: { view: PotView }) {
  return (
    <div className="relative mx-auto mt-3 aspect-[390/430] w-full max-w-[390px] overflow-hidden rounded-3xl bg-panel">
      <img
        src="/waiting-table.svg"
        alt=""
        width="390"
        height="430"
        className="absolute inset-0 size-full"
      />
      <ul aria-label="参加者" className="absolute inset-0">
        {seatMembers(view.members).map(({ member, position }) => (
          <Seat key={member.seat} member={member} position={position} handSize={view.handSize} />
        ))}
      </ul>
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
      <Table view={view} />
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
