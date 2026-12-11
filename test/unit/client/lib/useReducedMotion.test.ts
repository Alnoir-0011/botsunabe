import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReducedMotion } from "@/client/lib/useReducedMotion.ts";

function stubMotionSetting(initial: boolean) {
  const listeners = new Set<() => void>();
  let reduced = initial;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(prefers-reduced-motion: reduce)" && reduced;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));

  return {
    listeners,
    change(next: boolean) {
      reduced = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

describe("useReducedMotion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([true, false])("動きを減らす設定が %s なら、同じ値を返す", (setting) => {
    stubMotionSetting(setting);

    const { result } = renderHook(() => useReducedMotion());

    expect(result.current).toBe(setting);
  });

  it("表示中に設定を変えると、返す値も変わる", () => {
    const motion = stubMotionSetting(false);
    const { result } = renderHook(() => useReducedMotion());

    act(() => motion.change(true));

    expect(result.current).toBe(true);
  });

  it("画面から外れると、設定の監視をやめる", () => {
    const motion = stubMotionSetting(false);
    const { unmount } = renderHook(() => useReducedMotion());

    expect(motion.listeners.size).toBe(1);

    unmount();

    expect(motion.listeners.size).toBe(0);
  });
});
