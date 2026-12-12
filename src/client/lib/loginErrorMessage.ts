export function toLoginErrorMessage(code?: string) {
  if (code === "account_not_linked") {
    return "このメールアドレスは、別の方法で登録されています。前回と同じ方法でログインしてください。";
  }
  return "ログインできませんでした。もう一度お試しください。";
}
