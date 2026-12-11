import { DrizzleQueryError } from "drizzle-orm/errors";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";

// エラーのメッセージやスタックを出さないのは、Drizzle のエラーのメッセージにクエリのパラメーター
// （札の文など）が入るため
export function toLogEntry(error: Error): Record<string, string> {
  if (error instanceof DrizzleQueryError) {
    return { name: error.name, query: error.query, cause: error.cause?.name ?? "" };
  }
  return { name: error.name };
}

export const handleError: ErrorHandler = (error, c) => {
  // getResponse() を返さないのは、csrf() の応答の本文がテキストで、ほかのエラーと形がそろわないため
  if (error instanceof HTTPException && error.status === 403) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  console.error(toLogEntry(error));
  return c.json({ error: "Internal Server Error" }, 500);
};
