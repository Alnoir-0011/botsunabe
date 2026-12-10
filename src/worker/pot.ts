import { DurableObject } from "cloudflare:workers";

export class Pot extends DurableObject {
  ping(): string {
    return "pong";
  }
}
