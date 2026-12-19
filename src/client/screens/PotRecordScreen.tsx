import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { DishDetails } from "../components/DishDetails.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";
import { sessionExpiredMessage } from "../lib/cardsApi.ts";
import { formatClosedDate } from "../lib/formatClosedAt.ts";
import { fetchPotRecord, HistoryApiError } from "../lib/historyApi.ts";
import { useRefetchSessionWhenExpired } from "../lib/useRefetchSessionWhenExpired.ts";

const route = getRouteApi("/_authed/history/$recordId");

export function PotRecordScreen() {
  const { recordId } = route.useParams();
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "";
  // ユーザーの ID をキーに入れるのは、別タブのログインで利用者が入れ替わっても、前の利用者の記録を見せないため
  const record = useQuery({
    queryKey: ["history", userId, recordId],
    // セッションが届くまで取得しないのは、ID が空のキーで取得して、届いたあとにキーが変わり、取り直しになるため
    enabled: userId !== "",
    queryFn: ({ signal }) => fetchPotRecord(recordId, signal),
    // 再試行しないのは、404 や 401 が再試行で直らず、失敗の表示まで数秒かかるため。「もう一度読み込む」で人が再試行する
    retry: false,
  });
  const status = record.error instanceof HistoryApiError ? record.error.status : undefined;
  useRefetchSessionWhenExpired(status === 401);

  return (
    <>
      <Link
        to="/history"
        className="inline-flex items-center gap-2 text-sm text-ink/70 hover:text-ink"
      >
        <span aria-hidden="true">←</span>
        履歴
      </Link>
      {/* 読み込めるまでは日付が分からないので、見出しは「鍋の記録」にする */}
      <h1 className="mt-6 text-3xl font-bold">
        {record.data ? `${formatClosedDate(record.data.closedAt)}の鍋` : "鍋の記録"}
      </h1>
      {record.isPending && (
        <p role="status" className="mt-6 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {record.isError && status === 404 && (
        <p role="alert" className="mt-6">
          この鍋の記録は表示できません。存在しないか、あなたが参加していない鍋です。
        </p>
      )}
      {record.isError && status !== 404 && (
        <div className="mt-6 space-y-3">
          <p role="alert">
            {status === 401 ? sessionExpiredMessage : "鍋の記録を読み込めませんでした。"}
          </p>
          <button
            type="button"
            className="rounded-2xl border border-ink/40 px-4 py-3 hover:bg-ink/10"
            onClick={() => record.refetch()}
          >
            もう一度読み込む
          </button>
        </div>
      )}
      {record.data && (
        <>
          <h2 className="mt-6 font-bold text-accent">できた一品</h2>
          {record.data.dishes.length === 0 && (
            <p className="mt-3">この鍋では、一品ができませんでした。</p>
          )}
          <ol aria-label="できた一品" className="mt-3 flex flex-col gap-4">
            {record.data.dishes.map(({ round, usedCard, ...dish }) => (
              <li key={round} className="rounded-3xl bg-card px-5 py-5 text-card-ink">
                <p className="text-sm font-bold text-card-action">{`ラウンド${round}`}</p>
                <DishDetails dish={dish} Heading="h3" />
                {usedCard && (
                  <div className="mt-5 border-t border-dashed border-card-ink/30 pt-4">
                    <p className="text-sm font-bold text-card-action">使われた自分の札</p>
                    <p className="mt-1 break-words font-bold">{usedCard.title}</p>
                    <p className="mt-1 break-words whitespace-pre-line text-card-muted">
                      {usedCard.description}
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {record.data.dishes.length > 0 && (
            <p className="mt-4 text-sm text-ink/70">ほかの人の札は記録に残りません</p>
          )}
        </>
      )}
    </>
  );
}
