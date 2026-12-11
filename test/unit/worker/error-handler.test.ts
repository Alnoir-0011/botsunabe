import { DrizzleQueryError } from "drizzle-orm/errors";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleError } from "@/worker/error-handler.ts";

function appThrowing(error: Error) {
  const app = new Hono();
  app.onError(handleError);
  app.get("/", () => {
    throw error;
  });
  return app;
}

describe("handleError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("想定外のエラーは、中身を伏せた 500 の JSON を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await appThrowing(new Error("内部の情報")).request("/");

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal Server Error" });
  });

  it("Drizzle のエラーは、クエリをログに出し、パラメーターは出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new DrizzleQueryError(
      "insert into cards (title) values (?)",
      ["秘密の没ネタ"],
      new Error("UNIQUE constraint failed"),
    );

    await appThrowing(error).request("/");

    expect(log).toHaveBeenCalledWith({
      name: error.name,
      query: "insert into cards (title) values (?)",
      cause: "Error",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("秘密の没ネタ");
  });

  it("HTTPException は、その応答をそのまま返す", async () => {
    const response = await appThrowing(
      new HTTPException(401, { res: Response.json({ error: "Unauthorized" }, { status: 401 }) }),
    ).request("/");

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });
});
