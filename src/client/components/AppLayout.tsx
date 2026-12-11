import type { ReactNode } from "react";
import { useResetCacheOnUserChange } from "../lib/useResetCacheOnUserChange.ts";
import { UserMenu } from "./UserMenu.tsx";

export function AppLayout({ children }: { children: ReactNode }) {
  useResetCacheOnUserChange();

  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-3 px-4 py-3">
        <p className="font-display text-lg">没鍋</p>
        <UserMenu />
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">{children}</main>
    </div>
  );
}
