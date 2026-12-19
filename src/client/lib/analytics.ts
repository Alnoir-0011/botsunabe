import { type AnyRouter, rootRouteId } from "@tanstack/react-router";

type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

const scriptUrl = "https://www.googletagmanager.com/gtag/js";
const notFoundPath = "/not-found";

export function toRoutePath(fullPath: string): string {
  const path = fullPath.replace(/\$(\w+)/g, ":$1");
  return path.length > 1 ? path.replace(/\/$/, "") : path;
}

// 外部のサイトでも、オリジンだけにするのは、遷移元の URL のパスと検索パラメーターを、そのまま送らないため
export function toReferrer(referrer: string, ownOrigin: string): string {
  if (!URL.canParse(referrer)) {
    return "";
  }
  const { origin } = new URL(referrer);
  return origin === ownOrigin ? "" : `${origin}/`;
}

function titleOf(meta: unknown): string | undefined {
  if (!Array.isArray(meta)) {
    return undefined;
  }
  const entry = meta.find(
    (item): item is { title: string } => typeof item?.title === "string" && item.title !== "",
  );
  return entry?.title;
}

function currentPage(router: AnyRouter): { path: string; title: string } {
  const matches = router.state.matches;
  const last = matches.at(-1);
  // ルート以外にマッチしないのは、定義していない URL のとき。入力された URL を、そのまま送らないため
  const path = last?.routeId === rootRouteId ? notFoundPath : toRoutePath(last?.fullPath ?? "/");
  const title = [...matches]
    .reverse()
    .map((match) => titleOf(match.meta))
    .find(Boolean);
  return { path, title: title ?? document.title };
}

function installGtag(): Gtag {
  window.dataLayer = window.dataLayer ?? [];
  const dataLayer = window.dataLayer;
  const gtag: Gtag = function () {
    // biome-ignore lint/complexity/noArguments: gtag.js は、配列でなく arguments オブジェクトを dataLayer に積む形しか受け付けない
    dataLayer.push(arguments);
  };
  window.gtag = gtag;
  return gtag;
}

// GA の自動のページビューに任せないのは、実際の URL に招待トークンと鍋の ID が入るため。
// `set` で page_location を上書きするのは、拡張計測のイベントも、ブラウザの URL をそのまま持ち込むため
export function initAnalytics(router: AnyRouter, measurementId: string | undefined): () => void {
  if (!measurementId) {
    return () => {};
  }

  const gtag = installGtag();
  const script = document.createElement("script");
  script.async = true;
  script.src = `${scriptUrl}?id=${encodeURIComponent(measurementId)}`;
  document.head.append(script);

  gtag("js", new Date());
  gtag("config", measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const origin = window.location.origin;
  let previousLocation: string | undefined;
  const unsubscribe = router.subscribe("onResolved", ({ pathChanged }) => {
    const { path, title } = currentPage(router);
    const location = `${origin}${path}`;
    if (previousLocation === location && !pathChanged) {
      return;
    }
    gtag("set", {
      page_location: location,
      page_referrer: previousLocation ?? toReferrer(document.referrer, origin),
      page_title: title,
    });
    gtag("event", "page_view");
    previousLocation = location;
  });

  return () => {
    unsubscribe();
    script.remove();
    delete window.gtag;
    delete window.dataLayer;
  };
}
