import { Link } from "@tanstack/react-router";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { LegalLinks } from "../components/LegalLinks.tsx";
import { SessionGate } from "../components/SessionGate.tsx";

const steps = [
  { title: "没ネタを持ち寄る", description: "没ネタを札に書いて、鍋に持ち込む" },
  { title: "裏向きのまま引き合う", description: "誰の札かは、鍋の中では分からない" },
  { title: "AIが一品に煮込む", description: "引かれた札から、ひとつの案ができあがる" },
];

const openPotClass =
  "block rounded-2xl bg-accent py-3.5 text-center text-lg font-bold text-accent-ink hover:brightness-110";
const outlineClass = "block rounded-2xl border px-4 py-3 text-center font-bold hover:bg-ink/10";

export function RootScreen() {
  return (
    <>
      <div className="rounded-3xl bg-panel px-4 py-3">
        <img
          src="/top-illustration.svg"
          alt=""
          width="480"
          height="530"
          className="mx-auto h-44 w-auto"
        />
      </div>
      <h1 className="mt-5 text-2xl font-bold">没ネタ、闇鍋で煮込みます。</h1>
      <p className="mt-3 text-sm text-ink/70">
        持ち寄った没ネタを裏向きのまま引き合い、AIがひとつの案に煮込みます。
      </p>

      <h2 className="mt-5 text-sm text-ink/70">遊び方</h2>
      <ol className="mt-3 space-y-2">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="flex items-center gap-4 rounded-2xl bg-card px-4 py-3 text-card-ink"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">
              {index + 1}
            </span>
            <div>
              <p className="font-bold">{step.title}</p>
              <p className="text-sm text-card-muted">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>

      {/* 固定の入れ物を本文の外に置くのは、本文の末尾に置くと、画面が低いときに、押すまでにスクロールが要るため */}
      <div className="h-44" aria-hidden="true" />
      <FixedActionBar>
        {/* 「没鍋を開く」を SessionGate の外に置くのは、ログイン状態に関係なく同じリンクで、確認中や確認失敗でも押せるようにするため。
            押した先の S-02 は未ログインでも開けるので、ログイン状態の確認を待つ必要がない */}
        <Link to="/pots/new" className={openPotClass}>
          没鍋を開く
        </Link>
        <SessionGate>
          {(session) =>
            session ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Link to="/cards" className={`${outlineClass} border-ink/40`}>
                  札を見る
                </Link>
                <Link to="/history" className={`${outlineClass} border-ink/40`}>
                  履歴を見る
                </Link>
              </div>
            ) : (
              <>
                <Link to="/login" className={`${outlineClass} mt-2 border-2 border-accent`}>
                  ログイン
                </Link>
                <p className="mt-2 text-center text-xs text-ink/70">
                  ログインすると、札を手札置き場に貯めておけます
                </p>
              </>
            )
          }
        </SessionGate>
        <LegalLinks />
      </FixedActionBar>
    </>
  );
}
