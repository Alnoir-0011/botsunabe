import { createContext, useContext } from "react";
import type { PotClientMessage } from "../../shared/pot-messages.ts";
import type { PotView } from "../../shared/pot-view.ts";
import type { PotConnectionStatus } from "./connectPot.ts";

export type PotConnection = {
  potId: string;
  status: PotConnectionStatus;
  // 切れている間に空にしないのは、コピーする前の招待URLが消えるため
  view: PotView | undefined;
  retry: () => void;
  send: (message: PotClientMessage) => void;
};

export const PotConnectionContext = createContext<PotConnection | undefined>(undefined);

export function usePotConnection(): PotConnection {
  const connection = useContext(PotConnectionContext);
  if (!connection) {
    throw new Error("PotConnectionProvider の外では使えません");
  }
  return connection;
}
