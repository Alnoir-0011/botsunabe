import "@testing-library/jest-dom/vitest";
import { resetAuthClient } from "@test/client/authClient.ts";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// 実物を使わないのは、ログイン状態をモジュールに持ち続け、テストが互いに影響するため
vi.mock("@/client/lib/authClient.ts", () => import("@test/client/authClient.ts"));

// jsdom の未実装のまま残さないのは、ルーターが画面を移るたびに呼び、テストの出力が警告で埋まるため
window.scrollTo = () => {};
// jsdom の未実装のまま残さないのは、動きを減らす設定を読む画面がどのテストでも落ちるため
window.matchMedia = (query) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }) as unknown as MediaQueryList;

afterEach(() => {
  cleanup();
  resetAuthClient();
});
