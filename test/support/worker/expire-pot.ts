import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import type { Pot } from "@/worker/pot.ts";

// 削除の期限（delete_at）を過ぎた状態にしてから、アラームを鳴らす。実時間を待たずに、期限切れの削除を確かめるため
// 0 にしないのは、結果の鍋で、結果になった時刻（削除の期限の1時間前）が大昔になり、閉じる前の処理の再試行を諦める期限も過ぎてしまうため
export async function runExpiredAlarm(stub: DurableObjectStub<Pot>): Promise<void> {
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec("UPDATE pot SET delete_at = ?", Date.now() - 1);
  });
  await runDurableObjectAlarm(stub);
}
