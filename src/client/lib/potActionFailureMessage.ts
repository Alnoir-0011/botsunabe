import { tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function potActionFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 403:
        return "この操作ができるのは奉行だけです。";
      case 404:
        return "この鍋に参加していないか、鍋が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return "手札がそろっていないか、鍋がすでに始まっています。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
