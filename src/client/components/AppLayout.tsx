import type { ReactNode } from "react";
import { useLoginResultToast } from "../lib/useLoginResultToast.ts";
import { useResetCacheOnUserChange } from "../lib/useResetCacheOnUserChange.ts";
import { Toaster } from "./Toaster.tsx";
import { UserMenu } from "./UserMenu.tsx";
import { Link } from "@tanstack/react-router";

export function AppLayout({ children }: { children: ReactNode }) {
  useResetCacheOnUserChange();
  useLoginResultToast();

  return (
    <div className="min-h-dvh bg-surface text-ink">
      {/* flex-wrap にしないのは、2行に折り返すとヘッダーの高さが変わり、固定位置のトーストが重なるため */}
      <header className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="shrink-0 font-display text-lg">
          没鍋-ボツナベ-
        </Link>
        <UserMenu />
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">{children}</main>
      <Toaster />
    </div>
  );
}
