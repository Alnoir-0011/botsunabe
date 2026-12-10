import type { migrate } from "drizzle-orm/durable-sqlite/migrator";

// migrations.js は drizzle-kit が生成し直すため、型はこのファイルに分けて持つ
declare const config: Parameters<typeof migrate>[1];
export default config;
