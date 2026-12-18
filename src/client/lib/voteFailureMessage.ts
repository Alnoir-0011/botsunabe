import { tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function voteFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 404:
        return "この鍋に参加していないか、鍋が見つかりませんでした。ページを読み込み直してください。";
      case 409:
        return "すでに投票したか、いまは投票できません。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
