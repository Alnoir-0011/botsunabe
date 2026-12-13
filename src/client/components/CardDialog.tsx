import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type SyntheticEvent, useRef, useState } from "react";
import {
  type CardError,
  type CardErrors,
  type CardField,
  type CardInput,
  cardLimits,
  parseCard,
} from "../../shared/card.ts";
import { lengthOf } from "../../shared/text-characters.ts";
import { authClient } from "../lib/authClient.ts";
import { type Card, CardsApiError, createCard, deleteCard, updateCard } from "../lib/cardsApi.ts";
import { useToast } from "../lib/toast.ts";
import { Spinner } from "./Spinner.tsx";

const labels: Record<CardField, string> = {
  title: "タイトル",
  description: "一言説明",
  reason: "没になった理由",
};

function errorMessage(field: CardField, error: CardError) {
  const label = labels[field];
  switch (error) {
    case "empty":
      return `${label}を入力してください。`;
    case "forbidden":
      return field === "title"
        ? `${label}に、改行や使えない文字が含まれています。`
        : `${label}に使えない文字が含まれています。`;
    case "tooLong":
      return `${label}は${cardLimits[field]}文字以内で入力してください。絵文字などは、複数の文字に数えることがあります。`;
  }
}

function failureMessage(error: unknown) {
  if (error instanceof CardsApiError && error.status === 401) {
    return "ログインが切れました。ログインし直してください。";
  }
  if (error instanceof CardsApiError && error.status === 404) {
    return "この札は見つかりませんでした。ほかの画面で削除されたかもしれません。";
  }
  return "保存できませんでした。もう一度お試しください。";
}

const emptyCard: CardInput = { title: "", description: "", reason: "" };

const inputClass = "mt-1 block w-full rounded border border-ink/40 bg-white px-3 py-2";

function CardForm({ card, onDone }: { card?: Card; onDone: () => void }) {
  const [values, setValues] = useState<CardInput>(
    // card をそのまま使わないのは、id が入った本文をサーバーが 400 で断るため
    card ? { title: card.title, description: card.description, reason: card.reason } : emptyCard,
  );
  const [errors, setErrors] = useState<CardErrors>({});
  const [failure, setFailure] = useState<string>();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { refetch: refetchSession } = authClient.useSession();

  const finish = useMutation({
    mutationFn: async (action: { kind: "save"; input: CardInput } | { kind: "delete" }) => {
      if (action.kind === "delete" && card) {
        // 404 を成功とみなすのは、ほかのタブですでに削除されていて、したかったことは済んでいるため
        await deleteCard(card.id).catch((error) => {
          if (!(error instanceof CardsApiError && error.status === 404)) {
            throw error;
          }
        });
      } else if (action.kind === "save") {
        await (card ? updateCard(card.id, action.input) : createCard(action.input));
      }
    },
    // onDone をここに置かないのは、useMutation のオプションの onSuccess は、モーダルを閉じて別の札を開いたあとも発火し、
    // 開いたばかりのモーダルを閉じてしまうため。mutate に渡したコールバックは、アンマウント後には呼ばれない
    onSuccess: (_data, action) => {
      toast.success(action.kind === "delete" ? "削除しました。" : "保存しました。");
      // await しないのは、読み込み済みの全ページを順に取り直す間、モーダルが開いたままになるため
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
    onError: async (error) => {
      setFailure(failureMessage(error));
      if (error instanceof CardsApiError && error.status === 401) {
        // 取り直すのは、この失敗ではセッションの変化が通知されず、ログインが切れたままの画面が残るため
        refetchSession();
      }
      if (error instanceof CardsApiError && error.status === 404) {
        await queryClient.invalidateQueries({ queryKey: ["cards"] });
      }
    },
  });
  const busy = finish.isPending;

  function save(event: SyntheticEvent) {
    event.preventDefault();
    setFailure(undefined);
    const parsed = parseCard(values);
    if ("errors" in parsed) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    finish.mutate({ kind: "save", input: parsed.card }, { onSuccess: onDone });
  }

  function field(name: CardField) {
    const error = errors[name];
    const controlProps = {
      id: `card-${name}`,
      className: inputClass,
      value: values[name],
      readOnly: busy,
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? `card-${name}-error` : undefined,
    };
    const onChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues({ ...values, [name]: event.target.value });
    return (
      <div>
        <label htmlFor={controlProps.id}>{labels[name]}</label>
        {/* maxLength を付けないのは、数え方が違い、絵文字などが上限より手前で入らなくなるため */}
        {name === "title" ? (
          <input type="text" {...controlProps} onChange={onChange} />
        ) : (
          <textarea rows={3} {...controlProps} onChange={onChange} />
        )}
        <p className="mt-1 text-right text-sm" aria-hidden="true">
          {lengthOf(values[name].trim())} / {cardLimits[name]}
        </p>
        {error && (
          <p id={`card-${name}-error`} className="text-sm">
            {errorMessage(name, error)}
          </p>
        )}
      </div>
    );
  }

  return (
    <form className="mt-4 space-y-3" onSubmit={save}>
      {field("title")}
      {field("description")}
      {field("reason")}
      {failure !== undefined && <p role="alert">{failure}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="flex items-center gap-2 rounded border border-ink px-4 py-2 disabled:opacity-60"
          disabled={busy}
        >
          保存する
          {busy && !confirmingDelete && <Spinner />}
        </button>
        <Dialog.Close className="rounded border border-ink/40 px-4 py-2" disabled={busy}>
          キャンセル
        </Dialog.Close>
      </div>
      {card && (
        <div className="border-t border-ink/20 pt-3">
          {confirmingDelete ? (
            <div className="space-y-2">
              <p>この札を削除します。元に戻せません。</p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="flex items-center gap-2 rounded border border-ink px-4 py-2 font-bold disabled:opacity-60"
                  disabled={busy}
                  onClick={() => {
                    setFailure(undefined);
                    finish.mutate({ kind: "delete" }, { onSuccess: onDone });
                  }}
                >
                  本当に削除する
                  {busy && <Spinner />}
                </button>
                <button
                  type="button"
                  className="rounded border border-ink/40 px-4 py-2"
                  disabled={busy}
                  onClick={() => setConfirmingDelete(false)}
                >
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="rounded border border-ink/40 px-4 py-2"
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              削除する
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export type CardDialogTarget = { kind: "new" } | { kind: "edit"; card: Card };

type Props = { target: CardDialogTarget | null; onClose: () => void };

export function CardDialog({ target, onClose }: Props) {
  // 直前の target を残すのは、閉じる間に、タイトルが「札を作る」に変わり、フォームが先に消えるため
  const lastTarget = useRef(target);
  if (target) {
    lastTarget.current = target;
  }
  const shown = target ?? lastTarget.current;

  return (
    <Dialog.Root open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-ink/50" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-30 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded bg-surface p-5 text-ink shadow-lg">
          <Dialog.Title className="font-display text-xl">
            {shown?.kind === "edit" ? "札を編集" : "札を作る"}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm">
            札の内容は、AI が一品にまとめるときに OpenAI に送られます。
          </Dialog.Description>
          {shown && (
            <CardForm
              key={shown.kind === "edit" ? shown.card.id : "new"}
              card={shown.kind === "edit" ? shown.card : undefined}
              onDone={onClose}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
