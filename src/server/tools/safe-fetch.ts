import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * Fetches public web pages from addresses that customers or search results give
 * us. Anything inside a private network is refused, also after redirects.
 */
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Only 2000::/3 is public IPv6. These are the special ranges inside it.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) return publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
  return false;
}

export class BlockedUrlError extends Error {}

async function resolvePublic(url: URL): Promise<{ address: string; family: 4 | 6 }> {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new BlockedUrlError("Only web addresses are allowed");
  if (url.username || url.password) throw new BlockedUrlError("Addresses with a login are not allowed");
  if (url.port && url.port !== "80" && url.port !== "443") throw new BlockedUrlError("Unusual ports are not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  if (!found.length || found.some((a) => !isPublicAddress(a.address))) {
    throw new BlockedUrlError("That address is not on the public internet");
  }
  return found[0] as { address: string; family: 4 | 6 };
}

export async function safeFetchText(input: string, { maxBytes = 1_000_000, timeoutMs = 12_000 } = {}) {
  let url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  for (let hop = 0; hop < 5; hop++) {
    const { address, family } = await resolvePublic(url);
    // Connect to the address we just checked, so a second DNS answer cannot swap it.
    const dispatcher = new Agent({
      connect: {
        lookup: (_h, o, cb) =>
          o.all ? cb(null, [{ address, family }]) : (cb as (e: null, a: string, f: number) => void)(null, address, family),
      },
    });
    try {
      const res = await undiciFetch(url, {
        dispatcher, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "BizMate/1.0 (website reader)", accept: "text/html,text/plain;q=0.8" },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url);
        continue;
      }
      if (!res.ok) throw new Error(`The page answered with ${res.status}`);
      if (!/^text\/|xhtml/.test(res.headers.get("content-type") ?? "")) throw new Error("That is not a web page");
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const c of res.body ?? []) {
        size += c.byteLength;
        if (size > maxBytes) break;
        chunks.push(c);
      }
      return { url: url.href, text: Buffer.concat(chunks).toString("utf8") };
    } finally {
      dispatcher.destroy().catch(() => {});
    }
  }
  throw new Error("Too many redirects");
}
