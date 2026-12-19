import { tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function nextRoundFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 403:
        return "次へ進めるのは奉行だけです。";
      case 404:
        return "この鍋に参加していないか、鍋が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return "いまは次へ進めません。ページを読み込み直してください。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
