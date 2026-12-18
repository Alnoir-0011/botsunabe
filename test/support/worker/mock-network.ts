import { network, unhandledRequests } from "@test/worker/network.ts";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { stubOpenAi } from "./openai.ts";

const message = "テストで差し替えていない外部への通信";

beforeAll(() => network.enable());

// 既定で応答を用意するのは、味付けが決まるたびにアラームが OpenAI を呼び、鍋を進めるテストの終了後にも、呼び出しが続くため。
// 送った本文を確かめるテストは、自分で stubOpenAi() を呼ぶ（あとから登録したものが優先される）
beforeEach(() => {
  stubOpenAi();
});

afterEach(() => {
  network.resetHandlers();
  expect(unhandledRequests.splice(0), message).toEqual([]);
});

afterAll(() => {
  network.disable();
  expect(unhandledRequests.splice(0), message).toEqual([]);
});
