import { spawnSync } from "node:child_process";
import { LOCAL_D1_ID } from "./local-d1.ts";

const result = spawnSync(
  "cf",
  ["d1", "migrations", "apply", LOCAL_D1_ID, "--local", ...process.argv.slice(2)],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
