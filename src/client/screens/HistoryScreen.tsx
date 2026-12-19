import { Link } from "@tanstack/react-router";
import { Spinner } from "../components/Spinner.tsx";
import { sessionExpiredMessage } from "../lib/cardsApi.ts";
import { formatClosedAt } from "../lib/formatClosedAt.ts";
import { HistoryApiError } from "../lib/historyApi.ts";
import { useHistory } from "../lib/useHistory.ts";
import { useRefetchSessionWhenExpired } from "../lib/useRefetchSessionWhenExpired.ts";

const subButtonClass =
  "rounded-2xl border border-ink/40 px-4 py-3 hover:bg-ink/10 disabled:opacity-60";

export function HistoryScreen() {
  const history = useHistory();
  const records = history.data?.pages.flatMap((page) => page.records);
  const total = history.data?.pages.at(-1)?.total;
  const expired = history.error instanceof HistoryApiError && history.error.status === 401;
  useRefetchSessionWhenExpired(expired);

  return (
    <>
      <Link
        to="/cards"
        className="inline-flex items-center gap-2 text-sm text-ink/70 hover:text-ink"
      >
        <span aria-hidden="true">←</span>
        手札置き場
      </Link>
      <div className="mt-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold">履歴</h1>
          {total !== undefined && <p className="mt-2 text-ink/70">{`囲んだ鍋 ${total}回`}</p>}
        </div>
        <img src="/pot.svg" alt="" width="88" height="70" className="shrink-0" />
      </div>

      {history.isPending && (
        <p role="status" className="mt-6 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {history.isError && !records && (
        <div className="mt-6 space-y-3">
          <p role="alert">{expired ? sessionExpiredMessage : "履歴を読み込めませんでした。"}</p>
          <button type="button" className={subButtonClass} onClick={() => history.refetch()}>
            もう一度読み込む
          </button>
        </div>
      )}
      {records?.length === 0 && (
        <p className="mt-6">まだ履歴がありません。没鍋を遊び終えると、ここに残ります。</p>
      )}
      {records && records.length > 0 && (
        <ul aria-label="参加した鍋" className="mt-6 space-y-3">
          {records.map(({ id, closedAt, dishes }, index) => (
            <li key={id}>
              {/* 先頭（いちばん新しい鍋）だけ枠をオレンジにするのは、デザインがそうしているため */}
              <Link
                to="/history/$recordId"
                params={{ recordId: id }}
                className={`block rounded-2xl border bg-ink/5 px-4 py-4 hover:border-accent focus-visible:border-accent ${
                  index === 0 ? "border-accent" : "border-ink/20"
                }`}
              >
                <p className="font-bold">{formatClosedAt(closedAt)}</p>
                {dishes.length === 0 ? (
                  <p className="mt-2 text-ink/70">一品なし</p>
                ) : (
                  <ol className="mt-3 flex flex-wrap gap-2 text-sm">
                    {dishes.map(({ round, title }) => (
                      <li
                        key={round}
                        className="break-words rounded-full bg-card px-3 py-1 font-bold text-card-ink"
                      >
                        {title}
                      </li>
                    ))}
                  </ol>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {history.isError && records && (
        <div className="mt-6 space-y-3">
          <p role="alert">
            {history.isFetchNextPageError
              ? "続きを読み込めませんでした。"
              : "最新の履歴を読み込めませんでした。"}
          </p>
          {!history.isFetchNextPageError && (
            <button type="button" className={subButtonClass} onClick={() => history.refetch()}>
              もう一度読み込む
            </button>
          )}
        </div>
      )}
      {history.hasNextPage && (
        <button
          type="button"
          className={`${subButtonClass} mt-6 flex w-full items-center justify-center gap-2`}
          disabled={history.isFetchingNextPage}
          onClick={() => history.fetchNextPage()}
        >
          もっと見る
          {history.isFetchingNextPage && <Spinner />}
        </button>
      )}
    </>
  );
}
