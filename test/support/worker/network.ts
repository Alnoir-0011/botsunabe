import { setupNetwork } from "@msw/cloudflare";
import { HttpNetworkFrame } from "msw/experimental";

export const unhandledRequests: string[] = [];

export const network = setupNetwork();

// 既定の "error" を選ばないのは、URL が .json や .txt で終わる通信を静的ファイルとみなして素通しするため
network.configure({
  onUnhandledFrame({ frame }) {
    unhandledRequests.push(
      frame instanceof HttpNetworkFrame
        ? `${frame.data.request.method} ${frame.data.request.url}`
        : `${frame.protocol} の通信`,
    );
    throw new Error("テストで差し替えていない外部への通信です");
  },
});
