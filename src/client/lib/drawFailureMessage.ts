import { tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function drawFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 404:
        return "この鍋に参加していないか、鍋が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return "すでに引いたか、いまは引けません。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
