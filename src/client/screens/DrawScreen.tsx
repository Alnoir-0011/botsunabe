import type { PotView } from "../../shared/pot-view.ts";
import { PotConnectionGate } from "../components/PotConnectionGate.tsx";
import { Screen } from "../components/Screen.tsx";

const unavailableMessage = "この鍋を表示できません。削除されたか、この端末は参加していません。";

function Round({ view }: { view: PotView }) {
  if (view.stage === "waiting") {
    return null;
  }
  return (
    <p className="mt-4 text-right text-sm text-ink/70">
      ラウンド {view.round.number} / {view.rounds}
    </p>
  );
}

export function DrawScreen() {
  return (
    <Screen title="札を引く">
      <PotConnectionGate unavailableMessage={unavailableMessage}>
        {(view) => <Round view={view} />}
      </PotConnectionGate>
    </Screen>
  );
}
