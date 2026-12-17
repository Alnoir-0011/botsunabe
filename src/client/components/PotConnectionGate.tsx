import type { ReactNode } from "react";
import type { PotView } from "../../shared/pot-view.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { Spinner } from "./Spinner.tsx";

// 切れている間も取得済みの表示を残すのは、コピーする前の招待URLが消えるため。
// 鍋が消えた（gone）ときだけ残さないのは、もう参加できない鍋の招待URLを見せ続けないため
// 鍋が消えたときの文言を呼び出し側から受け取るのは、開始前の鍋だけが30分で削除されるため、画面によって理由が違うため
export function PotConnectionGate({
  unavailableMessage,
  children,
}: {
  unavailableMessage: string;
  children: (view: PotView) => ReactNode;
}) {
  const { status, view, retry } = usePotConnection();

  if (view === undefined || status === "gone") {
    if (status === "gone") {
      return (
        <div className="mt-4">
          <p role="alert">{unavailableMessage}</p>
          <button
            type="button"
            className="mt-2 rounded border border-ink px-4 py-2"
            onClick={retry}
          >
            もう一度読み込む
          </button>
        </div>
      );
    }
    return (
      <p role="status" className="mt-4 flex items-center gap-2">
        <Spinner />
        {status === "reconnecting" ? "再接続しています…" : "読み込み中…"}
      </p>
    );
  }
  return (
    <>
      {status !== "open" && (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Spinner />
          接続が切れました。再接続しています…
        </p>
      )}
      {children(view)}
    </>
  );
}
