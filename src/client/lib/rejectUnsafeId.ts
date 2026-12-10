import { notFound } from "@tanstack/react-router";

// ID ごとの形式まで確かめないのは、発行方法がまだ決まっていないため。
// ここでは API の URL に埋め込んだときに、別の経路を指せる文字を通さない
export function rejectUnsafeId(id: string) {
  if (!/^[\w-]+$/.test(id)) {
    throw notFound();
  }
}
