import "server-only";
import { publicRequest } from "@/lib/net/publicRequest";

/**
 * Fetch a user-supplied store URL without letting it reach private networks
 * (SSRF). The private-address check runs inside each connection's own DNS
 * lookup (see publicRequest), follows at most 3 redirects (each hop checked
 * the same way) and caps the body size.
 */
export async function safeFetchText(
  url: string,
  { timeoutMs = 6000, maxBytes = 600_000 } = {},
): Promise<{ finalUrl: string; status: number; html: string }> {
  let current = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (!["http:", "https:"].includes(current.protocol)) throw new Error("Only http(s) URLs");
    if (current.port && !["80", "443"].includes(current.port)) throw new Error("Unusual port");
    if (current.username || current.password) throw new Error("Credentials in URL");
    const res = await publicRequest(current, {
      timeoutMs,
      maxBytes,
      headers: {
        "user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36 CoveyPayScamShield/1.0",
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-ZA,en;q=0.9",
        "accept-encoding": "gzip, deflate, br",
      },
    });
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(Array.isArray(location) ? location[0] : location, current);
      continue;
    }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(res.body);
    return { finalUrl: current.toString(), status: res.status, html };
  }
  throw new Error("Too many redirects");
}
