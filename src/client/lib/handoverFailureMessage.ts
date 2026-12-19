import { sessionExpiredMessage, tooManyRequestsMessage } from "./cardsApi.ts";
import { PotsApiError } from "./potsApi.ts";

export function handoverFailureMessage(error: unknown): string {
  if (error instanceof PotsApiError) {
    switch (error.status) {
      case 401:
        return sessionExpiredMessage;
      case 404:
        return "引き継げませんでした。この端末のゲストではないか、すでに引き継いだか、鍋が閉じています。";
      case 409:
        return "引き継げませんでした。この鍋には、すでにこのアカウントで参加しています。";
      case 429:
        return tooManyRequestsMessage;
    }
  }
  return "うまくいきませんでした。もう一度お試しください。";
}
