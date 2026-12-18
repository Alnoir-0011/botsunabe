import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { type PotConnection, PotConnectionContext } from "@/client/lib/PotConnectionContext.ts";

export function renderWithPotConnection(ui: ReactNode, connection: Partial<PotConnection> = {}) {
  const value: PotConnection = {
    potId: "pot-1",
    status: "open",
    view: undefined,
    retry: () => {},
    send: () => {},
    ...connection,
  };
  // retry を切るのは、失敗の表示を、再試行の待ち時間なしで確かめるため
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode, current: PotConnection) => (
    <QueryClientProvider client={queryClient}>
      <PotConnectionContext.Provider value={current}>{children}</PotConnectionContext.Provider>
    </QueryClientProvider>
  );
  const result = render(wrap(ui, value));
  // rerender も同じ Provider で包むのは、包まずに渡すと、Context と QueryClient が外れるため。
  // 接続の値を渡すと、その項目だけ差し替える（配信で view が変わったときの再描画を確かめるため）
  let current = value;
  return {
    ...result,
    rerender: (next: ReactNode, nextConnection: Partial<PotConnection> = {}) => {
      current = { ...current, ...nextConnection };
      result.rerender(wrap(next, current));
    },
  };
}
