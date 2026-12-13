import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CardDialog, type CardDialogTarget } from "../components/CardDialog.tsx";
import { Screen } from "../components/Screen.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";
import { CardsApiError, fetchCards } from "../lib/cardsApi.ts";

function StashContent() {
  const [target, setTarget] = useState<CardDialogTarget | null>(null);
  const cards = useInfiniteQuery({
    queryKey: ["cards"],
    // 再試行しないのは、既定だと失敗の表示まで数秒かかり、401 などの再試行しても直らない失敗も繰り返すため。
    // 「もう一度読み込む」で人が再試行できる
    retry: false,
    queryFn: ({ pageParam }) => fetchCards(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
  const items = cards.data?.pages.flatMap((page) => page.cards);
  const { refetch: refetchSession } = authClient.useSession();
  const expired = cards.error instanceof CardsApiError && cards.error.status === 401;
  useEffect(() => {
    // 取り直すのは、この失敗ではセッションの変化が通知されず、ログインが切れたままの画面が残るため
    if (expired) {
      refetchSession();
    }
  }, [expired, refetchSession]);

  return (
    <Screen title="手札置き場">
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          className="rounded border border-ink px-4 py-2"
          onClick={() => setTarget({ kind: "new" })}
        >
          札を作る
        </button>
        <Link to="/history" className="underline">
          履歴を見る
        </Link>
      </div>

      {cards.isPending && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {cards.isError && !items && (
        <div className="mt-4 space-y-2">
          <p role="alert">
            {expired
              ? "ログインが切れました。ログインし直してください。"
              : "札を読み込めませんでした。"}
          </p>
          <button
            type="button"
            className="rounded border border-ink px-4 py-2"
            onClick={() => cards.refetch()}
          >
            もう一度読み込む
          </button>
        </div>
      )}
      {items?.length === 0 && (
        <p className="mt-4">まだ札がありません。「札を作る」から、没ネタを貯めましょう。</p>
      )}
      {items && items.length > 0 && (
        <ul className="mt-4 space-y-3">
          {items.map((card) => (
            <li key={card.id} className="rounded border border-ink/30 bg-white p-4">
              <h2 className="break-words font-bold">{card.title}</h2>
              <p className="mt-1 break-words whitespace-pre-line">{card.description}</p>
              <p className="mt-2 text-sm">没になった理由</p>
              <p className="break-words whitespace-pre-line">{card.reason}</p>
              <button
                type="button"
                className="mt-3 rounded border border-ink/40 px-3 py-1 text-sm"
                aria-label={`${card.title}を編集`}
                onClick={() => setTarget({ kind: "edit", card })}
              >
                編集
              </button>
            </li>
          ))}
        </ul>
      )}
      {cards.isError && items && (
        <div className="mt-4 space-y-2">
          <p role="alert">
            {cards.isFetchNextPageError
              ? "続きを読み込めませんでした。"
              : "最新の札を読み込めませんでした。"}
          </p>
          {!cards.isFetchNextPageError && (
            <button
              type="button"
              className="rounded border border-ink px-4 py-2"
              onClick={() => cards.refetch()}
            >
              もう一度読み込む
            </button>
          )}
        </div>
      )}
      {cards.hasNextPage && (
        <button
          type="button"
          className="mt-4 flex items-center gap-2 rounded border border-ink px-4 py-2 disabled:opacity-60"
          disabled={cards.isFetchingNextPage}
          onClick={() => cards.fetchNextPage()}
        >
          もっと見る
          {cards.isFetchingNextPage && <Spinner />}
        </button>
      )}

      <CardDialog target={target} onClose={() => setTarget(null)} />
    </Screen>
  );
}

export function StashScreen() {
  const { data: session } = authClient.useSession();

  // key をユーザーの ID にするのは、ユーザーが直接入れ替わったとき、前の人の札が入ったモーダルの state が残るため
  return <StashContent key={session?.user.id} />;
}
