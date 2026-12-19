import { Link } from "@tanstack/react-router";
import type { PotView } from "../../shared/pot-view.ts";
import { seasoningLabels } from "../../shared/seasoning.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { PotConnectionGate } from "../components/PotConnectionGate.tsx";
import { UsedCard } from "../components/UsedCard.tsx";
import { authClient } from "../lib/authClient.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";

type ResultView = Extract<PotView, { stage: "result" }>;

const unavailableMessage = "この鍋を表示できません。削除されたか、この端末は参加していません。";

// 離れる操作を全員に出すのは、鍋を閉じるのが奉行でなく、全員が離れたとき（またはしばらくたったとき）だから。
// 履歴をログイン中だけにするのは、履歴が、ログインユーザーの参加記録だから（ゲストには、トップへだけ）
function LeaveBar() {
  const { data: session } = authClient.useSession();
  const { potId } = usePotConnection();
  return (
    <>
      <div className={session?.user ? "h-32" : "h-48"} aria-hidden="true" />
      <FixedActionBar>
        <p className="mb-2 text-sm text-ink/70">全員がこの画面を離れると、鍋は閉じます。</p>
        {!session?.user && (
          <Link
            to="/pots/$potId/register"
            params={{ potId }}
            className="mb-3 block rounded-2xl border-2 border-accent py-3 text-center text-lg font-bold hover:bg-accent/10"
          >
            札を持ち帰る
          </Link>
        )}
        <div className="flex gap-3">
          <Link
            to="/"
            className="block flex-1 rounded-2xl bg-accent py-4 text-center text-xl font-bold text-accent-ink hover:brightness-110"
          >
            トップへ
          </Link>
          {session?.user && (
            <Link
              to="/history"
              className="block flex-1 rounded-2xl border border-ink/40 py-4 text-center text-xl font-bold hover:bg-ink/10"
            >
              履歴
            </Link>
          )}
        </div>
      </FixedActionBar>
    </>
  );
}

function Result({ view }: { view: ResultView }) {
  // 最後のラウンドが一品なしのときは、使われた札がないので出さない（取りに行くと 409 になる）。
  // 最後の分だけ出すのは、使われた札の API が、現在のラウンドの分しか返さないため
  const lastDish = view.results.at(-1)?.dish ?? null;
  return (
    <>
      <div className="mt-4 rounded-3xl bg-panel px-4 py-6">
        <img src="/waiting-table.svg" alt="" className="mx-auto h-40 w-auto" />
      </div>
      <h2 className="mt-6 text-3xl font-bold">完成品一覧</h2>
      <p className="mt-1 text-ink/70">全{view.rounds}ラウンドの没鍋</p>
      <ol aria-label="全ラウンドの一品" className="mt-4 flex flex-col gap-3">
        {view.results.map(({ round, seasoning, dish }) => (
          <li
            key={round}
            className={
              dish === null
                ? "rounded-2xl border-2 border-dashed border-ink/40 p-5"
                : "rounded-2xl bg-card p-5 text-card-ink"
            }
          >
            <p className={`text-sm font-bold ${dish === null ? "text-ink/70" : "text-accent"}`}>
              ラウンド{round} ・ 味付け：{seasoningLabels[seasoning]}
            </p>
            {dish === null ? (
              <>
                <h3 className="mt-1 text-xl font-bold text-ink/80">焦げ（一品なし）</h3>
                <p className="mt-1 text-ink/70">煮込み直しでも焦げたため、このラウンドは一品なし</p>
              </>
            ) : (
              <>
                <h3 className="mt-1 text-xl font-bold">{dish.title}</h3>
                <p className="mt-1">{dish.tagline}</p>
              </>
            )}
          </li>
        ))}
      </ol>
      {lastDish !== null && (
        <UsedCard round={view.round.number} heading="最後の一品に使われた、あなたの札" />
      )}
      <LeaveBar />
    </>
  );
}

export function ResultScreen() {
  return (
    <>
      <h1 className="sr-only">結果</h1>
      <PotConnectionGate unavailableMessage={unavailableMessage}>
        {(view) => (view.stage === "result" ? <Result view={view} /> : null)}
      </PotConnectionGate>
    </>
  );
}
