import { FixedActionBar } from "./FixedActionBar.tsx";

// 押せないのは、次のラウンドを作る処理（F-12）がまだなく、押せるようにすると、存在しない遷移を呼ぶため
export function NextRoundBar() {
  return (
    <>
      <div className="h-32" aria-hidden="true" />
      <FixedActionBar>
        <p className="mb-2 text-sm text-ink/70">奉行にだけ表示</p>
        <button
          type="button"
          disabled
          className="w-full rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink disabled:opacity-50"
        >
          次のラウンドへ
        </button>
      </FixedActionBar>
    </>
  );
}
