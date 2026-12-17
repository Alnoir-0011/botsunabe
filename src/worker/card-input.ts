import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { type CardInput, parseCard } from "../shared/card.ts";

// 札の3項目は、JSON のエスケープ（1文字が最大12バイト）を含めても4KB に収まるため、余裕を見て8KB。
// パースの前に断らないと、巨大な本文を全部メモリに読んでから検証で落とすことになる
export const limitCardBody = bodyLimit({
  maxSize: 8 * 1024,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

export const cardBody = z.strictObject({
  title: z.string(),
  description: z.string(),
  reason: z.string(),
});

export async function readCardInput(c: Context): Promise<CardInput | undefined> {
  // catch するのは、JSON として読めない本文で例外になり、400 でなく 500 になるため
  const body = await c.req.json().catch(() => undefined);
  const shape = cardBody.safeParse(body);
  if (!shape.success) {
    return undefined;
  }
  const parsed = parseCard(shape.data);
  return "card" in parsed ? parsed.card : undefined;
}
