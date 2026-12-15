import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CardDialog, type CardDialogTarget } from "../components/CardDialog.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";
import {
  type Card,
  CardsApiError,
  deleteCard,
  fetchCards,
  sessionExpiredMessage,
} from "../lib/cardsApi.ts";
import { useToast } from "../lib/toast.ts";

const outlineAccentClass =
  "rounded-2xl border-2 border-accent px-4 py-4 text-center text-lg font-bold hover:bg-accent/10";
const subButtonClass =
  "rounded-2xl border border-ink/40 px-4 py-3 hover:bg-ink/10 disabled:opacity-60";
const cardActionClass =
  "rounded-lg px-3 py-2 font-bold text-card-action hover:bg-card-action/10 disabled:opacity-60";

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
  const total = cards.data?.pages.at(-1)?.total;
  const { refetch: refetchSession } = authClient.useSession();
  const expired = cards.error instanceof CardsApiError && cards.error.status === 401;
  useEffect(() => {
    // 取り直すのは、この失敗ではセッションの変化が通知されず、ログインが切れたままの画面が残るため
    if (expired) {
      refetchSession();
    }
  }, [expired, refetchSession]);

  const queryClient = useQueryClient();
  const toast = useToast();
  const [deleteFailure, setDeleteFailure] = useState<{ cardId: string; message: string }>();
  const remove = useMutation({
    mutationFn: async (card: Card) => {
      // 404 を成功とみなすのは、ほかのタブですでに削除されていて、したかったことは済んでいるため
      await deleteCard(card.id).catch((error) => {
        if (!(error instanceof CardsApiError && error.status === 404)) {
          throw error;
        }
      });
    },
  });

  function confirmAndDelete(card: Card) {
    if (!window.confirm(`「${card.title}」を削除しますか？`)) {
      return;
    }
    setDeleteFailure(undefined);
    remove.mutate(card, {
      onSuccess: () => {
        toast.success("削除しました。");
        // await しないのは、読み込み済みの全ページを順に取り直す間、トーストが出ないため
        void queryClient.invalidateQueries({ queryKey: ["cards"] });
      },
      onError: (error) => {
        if (error instanceof CardsApiError && error.status === 401) {
          setDeleteFailure({ cardId: card.id, message: sessionExpiredMessage });
          refetchSession();
          return;
        }
        setDeleteFailure({
          cardId: card.id,
          message: "削除できませんでした。もう一度お試しください。",
        });
      },
    });
  }

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl">手札置き場</h1>
          {total !== undefined && <p className="mt-2 text-ink/70">{`貯めてある札 ${total}枚`}</p>}
          <Link
            to="/history"
            className="mt-4 inline-flex rounded-full border border-ink/40 px-5 py-2.5 hover:bg-ink/10"
          >
            履歴を見る →
          </Link>
        </div>
        <img src="/pot.svg" alt="" width="88" height="70" className="mt-1 shrink-0" />
      </div>
      <button
        type="button"
        className={`${outlineAccentClass} mt-6 w-full`}
        onClick={() => setTarget({ kind: "new" })}
      >
        <span aria-hidden="true">＋</span> 札を作る
      </button>
      <p className="mt-3 text-sm text-ink/70">札の内容は、煮込むときにOpenAIへ送られます</p>

      {cards.isPending && (
        <p role="status" className="mt-6 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {cards.isError && !items && (
        <div className="mt-6 space-y-3">
          <p role="alert">{expired ? sessionExpiredMessage : "札を読み込めませんでした。"}</p>
          <button type="button" className={subButtonClass} onClick={() => cards.refetch()}>
            もう一度読み込む
          </button>
        </div>
      )}
      {items?.length === 0 && (
        <p className="mt-6">まだ札がありません。「札を作る」から、没ネタを貯めましょう。</p>
      )}
      {items && items.length > 0 && (
        <ul className="mt-6 space-y-4">
          {items.map((card) => (
            <li
              key={card.id}
              className="rounded-2xl bg-card px-6 py-5 text-card-ink ring-1 ring-black/10"
            >
              <h2 className="break-words text-xl font-bold">{card.title}</h2>
              <p className="mt-2 break-words whitespace-pre-line text-card-muted">
                {card.description}
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  className={cardActionClass}
                  aria-label={`${card.title}を編集`}
                  onClick={() => setTarget({ kind: "edit", card })}
                >
                  編集
                </button>
                <button
                  type="button"
                  className={cardActionClass}
                  aria-label={`${card.title}を削除`}
                  disabled={remove.isPending}
                  onClick={() => confirmAndDelete(card)}
                >
                  削除
                </button>
              </div>
              {deleteFailure?.cardId === card.id && (
                <p role="alert" className="mt-2">
                  {deleteFailure.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {cards.isError && items && (
        <div className="mt-6 space-y-3">
          <p role="alert">
            {cards.isFetchNextPageError
              ? "続きを読み込めませんでした。"
              : "最新の札を読み込めませんでした。"}
          </p>
          {!cards.isFetchNextPageError && (
            <button type="button" className={subButtonClass} onClick={() => cards.refetch()}>
              もう一度読み込む
            </button>
          )}
        </div>
      )}
      {cards.hasNextPage && (
        <button
          type="button"
          className={`${subButtonClass} mt-6 flex w-full items-center justify-center gap-2`}
          disabled={cards.isFetchingNextPage}
          onClick={() => cards.fetchNextPage()}
        >
          もっと見る
          {cards.isFetchingNextPage && <Spinner />}
        </button>
      )}
      {/* 固定の入れ物を一覧の外に置くのは、一覧の末尾に置くと、札が増えるほど、押すまでにスクロールと「もっと見る」が要るため */}
      <div className="h-24" aria-hidden="true" />
      <div className="fixed inset-x-0 bottom-0 z-10 bg-surface pt-3">
        <div className="mx-auto max-w-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Link
            to="/pots/new"
            className="block rounded-2xl bg-accent py-4 text-center text-xl font-bold text-accent-ink hover:brightness-110"
          >
            没鍋を開く
          </Link>
        </div>
      </div>

      <CardDialog target={target} onClose={() => setTarget(null)} />
    </>
  );
}

export function StashScreen() {
  const { data: session } = authClient.useSession();

  // key をユーザーの ID にするのは、ユーザーが直接入れ替わったとき、前の人の札が入ったモーダルの state が残るため
  return <StashContent key={session?.user.id} />;
}
