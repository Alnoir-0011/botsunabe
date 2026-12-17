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
    ...connection,
  };
  // retry を切るのは、失敗の表示を、再試行の待ち時間なしで確かめるため
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <PotConnectionContext.Provider value={value}>{children}</PotConnectionContext.Provider>
    </QueryClientProvider>
  );
  const result = render(wrap(ui));
  // rerender も同じ Provider で包むのは、包まずに渡すと、Context と QueryClient が外れるため
  return { ...result, rerender: (next: ReactNode) => result.rerender(wrap(next)) };
}
