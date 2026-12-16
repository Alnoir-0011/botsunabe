import { describe, expect, it } from "vitest";
import { rateLimitKey } from "@/worker/rate-limit-key.ts";

describe("回数制限のキー", () => {
  it("IPv4 は、そのまま使う", () => {
    expect(rateLimitKey("203.0.113.7")).toBe("203.0.113.7");
  });

  it("ヘッダーがなければ unknown にする", () => {
    expect(rateLimitKey(undefined)).toBe("unknown");
    expect(rateLimitKey("")).toBe("unknown");
  });

  it("IPv6 は、先頭の64ビット（/64）にまとめる", () => {
    expect(rateLimitKey("2001:db8:1234:5678:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1234:5678::/64");
  });

  it("同じ /64 の別のアドレスは、同じキーになる", () => {
    expect(rateLimitKey("2001:db8:1:2:1:2:3:4")).toBe(rateLimitKey("2001:db8:1:2:ffff:0:0:1"));
  });

  it("違う /64 は、違うキーになる", () => {
    expect(rateLimitKey("2001:db8:1:2::1")).not.toBe(rateLimitKey("2001:db8:1:3::1"));
  });

  it.each([
    ["::1", "0:0:0:0::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["2001:db8:0:0:0:0:0:1", "2001:db8:0:0::/64"],
    ["2001:0db8:0001:0002::1", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2::1", "2001:db8:1:2::/64"],
    ["fe80::", "fe80:0:0:0::/64"],
  ])("省略や大文字・ゼロ埋めがあっても、同じ形にそろえる（%s）", (ip, key) => {
    expect(rateLimitKey(ip)).toBe(key);
  });

  it("IPv4 を写した IPv6 は、IPv4 として扱う", () => {
    expect(rateLimitKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it.each([
    "2001:db8::1::2",
    "2001:db8:1:2:3:4:5",
    "2001:db8:1:2:3:4:5:6:7",
    "2001:zz8::1",
    "2001:db8::192.0.2.1",
  ])("数えられない形（%s）は、そのまま返す", (ip) => {
    expect(rateLimitKey(ip)).toBe(ip);
  });
});
