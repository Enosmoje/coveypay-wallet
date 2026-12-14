import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileJson } from "lucide-react";
import { Logo } from "@/components/Logo";
import { API_VERSION, CREATED, ENDPOINTS, ERROR_CODES, GUIDE, WEBHOOK_EVENTS, WEBHOOK_SIGNING, type Endpoint } from "@/lib/partner/spec";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = {
  title: "CoveyPay Safety API reference",
  description: "Every endpoint of the CoveyPay Safety API v1, with fields, examples and errors. Also available as a PDF.",
};

const PDF_PATH = "/coveypay-safety-api-reference.pdf";
const ORIGIN = `https://${process.env.CANONICAL_HOST || "coveypay.co.za"}`;
const BASE = `${ORIGIN}/api/partner/v1`;
const GROUPS: Endpoint["group"][] = ["Utility", "Customers", "Guardians", "Duress", "Spending", "Check-in", "Alerts", "Incidents", "Webhooks"];
const METHOD_STYLE: Record<Endpoint["method"], string> = {
  GET: "bg-sky-100 text-sky-900",
  POST: "bg-emerald-100 text-emerald-900",
  PATCH: "bg-amber-100 text-amber-900",
  DELETE: "bg-rose-100 text-rose-900",
};

/** `code` in spec text → <code>. */
function Text({ children }: { children: string }) {
  return (
    <>
      {children.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") && part.endsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

function curl(e: Endpoint) {
  const id = e.path.startsWith("/v1/incidents") ? "inc_4f1c9a2b7d3e8f6a0b5c" : e.path.startsWith("/v1/webhooks") ? "wh_9c2e4a1b7f3d5e8a0c6b" : "gdn_2a7f";
  const url = BASE + e.path.replace(/^\/v1/, "").replace("{ref}", "cus_8841").replace("{id}", id) + (e.id === "list-incidents" ? "?status=open" : "");
  const lines = [`curl${e.method === "GET" ? "" : ` -X ${e.method}`} ${url}`, `  -H "Authorization: Bearer cps_test_…"`];
  if (e.idempotent) lines.push(`  -H "Idempotency-Key: 7f3c9e1a-…"`);
  if (e.body) lines.push(`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(e.body)}'`);
  return lines.join(" \\\n");
}

const anchor = (e: Endpoint) => `ep-${e.id}`;

export default function ApiReference() {
  const today = new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" }).format(new Date());
  return (
    <div className="api-ref min-h-dvh bg-white text-slate-800">
      <header className="no-print border-b border-slate-200">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
          <Logo href="/" />
          <Link href="/developers" className="text-sm font-medium text-lagoon-700 underline">
            Developer console
          </Link>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-4xl px-4 py-8 print:max-w-none print:p-0">
        <div className="border-b border-slate-200 pb-6">
          <p className="text-sm font-medium uppercase tracking-wide text-lagoon-700">API reference · v{API_VERSION}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">CoveyPay Safety API</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            Duress (Safety PIN) mode, guardian alerts, check-in alerts and unusual-spending checks for banking, wallet, insurance and security apps, with
            incidents and signed webhooks for control rooms. REST over HTTPS, JSON in and out, amounts in integer cents (ZAR).
          </p>
          <p className="mt-2 text-sm text-slate-500">
            Generated {today} from the same source as the OpenAPI file · {ORIGIN.replace("https://", "")}/developers/reference
          </p>
          <div className="no-print mt-4 flex flex-wrap gap-2">
            <a
              href={PDF_PATH}
              download
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-700"
            >
              <Download className="h-4 w-4" aria-hidden /> Download PDF
            </a>
            <PrintButton />
            <a
              href="/api/partner/v1/openapi.json"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
            >
              <FileJson className="h-4 w-4" aria-hidden /> OpenAPI JSON
            </a>
          </div>
        </div>

        <section aria-labelledby="basics" className="mt-8 space-y-4">
          <h2 id="basics" className="text-xl font-semibold text-slate-900">
            Basics
          </h2>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="font-medium text-slate-900">Base URL</dt>
            <dd className="break-all">
              <code>{BASE}</code>
            </dd>
            <dt className="font-medium text-slate-900">Authentication</dt>
            <dd>
              <code>Authorization: Bearer cps_test_…</code> (sandbox) or <code>cps_live_…</code> (live)
            </dd>
            <dt className="font-medium text-slate-900">Format</dt>
            <dd>
              JSON, UTF-8. Send <code>Content-Type: application/json</code> with a body.
            </dd>
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            {GUIDE.map((g) => (
              <div key={g.title} className="avoid-break rounded-xl border border-slate-200 p-4 text-sm">
                <h3 className="font-semibold text-slate-900">{g.title}</h3>
                <p className="mt-1 text-slate-600">
                  <Text>{g.text}</Text>
                </p>
              </div>
            ))}
          </div>
        </section>

        <nav aria-labelledby="toc" className="avoid-break mt-8 rounded-xl bg-slate-50 p-4">
          <h2 id="toc" className="text-xl font-semibold text-slate-900">
            Endpoints
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {GROUPS.map((g) => (
              <div key={g}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {ENDPOINTS.filter((e) => e.group === g).map((e) => (
                    <li key={e.id} className="flex min-w-0 items-baseline gap-2">
                      <span className={`w-14 shrink-0 rounded px-1 text-center font-mono text-[11px] font-semibold ${METHOD_STYLE[e.method]}`}>{e.method}</span>
                      <a href={`#${anchor(e)}`} className="min-w-0 break-words text-slate-800 hover:underline">
                        {e.summary}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        {GROUPS.map((g) => (
          <section key={g} aria-labelledby={`grp-${g}`} className="mt-10">
            <h2 id={`grp-${g}`} className="border-b border-slate-200 pb-2 text-xl font-semibold text-slate-900">
              {g}
            </h2>
            {ENDPOINTS.filter((e) => e.group === g).map((e) => (
              <article key={e.id} id={anchor(e)} aria-labelledby={`${anchor(e)}-h`} className="endpoint mt-6 scroll-mt-4">
                <h3 id={`${anchor(e)}-h`} className="text-lg font-semibold text-slate-900">
                  {e.summary}
                </h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-sm">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${METHOD_STYLE[e.method]}`}>{e.method}</span>
                  <span className="break-all">{e.path}</span>
                  {e.idempotent && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-sans text-xs text-slate-600">Idempotency-Key supported</span>}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  <Text>{e.description}</Text>
                </p>

                {e.query && e.query.length > 0 && (
                  <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label={`${e.summary}: query parameters`}>
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <caption className="pb-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Query parameters</caption>
                      <thead className="border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th scope="col" className="py-1 pr-3 font-medium">
                            Parameter
                          </th>
                          <th scope="col" className="py-1 pr-3 font-medium">
                            Type
                          </th>
                          <th scope="col" className="py-1 font-medium">
                            Description
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {e.query.map((f) => (
                          <tr key={f.name} className="border-b border-slate-100 align-top">
                            <td className="py-1.5 pr-3 font-mono text-xs">{f.name}</td>
                            <td className="py-1.5 pr-3 font-mono text-xs text-slate-600">{f.type}</td>
                            <td className="py-1.5 text-slate-700">
                              <Text>{f.text}</Text>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {e.fields && e.fields.length > 0 && (
                  <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label={`${e.summary}: body fields`}>
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <caption className="pb-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Body fields</caption>
                      <thead className="border-b border-slate-200 text-xs text-slate-500">
                        <tr>
                          <th scope="col" className="py-1 pr-3 font-medium">
                            Field
                          </th>
                          <th scope="col" className="py-1 pr-3 font-medium">
                            Type
                          </th>
                          <th scope="col" className="py-1 font-medium">
                            Description
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {e.fields.map((f) => (
                          <tr key={f.name} className="border-b border-slate-100 align-top">
                            <td className="py-1.5 pr-3 font-mono text-xs">
                              {f.name}
                              {f.required && <span className="ml-1 font-sans text-[10px] font-semibold uppercase text-rose-700">required</span>}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-xs text-slate-600">{f.type}</td>
                            <td className="py-1.5 text-slate-700">
                              <Text>{f.text}</Text>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="mt-3 grid gap-3 lg:grid-cols-2 print:grid-cols-1">
                  <figure className="min-w-0">
                    <figcaption className="text-xs font-semibold uppercase tracking-wide text-slate-500">Example request</figcaption>
                    <pre className="code mt-1" tabIndex={0}>{curl(e)}</pre>
                  </figure>
                  <figure className="min-w-0">
                    <figcaption className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Example response ({CREATED.includes(e.id) ? "201" : "200"})
                    </figcaption>
                    <pre className="code mt-1" tabIndex={0}>{json(e.response)}</pre>
                  </figure>
                </div>
              </article>
            ))}
          </section>
        ))}

        <section aria-labelledby="hooks" className="mt-10">
          <h2 id="hooks" className="border-b border-slate-200 pb-2 text-xl font-semibold text-slate-900">
            Webhook events and signatures
          </h2>
          <p className="mt-2 text-sm text-slate-700">
            Register an HTTPS address with <code>POST /v1/webhooks</code> and CoveyPay sends each event as a JSON <code>POST</code> the moment it happens.{" "}
            <Text>{WEBHOOK_SIGNING.retries}</Text>
          </p>
          <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Webhook event types">
            <table className="w-full min-w-[480px] text-left text-sm">
              <caption className="pb-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Event types</caption>
              <tbody>
                {WEBHOOK_EVENTS.map((ev) => (
                  <tr key={ev.type} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3 font-mono text-xs">{ev.type}</td>
                    <td className="py-1.5 text-slate-700">
                      <Text>{ev.text}</Text>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Webhook headers">
            <table className="w-full min-w-[480px] text-left text-sm">
              <caption className="pb-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Headers on every delivery</caption>
              <tbody>
                {WEBHOOK_SIGNING.headers.map((h) => (
                  <tr key={h.name} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3 font-mono text-xs">{h.name}</td>
                    <td className="py-1.5 text-slate-700">
                      <Text>{h.text}</Text>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2 print:grid-cols-1">
            <figure className="min-w-0">
              <figcaption className="text-xs font-semibold uppercase tracking-wide text-slate-500">Example event</figcaption>
              <pre className="code mt-1" tabIndex={0}>
                {json(WEBHOOK_SIGNING.example)}
              </pre>
            </figure>
            <figure className="min-w-0">
              <figcaption className="text-xs font-semibold uppercase tracking-wide text-slate-500">Verifying a signature (Node.js)</figcaption>
              <pre className="code mt-1" tabIndex={0}>
                {WEBHOOK_SIGNING.verify}
              </pre>
            </figure>
          </div>
        </section>

        <section aria-labelledby="errors" className="avoid-break mt-10">
          <h2 id="errors" className="border-b border-slate-200 pb-2 text-xl font-semibold text-slate-900">
            Errors
          </h2>
          <p className="mt-2 text-sm text-slate-700">
            Errors use the HTTP status and this body: <code>{`{"error":{"code":"…","message":"…","field":"…","request_id":"req_…"}}`}</code>
          </p>
          <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Error codes">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Code
                  </th>
                  <th scope="col" className="py-1 font-medium">
                    Meaning
                  </th>
                </tr>
              </thead>
              <tbody>
                {ERROR_CODES.map((e) => (
                  <tr key={e.status} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3 font-mono">{e.status}</td>
                    <td className="py-1.5 pr-3 font-mono text-xs">{e.code}</td>
                    <td className="py-1.5 text-slate-700">
                      <Text>{e.text}</Text>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="mt-10 border-t border-slate-200 pt-4 text-xs text-slate-500">
          CoveyPay Safety API v{API_VERSION} · Sandbox available now; live access by agreement · Questions: hello@coveypay.co.za ·{" "}
          {ORIGIN.replace("https://", "")}/developers
        </footer>
      </main>
    </div>
  );
}
