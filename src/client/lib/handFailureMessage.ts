import { CardsApiError, sessionExpiredMessage, tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export type HandOperation = "bring" | "change";

// 409 の文言を操作で分けるのは、手札がそろっているために断られるのは持ち込みだけで、編集と取り消しは、鍋が始まったときだけ断られるため
export function handFailureMessage(error: unknown, operation: HandOperation = "bring"): string {
  // 手札置き場への保存（CardsApiError）は、404 や 409 を返さないので、ログイン切れと回数制限だけを見分ける
  if (error instanceof CardsApiError) {
    if (error.status === 401) {
      return sessionExpiredMessage;
    }
    if (error.status === 429) {
      return tooManyRequestsMessage;
    }
  }
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 400:
        return "札の内容を確認して、もう一度お試しください。";
      case 404:
        return "この鍋に参加していないか、札が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return operation === "bring"
          ? "手札がそろっているか、鍋がすでに始まっています。"
          : "鍋がすでに始まっているため、手札を変えられません。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
