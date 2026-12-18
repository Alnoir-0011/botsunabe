import { createServer } from "node:http";

// OpenAI の代わりに、E2E の Worker が呼ぶスタブ。接続先は .dev.vars.e2e の OPENAI_BASE_URL で向ける。
// 応答を遅らせるのは、「煮込み中」の表示が、E2E の確認の間に消えないことを確かめられるようにするため
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const delayMs = 3000;

const calls = { responses: 0, moderations: 0 };

function dishJson(input: string): string {
  const cardCount = (input.match(/<card index=/g) ?? []).length;
  return JSON.stringify({
    title: "寝落ち会議室",
    tagline: "会議が長引くほど画面が暗くなるビデオ会議",
    concept:
      "予定時間を過ぎると、画面と声がだんだん暗く小さくなる。最後は全員の画面に布団がかかる。",
    card_usages: Array.from({ length: cardCount }, (_, index) => `札${index + 1}の使い方`),
    core_features: ["延長1分ごとに画面が暗くなる", "声が小さくなる", "議事録は寝言で残る"],
    yami_point: "一番偉い人の画面から先に暗くなる",
  });
}

function send(response: import("node:http").ServerResponse, body: unknown) {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const url = new URL(request.url ?? "/", `http://localhost:${port}`);
    if (request.method === "GET" && url.pathname === "/__calls") {
      return send(response, calls);
    }
    if (request.method === "POST" && url.pathname === "/v1/responses") {
      calls.responses += 1;
      let input: string;
      try {
        ({ input } = JSON.parse(Buffer.concat(chunks).toString()) as { input: string });
      } catch {
        response.writeHead(400);
        return response.end();
      }
      return setTimeout(
        () =>
          send(response, {
            id: "resp_stub",
            object: "response",
            created_at: 0,
            status: "completed",
            model: "gpt-6-luna",
            output: [
              {
                type: "message",
                id: "msg_stub",
                status: "completed",
                role: "assistant",
                content: [{ type: "output_text", text: dishJson(input), annotations: [] }],
              },
            ],
            parallel_tool_calls: false,
            tool_choice: "auto",
            tools: [],
          }),
        delayMs,
      );
    }
    if (request.method === "POST" && url.pathname === "/v1/moderations") {
      calls.moderations += 1;
      return send(response, {
        id: "modr_stub",
        model: "omni-moderation-latest",
        results: [{ flagged: false, categories: {} }],
      });
    }
    response.writeHead(404).end();
  });
}).listen(port, "127.0.0.1");
