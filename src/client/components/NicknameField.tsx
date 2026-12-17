import { maxUserNameLength, type UserNameError } from "../../shared/user-name.ts";

const nicknameMessages: Record<UserNameError, string> = {
  empty: "ニックネームを入力してください。",
  forbidden: "ニックネームに、改行や使えない文字が含まれています。",
  tooLong: `ニックネームは${maxUserNameLength}文字以内で入力してください。絵文字などは、複数の文字に数えることがあります。`,
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  error: UserNameError | undefined;
};

export function NicknameField({ value, onChange, readOnly, error }: Props) {
  return (
    <div>
      <label htmlFor="nickname">ニックネーム</label>
      {/* maxLength を付けないのは、数え方が違い、絵文字などが上限より手前で入らなくなるため */}
      <input
        id="nickname"
        type="text"
        className="mt-1 block w-full rounded-lg border border-ink/40 bg-card px-3 py-2 text-card-ink"
        value={value}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "nickname-error" : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="mt-1 text-sm text-ink/70">
        ログインしていないので、鍋の中ではこの名前で表示されます。
      </p>
      {error && (
        <p id="nickname-error" role="alert" className="text-sm">
          {nicknameMessages[error]}
        </p>
      )}
    </div>
  );
}
