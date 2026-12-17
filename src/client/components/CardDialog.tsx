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
import {
  type Card,
  CardsApiError,
  createCard,
  sessionExpiredMessage,
  tooManyRequestsMessage,
  updateCard,
} from "../lib/cardsApi.ts";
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
    return sessionExpiredMessage;
  }
  if (error instanceof CardsApiError && error.status === 429) {
    return tooManyRequestsMessage;
  }
  if (error instanceof CardsApiError && error.status === 404) {
    return "この札は見つかりませんでした。ほかの画面で削除されたかもしれません。";
  }
  return "保存できませんでした。もう一度お試しください。";
}

const emptyCard: CardInput = { title: "", description: "", reason: "" };

const inputClass =
  "mt-1 block w-full rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink";

// 保存を CardDialog の中に固定しないのは、手札の持ち込みが、保存のあとに別の API を呼ぶなど、呼び出し元ごとに手順が違うため
export type CardSaver = {
  initial?: CardInput;
  note?: string;
  save: (input: CardInput) => Promise<string | null>;
  failureMessage: (error: unknown) => string;
};

function CardForm({ card, saver, onDone }: { card?: Card; saver?: CardSaver; onDone: () => void }) {
  const [values, setValues] = useState<CardInput>(
    // card をそのまま使わないのは、id が入った本文をサーバーが 400 で断るため
    card
      ? { title: card.title, description: card.description, reason: card.reason }
      : (saver?.initial ?? emptyCard),
  );
  const [errors, setErrors] = useState<CardErrors>({});
  const [failure, setFailure] = useState<string>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { refetch: refetchSession } = authClient.useSession();

  const finish = useMutation({
    mutationFn: async (input: CardInput) => {
      if (saver) {
        return saver.save(input);
      }
      await (card ? updateCard(card.id, input) : createCard(input));
      return "保存しました。";
    },
    // onDone をここに置かないのは、useMutation のオプションの onSuccess は、モーダルを閉じて別の札を開いたあとも発火し、
    // 開いたばかりのモーダルを閉じてしまうため。mutate に渡したコールバックは、アンマウント後には呼ばれない
    onSuccess: (message) => {
      if (message !== null) {
        toast.success(message);
      }
      // await しないのは、読み込み済みの全ページを順に取り直す間、モーダルが開いたままになるため
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
    onError: async (error) => {
      setFailure(saver ? saver.failureMessage(error) : failureMessage(error));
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
    finish.mutate(parsed.card, { onSuccess: onDone });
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
          {busy && <Spinner />}
        </button>
        <Dialog.Close className="rounded border border-ink/40 px-4 py-2" disabled={busy}>
          キャンセル
        </Dialog.Close>
      </div>
    </form>
  );
}

export type CardDialogTarget =
  | { kind: "new" }
  | { kind: "edit"; card: Card }
  | ({ kind: "custom" } & CardSaver);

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
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-black/50" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-30 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-surface p-5 text-ink shadow-lg">
          <Dialog.Title className="font-display text-xl">
            {shown?.kind === "edit" || (shown?.kind === "custom" && shown.initial)
              ? "札を編集"
              : "札を作る"}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm">
            札の内容は、AI が一品にまとめるときに OpenAI に送られます。
          </Dialog.Description>
          {shown?.kind === "custom" && shown.note && <p className="mt-2 text-sm">{shown.note}</p>}
          {shown && (
            <CardForm
              key={shown.kind === "edit" ? shown.card.id : "new"}
              card={shown.kind === "edit" ? shown.card : undefined}
              saver={shown.kind === "custom" ? shown : undefined}
              onDone={onClose}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
