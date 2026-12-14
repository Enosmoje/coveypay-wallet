"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, KeyRound, Loader2, Play, TriangleAlert } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";
import { ENDPOINTS, type Endpoint } from "@/lib/partner/spec";

const GROUPS: Endpoint["group"][] = ["Customers", "Guardians", "Duress", "Spending", "Check-in", "Alerts", "Incidents", "Webhooks", "Utility"];
const METHOD_STYLE: Record<Endpoint["method"], string> = {
  GET: "bg-sky-100 text-sky-900",
  POST: "bg-emerald-100 text-emerald-900",
  PATCH: "bg-amber-100 text-amber-900",
  DELETE: "bg-rose-100 text-rose-900",
};

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  return {
    copied,
    copy: async (id: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(id);
        setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
      } catch {
        /* clipboard blocked */
      }
    },
  };
}

function Code({ id, text, label }: { id: string; text: string; label: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="relative min-w-0">
      <pre className="max-h-80 overflow-auto rounded-xl bg-navy-950 p-3 pr-12 text-xs leading-relaxed text-silver-100" tabIndex={0} aria-label={label}>
        <code>{text}</code>
      </pre>
      <button
        type="button"
        onClick={() => void copy(id, text)}
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20"
        aria-label={copied === id ? "Copied" : `Copy ${label}`}
      >
        {copied === id ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

const KEY_STORE = "cp-sandbox-key";

export function DevConsole() {
  const [key, setKeyState] = useState("");
  // Kept for this browser tab, so the control-room demo can use it too.
  const setKey = (k: string) => {
    setKeyState(k);
    try {
      if (k) sessionStorage.setItem(KEY_STORE, k);
      else sessionStorage.removeItem(KEY_STORE);
    } catch {
      /* private mode */
    }
  };
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [origin, setOrigin] = useState("https://coveypay.co.za");
  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const k = sessionStorage.getItem(KEY_STORE);
      if (k) setKeyState(k);
    } catch {
      /* private mode */
    }
  }, []);
  const base = `${origin}/api/partner/v1`;
  const shownKey = key || "cps_test_YOUR_KEY";

  async function signup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/partner/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company, email }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error?.message ?? "Couldn't create a key.");
      setKey(j.api_key);
      setFresh(j.api_key);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const quick = useMemo(
    () => `# 1. Register a customer
curl -X POST ${base}/customers \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"ref":"cus_8841","first_name":"Thandi"}'

# 2. Add a guardian: share the invite_url it returns
curl -X POST ${base}/customers/cus_8841/contacts \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Sipho","relation":"Brother"}'

# 3. The Safety PIN was used
curl -X POST ${base}/customers/cus_8841/duress \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Idempotency-Key: login-7f3a" \\
  -H "Content-Type: application/json" \\
  -d '{"action":"start","context":"login"}'

# 4. Ask before every payment
curl -X POST ${base}/customers/cus_8841/duress/authorize \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"amount_cents":250000,"merchant":"Shell Sandton"}'`,
    [base, shownKey],
  );

  const node = useMemo(
    () => `// Node 18+ (server side only: never put the key in an app)
const KEY = process.env.COVEYPAY_SAFETY_KEY;
const API = "${base}";

async function safety(path, body, idempotencyKey) {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: \`Bearer \${KEY}\`,
      "Content-Type": "application/json",
      ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
    },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(\`\${json.error.code}: \${json.error.message}\`);
  return json;
}

// Before approving a payment:
const d = await safety("/customers/cus_8841/duress/authorize",
  { amount_cents: 250000, merchant: "Shell Sandton" }, "pay-" + paymentId);
if (d.decision === "DECLINE") return decline(d.decline_message); // "Insufficient funds"
if (d.duress_active) showBalance(d.display_balance_cents);`,
    [base],
  );

  return (
    <>
      <section id="sandbox" className="scroll-mt-20 bg-white py-10" aria-labelledby="sandbox-h">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="min-w-0">
            <h2 id="sandbox-h" className="flex items-center gap-2 text-xl font-semibold text-slate-900">
              <KeyRound className="h-5 w-5 text-lagoon-600" aria-hidden /> Get a sandbox key
            </h2>
            <p className="mt-1 text-sm text-slate-600">Free, instant, no card. Sandbox alerts reach guardians&apos; phones marked as tests, and never by SMS.</p>
            {fresh ? (
              <div className="mt-4 space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4" role="status">
                <p className="text-sm font-semibold text-emerald-900">Your sandbox key. Copy it now: it won&apos;t be shown again.</p>
                <Code id="key" text={fresh} label="Sandbox API key" />
                <p className="text-xs text-emerald-900">It&apos;s filled in below, so the examples and Try it buttons work straight away.</p>
              </div>
            ) : (
              <form onSubmit={signup} className="mt-4 space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="dv-co">Company</Label>
                  <Input id="dv-co" value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" required maxLength={80} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="dv-em">Work email</Label>
                  <Input id="dv-em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required maxLength={120} />
                </div>
                {err && (
                  <p className="flex items-start gap-1.5 text-sm text-rose-700" role="alert">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {err}
                  </p>
                )}
                <Button type="submit" loading={busy} className="w-full sm:w-auto">
                  Create sandbox key
                </Button>
              </form>
            )}
            <div className="mt-5 space-y-1">
              <Label htmlFor="dv-key">Key used on this page</Label>
              <Input
                id="dv-key"
                value={key}
                onChange={(e) => setKey(e.target.value.trim())}
                placeholder="cps_test_…"
                autoComplete="off"
                spellCheck={false}
                className="font-mono text-xs"
              />
              <p className="text-xs text-slate-500">Kept only in this page; it&apos;s gone when you reload.</p>
            </div>
          </div>
          <div className="min-w-0 space-y-4">
            <h3 className="font-semibold text-slate-900">Quickstart</h3>
            <Code id="curl" text={quick} label="Quickstart with curl" />
            <Code id="node" text={node} label="Node.js example" />
          </div>
        </div>
      </section>

      <section id="reference" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10" aria-labelledby="ref-h">
        <h2 id="ref-h" className="text-xl font-semibold text-slate-900">
          API reference
        </h2>
        <p className="mt-1 break-words text-sm text-slate-600">
          Base URL <code className="rounded bg-slate-100 px-1 text-slate-800">{base || "/api/partner/v1"}</code> · JSON in, JSON out
        </p>
        <div className="mt-6 space-y-8">
          {GROUPS.map((g) => (
            <div key={g}>
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{g}</h3>
              <div className="space-y-4">
                {ENDPOINTS.filter((e) => e.group === g).map((e) => (
                  <EndpointCard key={e.id} e={e} apiKey={key} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function EndpointCard({ e, apiKey }: { e: Endpoint; apiKey: string }) {
  const params = useMemo(() => [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), [e.path]);
  const [vals, setVals] = useState<Record<string, string>>({ ref: "cus_8841" });
  const [body, setBody] = useState(e.body ? JSON.stringify(e.body, null, 2) : "");
  const [out, setOut] = useState<{ status: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setOut(null);
    try {
      let path = e.path.replace(/^\/v1/, "");
      for (const p of params) path = path.replace(`{${p}}`, encodeURIComponent(vals[p] ?? ""));
      if (body.trim()) JSON.parse(body);
      const r = await fetch(`/api/partner/v1${path}`, {
        method: e.method,
        headers: { Authorization: `Bearer ${apiKey}`, ...(body.trim() && { "Content-Type": "application/json" }) },
        body: e.method === "GET" || e.method === "DELETE" || !body.trim() ? undefined : body,
      });
      setOut({ status: r.status, text: JSON.stringify(await r.json(), null, 2) });
    } catch (x) {
      setOut({ status: 0, text: x instanceof SyntaxError ? "The request body isn't valid JSON." : (x as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article id={e.id} className="scroll-mt-20 rounded-2xl border border-mist-deep bg-white p-4 sm:p-5" aria-labelledby={`${e.id}-h`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${METHOD_STYLE[e.method]}`}>{e.method}</span>
        <code className="min-w-0 break-all font-mono text-sm text-slate-900">{e.path}</code>
      </div>
      <h4 id={`${e.id}-h`} className="mt-2 font-semibold text-slate-900">
        {e.summary}
      </h4>
      <p className="mt-1 text-sm text-slate-600 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:text-slate-800">
        <Rich text={e.description} />
      </p>
      {e.fields && (
        <dl className="mt-3 divide-y divide-mist-deep rounded-xl border border-mist-deep text-sm">
          {e.fields.map((f) => (
            <div key={f.name} className="grid gap-1 px-3 py-2 sm:grid-cols-[180px_1fr]">
              <dt className="min-w-0">
                <code className="font-mono text-xs font-semibold text-slate-900">{f.name}</code>{" "}
                <span className="text-xs text-slate-500">
                  {f.type}
                  {f.required ? " · required" : ""}
                </span>
              </dt>
              <dd className="min-w-0 text-slate-600 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:text-slate-800">
                <Rich text={f.text} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="min-w-0 space-y-2">
          {params.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {params.map((p) => (
                <div key={p} className="min-w-0 flex-1 space-y-1">
                  <Label htmlFor={`${e.id}-${p}`}>{p}</Label>
                  <Input
                    id={`${e.id}-${p}`}
                    value={vals[p] ?? ""}
                    onChange={(x) => setVals((v) => ({ ...v, [p]: x.target.value }))}
                    className="font-mono text-xs"
                    placeholder={p === "id" ? "contact id" : "cus_8841"}
                  />
                </div>
              ))}
            </div>
          )}
          {e.body && (
            <div className="space-y-1">
              <Label htmlFor={`${e.id}-body`}>Request body</Label>
              <textarea
                id={`${e.id}-body`}
                value={body}
                onChange={(x) => setBody(x.target.value)}
                rows={Math.min(10, body.split("\n").length + 1)}
                spellCheck={false}
                className="w-full rounded-xl border border-slate-300 bg-navy-950 p-3 font-mono text-xs text-silver-100 focus:outline-none focus:ring-2 focus:ring-lagoon-500"
              />
            </div>
          )}
          <Button size="sm" onClick={() => void run()} disabled={!apiKey || busy} aria-describedby={!apiKey ? `${e.id}-needkey` : undefined}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} Try it
          </Button>
          {!apiKey && (
            <p id={`${e.id}-needkey`} className="text-xs text-slate-500">
              Get a sandbox key above to try it.
            </p>
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            {out ? (
              <span role="status">
                Response{" "}
                <span className={out.status >= 200 && out.status < 300 ? "text-emerald-700" : "text-rose-700"}>{out.status || "error"}</span>
              </span>
            ) : (
              "Example response"
            )}
          </p>
          <Code id={`${e.id}-out`} text={out ? out.text : JSON.stringify(e.response, null, 2)} label={`${e.summary} response`} />
        </div>
      </div>
    </article>
  );
}

/** Renders `backticks` as code. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/g).map((part, i) => (part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : <span key={i}>{part}</span>))}
    </>
  );
}
