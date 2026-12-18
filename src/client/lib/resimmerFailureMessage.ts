import { tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function resimmerFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 403:
        return "煮込み直せるのは奉行だけです。";
      case 404:
        return "この鍋に参加していないか、鍋が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return "すでに煮込み直したか、いまは煮込み直せません。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
