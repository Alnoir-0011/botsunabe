export { Pot } from "./pot.ts";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
      }
      return Response.json({ ok: true });
    }
    return new Response("Not Found", { status: 404 });
  },
} satisfies ExportedHandler;
