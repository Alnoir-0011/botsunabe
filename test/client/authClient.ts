import { useSyncExternalStore } from "react";
import { vi } from "vitest";

type Result = { error: { status: number } | null };

type SessionState = {
  data: { user: { name: string } } | null;
  isPending: boolean;
};

const loggedOut: SessionState = { data: null, isPending: false };

let session = loggedOut;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function change(next: SessionState) {
  session = next;
  for (const listener of listeners) {
    listener();
  }
}

export const authClient = {
  useSession: () => useSyncExternalStore(subscribe, () => session),
  signIn: {
    social: vi.fn(async (_options: object): Promise<Result> => ({ error: null })),
  },
  signOut: vi.fn(async (): Promise<Result> => ({ error: null })),
};

export function logInAs(name: string) {
  change({ data: { user: { name } }, isPending: false });
}

export function keepSessionPending() {
  change({ data: null, isPending: true });
}

export function finishSessionCheckLoggedOut() {
  change(loggedOut);
}

export function resetAuthClient() {
  session = loggedOut;
  authClient.signIn.social.mockReset();
  authClient.signOut.mockReset();
}
