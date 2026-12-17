import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { CardInput } from "../../shared/card.ts";
import type { HandCardView } from "../../shared/pot-hand.ts";
import type { PotView } from "../../shared/pot-view.ts";
import { authClient } from "../lib/authClient.ts";
import { createCard } from "../lib/cardsApi.ts";
import { handFailureMessage } from "../lib/handFailureMessage.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import {
  bringCards,
  fetchHand,
  PotsApiError,
  removeHandCard,
  updateHandCard,
} from "../lib/potsApi.ts";
import { useToast } from "../lib/toast.ts";
import { useHandQueryKey } from "../lib/useHandQueryKey.ts";
import { BringFromStashDialog } from "./BringFromStashDialog.tsx";
import { CardDialog, type CardDialogTarget } from "./CardDialog.tsx";
import { Spinner } from "./Spinner.tsx";

const actionButtonClass =
  "h-11 rounded-xl border-2 border-ink/40 text-sm hover:bg-ink/10 disabled:opacity-50";

export function MyHand({ view }: { view: PotView }) {
  const { potId } = usePotConnection();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState<CardDialogTarget | null>(null);
  const [removeFailure, setRemoveFailure] = useState<{ handId: string; message: string }>();

  const me = view.members.find((member) => member.isMe);
  const handCount = me?.handCount ?? 0;
  const remaining = Math.max(view.handSize - handCount, 0);
  const handKey = useHandQueryKey();
  const hand = useQuery({
    queryKey: handKey,
    queryFn: ({ signal }) => fetchHand(potId, signal),
    retry: false,
  });
  const loadedCount = hand.data?.length;
  // 取り直すのは、ほかの端末での持ち込みや取り消しで枚数が変わったとき、WebSocket の通知で知るため。
  // 取り直す条件を枚数の食い違いにするのは、自分の操作で一覧を置き換えたあとに、同じ内容を取り直さないため
  useEffect(() => {
    if (loadedCount !== undefined && loadedCount !== handCount) {
      void queryClient.invalidateQueries({ queryKey: handKey });
    }
  }, [loadedCount, handCount, handKey, queryClient]);

  const remove = useMutation({ mutationFn: (handId: string) => removeHandCard(potId, handId) });

  function removeCard(card: HandCardView) {
    setRemoveFailure(undefined);
    remove.mutate(card.id, {
      onSuccess: () => {
        toast.success("手札から外しました。");
        queryClient.setQueryData<HandCardView[]>(handKey, (current) =>
          current?.filter((entry) => entry.id !== card.id),
        );
      },
      onError: (error) => {
        // 404 を成功とみなすのは、ほかの端末ですでに外されていて、したかったことは済んでいるため
        if (error instanceof PotsApiError && error.status === 404) {
          void queryClient.invalidateQueries({ queryKey: handKey });
          return;
        }
        setRemoveFailure({ handId: card.id, message: handFailureMessage(error, "change") });
      },
    });
  }

  // ゲストの札を手札置き場へ保存しないのは、登録（F-13）のときに、ゲストが引き継ぐかを決めるため
  async function saveAsGuest(input: CardInput) {
    queryClient.setQueryData(handKey, await bringCards(potId, { cards: [input] }));
    return "手札に持ち込みました。";
  }

  // 保存だけ成功したときに、エラーにして画面に残さないのは、やり直すと同じ札が手札置き場に2枚できるため
  async function saveAsUser(input: CardInput) {
    const created = await createCard(input);
    try {
      queryClient.setQueryData(handKey, await bringCards(potId, { cardIds: [created.id] }));
    } catch (error) {
      toast.error(
        `手札置き場には保存しました。手札には持ち込めませんでした。${handFailureMessage(error)}`,
      );
      return null;
    }
    return "手札に持ち込みました。";
  }

  async function saveEdit(card: HandCardView, input: CardInput) {
    try {
      queryClient.setQueryData(handKey, await updateHandCard(potId, card.id, input));
    } catch (error) {
      // 取り直すのは、手札の更新だけ成功して手札置き場の更新に失敗したとき、一覧が編集前のままになるため
      void queryClient.invalidateQueries({ queryKey: handKey });
      throw error;
    }
    return "手札を更新しました。";
  }

  const loggedIn = !sessionPending && session !== null && session !== undefined;
  const brought = new Set(
    (hand.data ?? []).flatMap((card) => (card.sourceCardId === null ? [] : [card.sourceCardId])),
  );

  return (
    <>
      {me && (
        <p className="mt-4 text-sm font-bold">
          自分の手札 {me.handCount} / {view.handSize}枚
        </p>
      )}
      {hand.isError && !hand.data && (
        <div className="mt-3 space-y-2">
          <p role="alert">手札を読み込めませんでした。</p>
          <button
            type="button"
            className="rounded border border-ink px-4 py-2"
            onClick={() => hand.refetch()}
          >
            もう一度読み込む
          </button>
        </div>
      )}
      {hand.isPending && (
        // role="status" にしないのは、接続の状態の表示（role="status"）と、読み上げが重なるため
        <p className="mt-3 flex items-center gap-2">
          <Spinner />
          手札を読み込み中…
        </p>
      )}
      {hand.data && hand.data.length > 0 && (
        <ul aria-label="自分の手札" className="mt-3 space-y-3">
          {hand.data.map((card) => (
            <li
              key={card.id}
              className="rounded-2xl bg-card px-4 py-3 text-card-ink ring-1 ring-black/10"
            >
              <h3 className="break-words font-bold">{card.title}</h3>
              <p className="mt-1 break-words whitespace-pre-line text-sm text-card-muted">
                {card.description}
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  className="rounded-lg px-3 py-2 text-sm font-bold text-card-action hover:bg-card-action/10"
                  aria-label={`${card.title}を編集`}
                  onClick={() =>
                    setCreating({
                      kind: "custom",
                      initial: {
                        title: card.title,
                        description: card.description,
                        reason: card.reason,
                      },
                      note:
                        card.sourceCardId === null
                          ? undefined
                          : "手札置き場の元の札も、変えた項目だけ同じ内容に更新されます。",
                      save: (input) => saveEdit(card, input),
                      failureMessage: (error) => handFailureMessage(error, "change"),
                    })
                  }
                >
                  編集
                </button>
                <button
                  type="button"
                  className="rounded-lg px-3 py-2 text-sm font-bold text-card-action hover:bg-card-action/10 disabled:opacity-60"
                  aria-label={`${card.title}を外す`}
                  disabled={remove.isPending}
                  onClick={() => removeCard(card)}
                >
                  外す
                </button>
              </div>
              {removeFailure?.handId === card.id && (
                <p role="alert" className="mt-2 text-sm">
                  {removeFailure.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {remaining === 0 && <p className="mt-3 text-sm text-ink/70">手札がそろっています。</p>}
      <div className={`mt-3 grid gap-2 ${loggedIn ? "grid-cols-2" : "grid-cols-1"}`}>
        {loggedIn && (
          <button
            type="button"
            className={actionButtonClass}
            disabled={remaining === 0}
            onClick={() => setPicking(true)}
          >
            手札置き場から選ぶ
          </button>
        )}
        <button
          type="button"
          className={actionButtonClass}
          disabled={remaining === 0}
          onClick={() =>
            setCreating({
              kind: "custom",
              save: loggedIn ? saveAsUser : saveAsGuest,
              failureMessage: handFailureMessage,
            })
          }
        >
          札を作る
        </button>
      </div>
      {loggedIn && (
        <BringFromStashDialog
          open={picking}
          onClose={() => setPicking(false)}
          potId={potId}
          remaining={remaining}
          broughtCardIds={brought}
        />
      )}
      <CardDialog target={creating} onClose={() => setCreating(null)} />
    </>
  );
}
