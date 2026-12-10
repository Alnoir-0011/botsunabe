import { app } from "./app.ts";

export { Pot } from "./pot.ts";

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
