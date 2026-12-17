import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CardsApiError, sessionExpiredMessage } from "../lib/cardsApi.ts";
import { handFailureMessage } from "../lib/handFailureMessage.ts";
import { bringCards } from "../lib/potsApi.ts";
import { useToast } from "../lib/toast.ts";
import { useHandQueryKey } from "../lib/useHandQueryKey.ts";
import { useRefetchSessionWhenExpired } from "../lib/useRefetchSessionWhenExpired.ts";
import { useStashCards } from "../lib/useStashCards.ts";
import { Spinner } from "./Spinner.tsx";

type PickerProps = {
  potId: string;
  remaining: number;
  broughtCardIds: ReadonlySet<string>;
  onDone: () => void;
};

const subButtonClass =
  "rounded-2xl border border-ink/40 px-4 py-3 hover:bg-ink/10 disabled:opacity-60";

function StashPicker({ potId, remaining, broughtCardIds, onDone }: PickerProps) {
  const cards = useStashCards();
  const [selected, setSelected] = useState<string[]>([]);
  const [failure, setFailure] = useState<string>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const items = cards.data?.pages.flatMap((page) => page.cards);
  const expired = cards.error instanceof CardsApiError && cards.error.status === 401;
  useRefetchSessionWhenExpired(expired);
  const handKey = useHandQueryKey();

  const bring = useMutation({
    mutationFn: (cardIds: string[]) => bringCards(potId, { cardIds }),
    // onDone をここに置かないのは、CardDialog と同じ理由（閉じて開き直したあとの結果で、新しいモーダルを閉じないため）
    onSuccess: (hand) => {
      toast.success("手札に持ち込みました。");
      queryClient.setQueryData(handKey, hand);
    },
    onError: (error) => setFailure(handFailureMessage(error)),
  });

  function toggle(cardId: string) {
    setSelected((current) =>
      current.includes(cardId) ? current.filter((id) => id !== cardId) : [...current, cardId],
    );
  }

  const full = selected.length >= remaining;
  return (
    <>
      <p className="mt-2 text-sm" aria-live="polite">
        あと{remaining}枚まで選べます（選択中 {selected.length}枚）
      </p>
      {cards.isPending && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          読み込み中…
        </p>
      )}
      {cards.isError && !items && (
        <div className="mt-4 space-y-3">
          <p role="alert">{expired ? sessionExpiredMessage : "札を読み込めませんでした。"}</p>
          <button type="button" className={subButtonClass} onClick={() => cards.refetch()}>
            もう一度読み込む
          </button>
        </div>
      )}
      {items?.length === 0 && (
        <p className="mt-4">手札置き場に札がありません。「札を作る」から作ってください。</p>
      )}
      {items && items.length > 0 && (
        <ul className="mt-4 space-y-3">
          {items.map((card) => {
            const brought = broughtCardIds.has(card.id);
            const checked = selected.includes(card.id);
            return (
              <li key={card.id} className="rounded-2xl bg-card px-4 py-3 text-card-ink">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1.5 size-5 shrink-0"
                    checked={checked}
                    disabled={brought || bring.isPending || (!checked && full)}
                    onChange={() => toggle(card.id)}
                  />
                  <span className="min-w-0">
                    <span className="block break-words font-bold">{card.title}</span>
                    <span className="block break-words whitespace-pre-line text-sm text-card-muted">
                      {card.description}
                    </span>
                    {brought && <span className="block text-sm">持ち込み済み</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {cards.hasNextPage && (
        <button
          type="button"
          className={`${subButtonClass} mt-4 flex w-full items-center justify-center gap-2`}
          disabled={cards.isFetchingNextPage}
          onClick={() => cards.fetchNextPage()}
        >
          もっと見る
          {cards.isFetchingNextPage && <Spinner />}
        </button>
      )}
      {cards.isError && items && <p role="alert">続きを読み込めませんでした。</p>}
      {failure !== undefined && (
        <p role="alert" className="mt-3">
          {failure}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="flex items-center gap-2 rounded border border-ink px-4 py-2 disabled:opacity-60"
          disabled={selected.length === 0 || bring.isPending}
          onClick={() => {
            setFailure(undefined);
            bring.mutate(selected, { onSuccess: onDone });
          }}
        >
          持ち込む
          {bring.isPending && <Spinner />}
        </button>
        <Dialog.Close className="rounded border border-ink/40 px-4 py-2" disabled={bring.isPending}>
          キャンセル
        </Dialog.Close>
      </div>
    </>
  );
}

type Props = Omit<PickerProps, "onDone"> & { open: boolean; onClose: () => void };

export function BringFromStashDialog({ open, onClose, ...picker }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-black/50" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-30 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-surface p-5 text-ink shadow-lg">
          <Dialog.Title className="font-display text-xl">手札置き場から選ぶ</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm">
            持ち込んだ時点の札の中身が、この鍋の手札に写されます。
          </Dialog.Description>
          {/* 開いている間だけ描くのは、閉じている間に、手札置き場の一覧を取りに行かないため */}
          <StashPicker {...picker} onDone={onClose} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
