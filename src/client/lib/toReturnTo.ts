const loginResultParams = new Set(["login", "error", "error_description"]);

function decodeKey(key: string): string {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

// URL や URLSearchParams で組み立て直さないのは、残す検索パラメーターが再エンコードされ、戻り先が変わるため。
// ログインの結果を除くのは、戻り先に付いたまま次のログインに使うと、login=success が2つになって成功のトーストが出ないため
export function toReturnTo(href: string): string {
  const hashStart = href.indexOf("#");
  const withoutHash = hashStart === -1 ? href : href.slice(0, hashStart);
  const hash = hashStart === -1 ? "" : href.slice(hashStart);
  const queryStart = withoutHash.indexOf("?");
  if (queryStart === -1) {
    return href;
  }

  const pathname = withoutHash.slice(0, queryStart);
  const kept = withoutHash
    .slice(queryStart + 1)
    .split("&")
    .filter((pair) => pair !== "" && !loginResultParams.has(decodeKey(pair.split("=")[0] ?? "")));
  return `${pathname}${kept.length > 0 ? `?${kept.join("&")}` : ""}${hash}`;
}
