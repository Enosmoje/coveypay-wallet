import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Mail, Phone, UserRound } from "lucide-react";
import { guard } from "../../guard";
import { getMessage, markRead, otherFrom } from "@/lib/contact/admin";
import { emailConfigured } from "@/lib/contact/store";
import { topicLabel } from "@/lib/contact/topics";
import { STATUS_STYLE, when } from "../../shared";
import { MessageActions } from "./MessageActions";

export const dynamic = "force-dynamic";

export default async function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(`/admin/messages/${id}`);
  if ("screen" in g) return g.screen;
  const found = await getMessage(id);
  if (!found) notFound();
  await markRead(id);
  const { message: m, replies } = found;
  const earlier = await otherFrom(m.email, m.id);
  const heading = m.source === "EMAIL" ? (m.subject ?? "(no subject)") : topicLabel(m.topic);

  return (
    <div className="space-y-4">
      <Link href="/admin/messages" className="inline-flex items-center gap-1 text-sm font-medium text-lagoon-700 hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> All messages
      </Link>

      <article className="rounded-2xl border border-mist-deep bg-white p-5 shadow-sm sm:p-6" aria-labelledby="msg-h">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 id="msg-h" className="break-words text-xl font-semibold text-slate-900">
              {heading}
            </h1>
            <p className="text-sm text-slate-500">
              {m.source === "EMAIL" ? "Emailed to hello@" : "Sent with the website form"} · {when(m.created_at)}
            </p>
          </div>
          <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[m.status]}`}>{m.status[0] + m.status.slice(1).toLowerCase()}</span>
        </div>

        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2 [&>*]:min-w-0">
          <div className="flex items-center gap-2">
            <UserRound className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <dt className="sr-only">Name</dt>
            <dd className="truncate font-medium text-slate-900">
              {m.name}
              {m.role ? <span className="font-normal text-slate-500"> · {m.role}</span> : null}
            </dd>
          </div>
          {m.company && (
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <dt className="sr-only">Company</dt>
              <dd className="truncate text-slate-700">{m.company}</dd>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <dt className="sr-only">Email</dt>
            <dd className="truncate">
              <a href={`mailto:${m.email}`} className="text-lagoon-700 underline">
                {m.email}
              </a>
            </dd>
          </div>
          {m.phone && (
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <dt className="sr-only">Phone</dt>
              <dd>
                <a href={`tel:${m.phone}`} className="text-lagoon-700 underline">
                  {m.phone}
                </a>
              </dd>
            </div>
          )}
        </dl>

        <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 text-[15px] leading-relaxed text-slate-800">{m.message}</p>
      </article>

      {earlier.length > 0 && (
        <section aria-labelledby="earlier-h" className="rounded-2xl border border-mist-deep bg-white p-4">
          <h2 id="earlier-h" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Other messages from {m.name.split(" ")[0]}
          </h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {earlier.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/messages/${o.id}`} className="block py-2 text-sm hover:underline">
                  <span className="text-xs text-slate-500">{when(o.created_at)} · </span>
                  <span className="text-slate-800">{o.subject ?? o.message.slice(0, 80)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {replies.length > 0 && (
        <section aria-labelledby="replies-h" className="space-y-2">
          <h2 id="replies-h" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Your replies
          </h2>
          {replies.map((r) => (
            <div key={r.id} className="rounded-2xl border border-mist-deep bg-white p-4">
              <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {when(r.created_at)} · {r.sent_by}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-medium ${
                    r.email_status === "SENT" ? "bg-emerald-100 text-emerald-900" : r.email_status === "FAILED" ? "bg-rose-100 text-rose-900" : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {r.email_status === "SENT" ? "Emailed" : r.email_status === "FAILED" ? "Not delivered" : "Saved only"}
                </span>
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">{r.body}</p>
              {r.email_error && <p className="mt-2 text-xs text-rose-700">{r.email_error}</p>}
            </div>
          ))}
        </section>
      )}

      <MessageActions
        id={m.id}
        status={m.status}
        email={m.email}
        firstName={m.name.split(" ")[0]}
        topic={topicLabel(m.topic)}
        subject={m.source === "EMAIL" ? m.subject : null}
        emailOn={emailConfigured()}
      />
    </div>
  );
}
