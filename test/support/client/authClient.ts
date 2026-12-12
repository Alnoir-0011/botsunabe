import { useSyncExternalStore } from "react";
import { vi } from "vitest";

type Result = { error: { status: number } | null };

type SessionState = {
  data: { user: { id: string; name: string } } | null;
  isPending: boolean;
  error: { status: number } | null;
  refetch: () => void;
};

export const refetchSession = vi.fn();

const loggedOut: SessionState = {
  data: null,
  isPending: false,
  error: null,
  refetch: refetchSession,
};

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

async function currentSession() {
  return { data: session.data, error: session.error };
}

export const authClient = {
  useSession: () => useSyncExternalStore(subscribe, () => session),
  getSession: vi.fn(currentSession),
  signIn: {
    social: vi.fn(async (_options: object): Promise<Result> => ({ error: null })),
  },
  signOut: vi.fn(async (): Promise<Result> => ({ error: null })),
  updateUser: vi.fn(async (_body: object): Promise<Result> => ({ error: null })),
};

export function logInAs(name: string) {
  change({ ...loggedOut, data: { user: { id: name, name } } });
}

export function keepSessionPending() {
  change({ ...loggedOut, isPending: true });
}

export function finishSessionCheckLoggedOut() {
  change(loggedOut);
}

export function failSessionCheck() {
  change({ ...loggedOut, error: { status: 500 } });
}

export function failGetSession() {
  authClient.getSession.mockImplementation(async () => ({
    data: null,
    error: { status: 500 },
  }));
}

export function rejectGetSession() {
  authClient.getSession.mockImplementation(async () => {
    throw new Error("network");
  });
}

export function resetAuthClient() {
  session = loggedOut;
  // mockReset は実装も消すので、既定の実装へ戻す
  authClient.getSession.mockReset();
  authClient.getSession.mockImplementation(currentSession);
  authClient.signIn.social.mockReset();
  authClient.signOut.mockReset();
  authClient.updateUser.mockReset();
  refetchSession.mockReset();
}
