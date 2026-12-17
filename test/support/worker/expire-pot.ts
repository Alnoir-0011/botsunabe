import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import type { Pot } from "@/worker/pot.ts";

// 削除の期限（delete_at）を過ぎた状態にしてから、アラームを鳴らす。実時間を待たずに、期限切れの削除を確かめるため
export async function runExpiredAlarm(stub: DurableObjectStub<Pot>): Promise<void> {
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec("UPDATE pot SET delete_at = 0");
  });
  await runDurableObjectAlarm(stub);
}
