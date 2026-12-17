import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import { limitRate } from "./limit-rate.ts";
import { isSignedInviteToken } from "./pot/tokens.ts";

const limitReadRate = limitRate("READ_POT_LIMITER");

export const invites = new Hono().get("/:inviteToken", limitReadRate, async (c) => {
  const inviteToken = c.req.param("inviteToken");
  // 署名を先に見るのは、でたらめな名前で DO を作らないため（DO は名前を渡すだけで作られ、アラームもない）
  if (!(await isSignedInviteToken(inviteToken))) {
    return c.json({ error: "Not Found" }, 404);
  }
  const pot = exports.Pot.getByName(inviteToken);
  const invite = await pot.getInvite(inviteToken);
  // 開かれていない鍋と、期限切れで削除された鍋に、同じ 404 を返す
  return invite
    ? c.json({ potId: pot.id.toString(), ...invite })
    : c.json({ error: "Not Found" }, 404);
});
