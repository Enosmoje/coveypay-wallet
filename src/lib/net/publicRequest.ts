import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import zlib from "node:zlib";

/**
 * HTTP requests to addresses that came from users or partners (store URLs,
 * webhook endpoints) without letting them reach private networks (SSRF).
 *
 * The address check happens inside the connection's own DNS lookup, so the
 * IP that is checked is the IP that is connected to: a name can't pass the
 * check and then switch to an internal address (DNS rebinding).
 * Redirects are not followed; callers decide what to do with a 3xx.
 */

export class PrivateAddressError extends Error {
  constructor() {
    super("Private address");
  }
}

export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || /^fe[89ab]/.test(s) || s.startsWith("ff");
  }
  return true; // not an IP at all: refuse
}

export function isPrivateHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) return isPrivateIp(host);
  return host === "localhost" || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host);
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** A dns.lookup replacement that refuses private addresses. */
function publicLookup(hostname: string, options: { all?: boolean; family?: number } | number, cb: LookupCb) {
  const opts = typeof options === "number" ? { family: options } : (options ?? {});
  dnsLookup(hostname, { all: true, family: opts.family }, (err, addrs) => {
    if (err) return cb(err, "");
    const list = addrs as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) return cb(new PrivateAddressError() as NodeJS.ErrnoException, "");
    if (opts.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export type PublicResponse = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };

export async function publicRequest(
  url: URL,
  opts: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    /** Stop reading after this many bytes (the rest is ignored). */
    maxBytes?: number;
    /** Local tests only. */
    allowPrivate?: boolean;
  } = {},
): Promise<PublicResponse> {
  const { method = "GET", headers = {}, body, timeoutMs = 6000, maxBytes = 600_000, allowPrivate = false } = opts;
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http(s) URLs");
  // Literal IPs never go through the lookup, so check them here.
  if (!allowPrivate && isPrivateHostname(url.hostname)) throw new PrivateAddressError();

  const lib = url.protocol === "https:" ? https : http;
  return new Promise<PublicResponse>((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        headers: { ...(body !== undefined && { "content-length": String(Buffer.byteLength(body)) }), ...headers },
        lookup: allowPrivate ? undefined : (publicLookup as unknown as typeof dnsLookup),
        agent: false, // a fresh connection each time, always through the check above
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let cut = false;
        res.on("data", (c: Buffer) => {
          if (cut) return;
          size += c.length;
          chunks.push(c);
          if (size > maxBytes) {
            cut = true;
            res.destroy();
            finish();
          }
        });
        res.on("end", finish);
        res.on("error", (e) => (cut ? undefined : reject(e)));
        let done = false;
        function finish() {
          if (done) return;
          done = true;
          clearTimeout(overall);
          let buf = Buffer.concat(chunks);
          const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
          const limits = { maxOutputLength: maxBytes * 4, finishFlush: zlib.constants.Z_SYNC_FLUSH };
          try {
            if (enc === "gzip") buf = zlib.gunzipSync(buf, limits);
            else if (enc === "deflate") buf = zlib.inflateSync(buf, limits);
            else if (enc === "br") buf = zlib.brotliDecompressSync(buf, { maxOutputLength: maxBytes * 4, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
          } catch {
            /* keep what we have: a cut-off or odd body is still usable as text */
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: buf });
        }
      },
    );
    // `timeout` above is for idle sockets; this caps the whole request.
    const overall = setTimeout(() => req.destroy(new Error(`No answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
    req.on("timeout", () => req.destroy(new Error(`No answer within ${Math.round(timeoutMs / 1000)} s`)));
    req.on("error", (e) => {
      clearTimeout(overall);
      reject(e);
    });
    if (body !== undefined) req.write(body);
    req.end();
  });
}
