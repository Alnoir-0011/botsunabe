import type { ReactNode } from "react";

// 上端に border を引かないのは、参考デザインの固定のボタンに境界線がないため。
// 代わりにグラデーションでぼかして、スクロール中の本文がバーの上端で急に切れて見えるのを避ける
export function FixedActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 bg-surface pt-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-surface before:to-transparent">
      <div className="mx-auto max-w-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}
