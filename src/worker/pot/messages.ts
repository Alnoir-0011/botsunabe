import * as z from "zod";
import { maxClientMessageLength, type PotClientMessage } from "../../shared/pot-messages.ts";

const clientMessage = z.union([
  z.strictObject({ type: z.literal("refresh") }),
  z.strictObject({ type: z.literal("selecting"), selecting: z.boolean() }),
]);

export type ClientMessageResult = { message: PotClientMessage } | { error: "tooBig" | "invalid" };

// 長さを先に見るのは、JSON.parse が巨大な入力を読む前に断るため。ping（"ping"）は自動応答が返すので、ここには届かない
export function parseClientMessage(raw: string | ArrayBuffer): ClientMessageResult {
  if (typeof raw !== "string") {
    return { error: "invalid" };
  }
  if (raw.length > maxClientMessageLength) {
    return { error: "tooBig" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: "invalid" };
  }
  const parsed = clientMessage.safeParse(json);
  return parsed.success ? { message: parsed.data } : { error: "invalid" };
}
