import { HttpResponse, http } from "msw";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { network } from "./network.ts";

const unhandledRequests: string[] = [];

beforeAll(() => network.enable());

// setupNetwork() は未処理の通信を本物の外部へ通す既定値を変えられないため、
// どれにも当たらない通信を最後に受け止めるハンドラーで止める
beforeEach(() => {
  unhandledRequests.length = 0;
  network.use(
    http.all("*", ({ request }) => {
      unhandledRequests.push(`${request.method} ${request.url}`);
      return HttpResponse.error();
    }),
  );
});

afterEach(() => {
  network.resetHandlers();
  expect(unhandledRequests, "テストで差し替えていない外部への通信").toEqual([]);
});

afterAll(() => network.disable());
