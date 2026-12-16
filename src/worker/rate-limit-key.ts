const mappedIPv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

// IPv6 を先頭の4グループ（/64）にまとめるのは、1つの接続が /64 を丸ごと持つので、
// アドレスを変えるだけで回数制限を何度でも避けられるため。
// 数えられない形（想定外の書式）は、まとめずにそのまま返す。キーを捨てると、全員が1つのバケツに入る
export function rateLimitKey(ip: string | undefined): string {
  if (!ip) {
    return "unknown";
  }
  if (!ip.includes(":")) {
    return ip;
  }
  const mapped = mappedIPv4.exec(ip);
  if (mapped?.[1]) {
    return mapped[1];
  }
  const [head = "", tail, ...rest] = ip.split("::");
  if (rest.length > 0) {
    return ip;
  }
  const front = head === "" ? [] : head.split(":");
  const back = tail === undefined || tail === "" ? [] : tail.split(":");
  const filler = tail === undefined ? 0 : 8 - front.length - back.length;
  const groups = [...front, ...Array<string>(Math.max(filler, 0)).fill("0"), ...back];
  if (groups.length !== 8 || !groups.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) {
    return ip;
  }
  const prefix = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}
