import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, type SyntheticEvent, useState } from "react";
import {
  type DrawnCardPolicy,
  type PotSettings,
  parsePotSettings,
  potLimits,
} from "../../shared/pot-settings.ts";
import { maxUserNameLength, parseUserName, type UserNameError } from "../../shared/user-name.ts";
import { Screen } from "../components/Screen.tsx";
import { SessionCheckFailed } from "../components/SessionCheckFailed.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { authClient } from "../lib/authClient.ts";
import { openPot, PotsApiError } from "../lib/potsApi.ts";

const inputClass =
  "mt-1 block w-full rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink";

const choiceClass =
  "flex cursor-pointer items-center justify-center rounded-xl border border-ink/40 px-3 py-2 text-center has-checked:border-accent has-checked:bg-accent has-checked:font-bold has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2";

const range = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, index) => min + index);

const drawnCardOptions: { value: DrawnCardPolicy; label: string; description: string }[] = [
  { value: "keep", label: "残す", description: "引かれた札も、その鍋の手札に戻ります" },
  { value: "remove", label: "消す", description: "引かれた札は、その鍋では1回だけ使います" },
];

const nicknameMessages: Record<UserNameError, string> = {
  empty: "ニックネームを入力してください。",
  forbidden: "ニックネームに、改行や使えない文字が含まれています。",
  tooLong: `ニックネームは${maxUserNameLength}文字以内で入力してください。絵文字などは、複数の文字に数えることがあります。`,
};

function failureMessage(error: unknown) {
  if (error instanceof PotsApiError && error.status === 429) {
    return "短い間に鍋を開きすぎています。しばらく待ってから、もう一度お試しください。";
  }
  if (error instanceof PotsApiError && error.status === 400) {
    return "設定かニックネームを確かめて、もう一度お試しください。";
  }
  return "鍋を開けませんでした。もう一度お試しください。";
}

function Choices({
  legend,
  name,
  values,
  selected,
  format,
  onSelect,
  disabled,
  children,
}: {
  legend: string;
  name: string;
  values: number[];
  selected: number;
  format: (value: number) => string;
  onSelect: (value: number) => void;
  disabled: boolean;
  children?: ReactNode;
}) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="mt-1 flex gap-2">
        {values.map((value) => (
          <label key={value} className={`${choiceClass} flex-1`}>
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={selected === value}
              disabled={disabled}
              onChange={() => onSelect(value)}
            />
            {format(value)}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

export function OpenPotScreen() {
  const navigate = useNavigate();
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();
  const [settings, setSettings] = useState<PotSettings>({
    capacity: 4,
    rounds: 3,
    handSize: 3,
    drawnCards: "keep",
  });
  const [nickname, setNickname] = useState("");
  const [nicknameError, setNicknameError] = useState<UserNameError>();
  const [failure, setFailure] = useState<string>();

  // isPending だけで出し分けないのは、タブに戻るたびに取り直しが走り、入力中のニックネーム欄が消えるため
  const [sessionChecked, setSessionChecked] = useState(!isPending && !sessionError);
  if (!isPending && !sessionError && !sessionChecked) {
    setSessionChecked(true);
  }
  // 確認に失敗したまま未ログインとみなさないのは、ログイン中の人にニックネームを求め、本文のニックネームを無視される形になるため
  const sessionCheckFailed = !isPending && !sessionChecked && !session && Boolean(sessionError);
  const asGuest = sessionChecked && !session;

  // isPending を使わないのは、useMutation の状態の反映が次の描画まで遅れ、素早く2回押すと鍋が2つできるため
  const [submitted, setSubmitted] = useState(false);
  const opening = useMutation({
    mutationFn: openPot,
    onError: (error) => {
      setFailure(failureMessage(error));
      setSubmitted(false);
    },
  });
  const busy = submitted;

  function change(next: Partial<PotSettings>) {
    const merged = { ...settings, ...next };
    // 持ち込み枚数を引き上げるのは、ラウンド数を上げたときに、枚数が下限を下回ったままになるため
    setSettings({ ...merged, handSize: Math.max(merged.handSize, merged.rounds) });
  }

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (submitted) {
      return;
    }
    setFailure(undefined);
    const parsedSettings = parsePotSettings(settings);
    const parsedNickname = asGuest ? parseUserName(nickname) : undefined;
    setNicknameError(
      parsedNickname && "error" in parsedNickname ? parsedNickname.error : undefined,
    );
    // 設定の範囲外を個別に表示しないのは、選択肢が範囲内の値しか持たず、画面の操作では起きないため
    if ("errors" in parsedSettings) {
      setFailure(failureMessage(new PotsApiError(400)));
      return;
    }
    if (parsedNickname && "error" in parsedNickname) {
      return;
    }
    setSubmitted(true);
    opening.mutate(
      {
        ...parsedSettings.settings,
        ...(parsedNickname && "name" in parsedNickname ? { nickname: parsedNickname.name } : {}),
      },
      {
        // mutate のコールバックに置くのは、画面を離れたあとに完了した結果で、別の画面へ移さないため。
        // replace で移るのは、戻るボタンで開き終えた設定の画面に戻り、同じ設定でもう1つ開かないため
        onSuccess: ({ potId }) => {
          void navigate({ to: "/pots/$potId", params: { potId }, replace: true });
        },
      },
    );
  }

  return (
    <>
      <Screen title="没鍋を開く" />
      <form className="mt-4 space-y-5" onSubmit={submit}>
        <Choices
          legend="人数"
          name="capacity"
          values={range(potLimits.capacity.min, potLimits.capacity.max)}
          selected={settings.capacity}
          format={(value) => `${value}人`}
          onSelect={(capacity) => change({ capacity })}
          disabled={busy}
        />
        <Choices
          legend="ラウンド数"
          name="rounds"
          values={range(potLimits.rounds.min, potLimits.rounds.max)}
          selected={settings.rounds}
          format={(value) => `${value}`}
          onSelect={(rounds) => change({ rounds })}
          disabled={busy}
        />
        <Choices
          legend="持ち込み枚数"
          name="handSize"
          values={range(settings.rounds, potLimits.handSize.max)}
          selected={settings.handSize}
          format={(value) => `${value}枚`}
          onSelect={(handSize) => change({ handSize })}
          disabled={busy}
        >
          <p className="mt-1 text-sm text-ink/70">1人が鍋に持ち込む札の数です。</p>
        </Choices>
        <fieldset>
          <legend>引かれた札の扱い</legend>
          <div className="mt-1 grid gap-2">
            {drawnCardOptions.map((option) => (
              <label key={option.value} className={`${choiceClass} flex-col gap-0.5`}>
                <input
                  type="radio"
                  name="drawnCards"
                  className="sr-only"
                  checked={settings.drawnCards === option.value}
                  disabled={busy}
                  onChange={() => change({ drawnCards: option.value })}
                />
                {option.label}
                <span className="text-sm font-normal">{option.description}</span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-sm text-ink/70">どちらでも、手札置き場の札は消えません。</p>
        </fieldset>
        {sessionCheckFailed && <SessionCheckFailed onRetry={() => refetch()} />}
        {asGuest && (
          <div>
            <label htmlFor="nickname">ニックネーム</label>
            {/* maxLength を付けないのは、数え方が違い、絵文字などが上限より手前で入らなくなるため */}
            <input
              id="nickname"
              type="text"
              className={inputClass}
              value={nickname}
              readOnly={busy}
              aria-invalid={nicknameError ? true : undefined}
              aria-describedby={nicknameError ? "nickname-error" : undefined}
              onChange={(event) => setNickname(event.target.value)}
            />
            <p className="mt-1 text-sm text-ink/70">
              ログインしていないので、鍋の中ではこの名前で表示されます。
            </p>
            {nicknameError && (
              <p id="nickname-error" role="alert" className="text-sm">
                {nicknameMessages[nicknameError]}
              </p>
            )}
          </div>
        )}
        {failure !== undefined && <p role="alert">{failure}</p>}
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 text-lg font-bold text-accent-ink hover:brightness-110 disabled:opacity-60"
          disabled={busy || !sessionChecked}
        >
          鍋を開く
          {(busy || !sessionChecked) && <Spinner />}
        </button>
      </form>
    </>
  );
}
