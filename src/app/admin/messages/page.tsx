import Link from "next/link";
import { CircleDot, Inbox, Mail, MailWarning } from "lucide-react";
import { guard } from "../guard";
import { listMessages, STATUSES, type Status } from "@/lib/contact/admin";
import { topicLabel } from "@/lib/contact/topics";
import { emailConfigured } from "@/lib/contact/store";
import { STATUS_STYLE, when } from "../shared";

export const dynamic = "force-dynamic";

const LABEL: Record<Status | "ALL", string> = { NEW: "New", REPLIED: "Replied", CLOSED: "Closed", SPAM: "Spam", ALL: "All" };
export default async function Messages({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const g = await guard("/admin/messages");
  if ("screen" in g) return g.screen;
  const { s } = await searchParams;
  const filter: Status | "ALL" = s === "ALL" || STATUSES.includes(s as Status) ? (s as Status | "ALL") : "NEW";
  const { rows, counts } = await listMessages(filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
            <Inbox className="h-6 w-6 text-lagoon-600" aria-hidden /> Business messages
          </h1>
          <p className="text-sm text-slate-600">
            {counts.UNREAD ? `${counts.UNREAD} unread · ` : ""}Signed in as {g.email}
          </p>
        </div>
      </div>

      {!emailConfigured() && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>Email isn&apos;t connected yet, so you won&apos;t get alerts and replies open in your own email app instead of sending from here.</span>
        </p>
      )}

      <nav aria-label="Filter messages" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {(["NEW", "REPLIED", "CLOSED", "SPAM", "ALL"] as const).map((k) => {
          const n = k === "ALL" ? counts.NEW + counts.REPLIED + counts.CLOSED + counts.SPAM : counts[k];
          const active = filter === k;
          return (
            <Link
              key={k}
              href={`/admin/messages?s=${k}`}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium ${
                active ? "bg-navy-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {LABEL[k]} <span className={active ? "text-silver-200" : "text-slate-500"}>{n}</span>
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          <Mail className="mx-auto mb-2 h-8 w-8 text-slate-400" aria-hidden />
          No {filter === "ALL" ? "" : LABEL[filter].toLowerCase() + " "}messages.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-mist-deep bg-white">
          {rows.map((m) => (
            <li key={m.id}>
              <Link href={`/admin/messages/${m.id}`} className="flex gap-3 px-4 py-3 hover:bg-slate-50 focus-visible:bg-slate-50">
                <span className="mt-1.5 w-2 shrink-0" aria-hidden>
                  {!m.read_at && m.status !== "SPAM" && <CircleDot className="h-2.5 w-2.5 text-lagoon-600" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className={`truncate ${m.read_at ? "font-medium text-slate-800" : "font-semibold text-slate-950"}`}>
                      {m.name}
                      {m.company ? <span className="font-normal text-slate-500"> · {m.company}</span> : null}
                      {!m.read_at && m.status !== "SPAM" && <span className="sr-only"> (unread)</span>}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">{when(m.created_at)}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-md px-1.5 py-0.5 font-medium ${STATUS_STYLE[m.status]}`}>{LABEL[m.status]}</span>
                    {m.source === "EMAIL" ? (
                      <>
                        <span className="rounded-md bg-violet-100 px-1.5 py-0.5 font-medium text-violet-900">Email</span>
                        <span className="min-w-0 truncate text-slate-600">{m.subject ?? "(no subject)"}</span>
                      </>
                    ) : (
                      <span className="text-slate-600">{topicLabel(m.topic)}</span>
                    )}
                  </span>
                  <span className="mt-1 line-clamp-2 break-words text-sm text-slate-600">{m.message}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
