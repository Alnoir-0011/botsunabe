import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { network, unhandledRequests } from "../../test/worker/network.ts";

const openAiUrl = "https://api.openai.com/v1/responses";

describe("Worker のテストから外部への通信", () => {
  it("鍋の Durable Object の中から呼んだ通信を、MSW のハンドラーで差し替えられる", async () => {
    const received: unknown[] = [];
    network.use(
      http.post(openAiUrl, async ({ request }) => {
        received.push(await request.json());
        return HttpResponse.json({ output_text: "一品" });
      }),
    );

    const body = await runInDurableObject(exports.Pot.getByName("outbound-mock"), async () => {
      const response = await fetch(openAiUrl, {
        method: "POST",
        body: JSON.stringify({ input: "<cards>札</cards>" }),
      });
      return response.json();
    });

    expect(body).toEqual({ output_text: "一品" });
    expect(received).toEqual([{ input: "<cards>札</cards>" }]);
  });

  it("差し替えていない通信は、本物の外部へ届かずに 500 で終わり、記録される", async () => {
    const response = await runInDurableObject(exports.Pot.getByName("outbound-unhandled"), () =>
      fetch(`${openAiUrl}.json`, { method: "POST" }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      message: "テストで差し替えていない外部への通信です",
    });
    expect(unhandledRequests.splice(0)).toEqual([`POST ${openAiUrl}.json`]);
  });
});
