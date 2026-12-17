import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { type PotConnection, PotConnectionContext } from "@/client/lib/PotConnectionContext.ts";

export function renderWithPotConnection(ui: ReactNode, connection: Partial<PotConnection> = {}) {
  const value: PotConnection = {
    status: "open",
    view: undefined,
    retry: () => {},
    ...connection,
  };
  return render(<PotConnectionContext.Provider value={value}>{ui}</PotConnectionContext.Provider>);
}
