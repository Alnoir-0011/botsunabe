import { network, unhandledRequests } from "@test/worker/network.ts";
import { afterAll, afterEach, beforeAll, expect } from "vitest";

const message = "テストで差し替えていない外部への通信";

beforeAll(() => network.enable());

afterEach(() => {
  network.resetHandlers();
  expect(unhandledRequests.splice(0), message).toEqual([]);
});

afterAll(() => {
  network.disable();
  expect(unhandledRequests.splice(0), message).toEqual([]);
});
