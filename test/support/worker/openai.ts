import { HttpResponse, http } from "msw";
import { network } from "./network.ts";

export const responsesUrl = "https://api.openai.com/v1/responses";
export const moderationsUrl = "https://api.openai.com/v1/moderations";

export type DishJson = {
  title: string;
  tagline: string;
  concept: string;
  card_usages: string[];
  core_features: string[];
  yami_point: string;
};

// 札の枚数に合わせるのは、札ごとの使い方の件数が、札の枚数と違うと、鍋が失敗として扱うため
export function dishFor(cardCount: number): DishJson {
  return {
    title: "寝落ち会議室",
    tagline: "会議が長引くほど画面が暗くなるビデオ会議",
    concept:
      "予定時間を過ぎると、画面と声がだんだん暗く小さくなる。最後は全員の画面に布団がかかる。",
    card_usages: Array.from({ length: cardCount }, (_, index) => `札${index + 1}の使い方`),
    core_features: ["延長1分ごとに画面が暗くなる", "声が小さくなる", "議事録は寝言で残る"],
    yami_point: "一番偉い人の画面から先に暗くなる",
  };
}

// 実際の応答と同じ形にするのは、SDK が output の中身から output_text を組み立てるため
export function responsesBody(text: string, status: "completed" | "incomplete" = "completed") {
  return {
    id: "resp_test",
    object: "response",
    created_at: 0,
    status,
    model: "gpt-6-luna",
    output: [
      {
        type: "message",
        id: "msg_test",
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    parallel_tool_calls: false,
    tool_choice: "auto",
    tools: [],
  };
}

export function moderationBody(flagged: boolean) {
  return {
    id: "modr_test",
    model: "omni-moderation-latest",
    results: [{ flagged, categories: {} }],
  };
}

export type OpenAiRequests = { responses: unknown[]; moderations: unknown[] };

type StubOptions = {
  // 返す本文を、送られた札の枚数から作る
  respond?: (cardCount: number) => Response | Promise<Response>;
  // 関数を渡すと、Moderation に送られた文ごとに、引っかかるかを決める（札と一品を別々に扱うため）
  flagged?: boolean | ((texts: string[]) => boolean);
};

const cardCountOf = (body: unknown): number => {
  const input = (body as { input?: unknown }).input;
  return typeof input === "string" ? (input.match(/<card index=/g) ?? []).length : 0;
};

// 送られた本文を取っておくのは、名前を送っていないことなどを、テストが確かめられるようにするため
export function stubOpenAi({ respond, flagged = false }: StubOptions = {}): OpenAiRequests {
  const requests: OpenAiRequests = { responses: [], moderations: [] };
  network.use(
    http.post(responsesUrl, async ({ request }) => {
      const body = await request.json();
      requests.responses.push(body);
      if (respond) {
        return respond(cardCountOf(body));
      }
      return HttpResponse.json(responsesBody(JSON.stringify(dishFor(cardCountOf(body)))));
    }),
    http.post(moderationsUrl, async ({ request }) => {
      const body = (await request.json()) as { input?: unknown };
      requests.moderations.push(body);
      const texts = Array.isArray(body.input) ? (body.input as string[]) : [];
      return HttpResponse.json(
        moderationBody(typeof flagged === "function" ? flagged(texts) : flagged),
      );
    }),
  );
  return requests;
}
