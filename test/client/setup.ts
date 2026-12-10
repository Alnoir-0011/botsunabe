import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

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
});
