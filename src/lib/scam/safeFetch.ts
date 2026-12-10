import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Fetch a user-supplied URL without letting it reach private networks (SSRF).
 * Resolves DNS first, blocks private/loopback/link-local ranges, follows at
 * most 3 redirects (re-checking each hop) and caps the body size.
 */

function isPrivate(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const m = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isPrivate(m[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

export async function assertPublicHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Private address");
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error("Private address");
}

export async function safeFetchText(
  url: string,
  { timeoutMs = 6000, maxBytes = 600_000 } = {},
): Promise<{ finalUrl: string; status: number; html: string }> {
  let current = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (!["http:", "https:"].includes(current.protocol)) throw new Error("Only http(s) URLs");
    if (current.port && !["80", "443"].includes(current.port)) throw new Error("Unusual port");
    await assertPublicHost(current.hostname);
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent":
          "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36 CoveyPayScamShield/1.0",
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-ZA,en;q=0.9",
      },
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, current);
      continue;
    }
    const reader = res.body?.getReader();
    let received = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        chunks.push(value);
        if (received > maxBytes) {
          await reader.cancel();
          break;
        }
      }
    }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
    return { finalUrl: current.toString(), status: res.status, html };
  }
  throw new Error("Too many redirects");
}
