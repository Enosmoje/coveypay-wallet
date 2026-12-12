"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, CheckCircle2, ExternalLink, Send, ShieldX, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui";
import type { Status } from "@/lib/contact/admin";

type Props = { id: string; status: Status; email: string; firstName: string; topic: string; subject?: string | null; emailOn: boolean };

export function MessageActions({ id, status, email, firstName, topic, subject, emailOn }: Props) {
  const router = useRouter();
  const [body, setBody] = useState(`Hi ${firstName},\n\nThank you for getting in touch with CoveyPay.\n\n\n\nKind regards,\n`);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action === "status" ? `status:${extra.status}` : action);
    setNote(null);
    try {
      const r = await fetch(`/api/admin/messages/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 423) {
        router.refresh();
        return;
      }
      if (!r.ok) throw new Error(j.error ?? "That didn't work. Try again.");
      if (action === "delete") {
        router.replace("/admin/messages");
        router.refresh();
        return;
      }
      if (action === "reply") {
        const s = j.reply?.email_status;
        if (s === "SENT") {
          setNote({ ok: true, text: `Reply emailed to ${email}.` });
          setBody("");
        } else if (s === "NOT_CONFIGURED") {
          setNote({ ok: false, text: "Saved, but email isn't connected yet. Use “Open in my email app” to send it." });
        } else {
          setNote({ ok: false, text: "Saved, but the email couldn't be delivered. See the error above, or send it from your email app." });
        }
      }
      router.refresh();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const mailSubject = subject ? (/^re:/i.test(subject) ? subject : `Re: ${subject}`) : `Re: your CoveyPay enquiry (${topic})`;
  const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(mailSubject)}&body=${encodeURIComponent(body)}`;

  return (
    <div className="space-y-4">
      <section aria-labelledby="reply-h" className="rounded-2xl border border-mist-deep bg-white p-5 shadow-sm">
        <h2 id="reply-h" className="font-semibold text-slate-900">
          Reply to {firstName}
        </h2>
        <p className="text-xs text-slate-500">
          {emailOn ? `Sent by email to ${email}. Their answer comes to your mailbox.` : "Email isn't connected yet: save the reply here and send it from your email app."}
        </p>
        <label htmlFor="reply-body" className="sr-only">
          Your reply
        </label>
        <textarea
          id="reply-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={9}
          maxLength={10000}
          className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] leading-relaxed text-slate-900 focus:border-lagoon-500 focus:outline-none focus:ring-2 focus:ring-lagoon-500/30"
        />
        {note && (
          <p
            role={note.ok ? "status" : "alert"}
            className={`mt-2 flex items-start gap-2 rounded-xl p-3 text-sm ${note.ok ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}
          >
            {note.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
            {note.text}
          </p>
        )}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button onClick={() => void act("reply", { body })} loading={busy === "reply"} disabled={!!busy || body.trim().length < 2} className="w-full sm:w-auto">
            <Send className="h-4 w-4" aria-hidden /> {emailOn ? "Send reply" : "Save reply"}
          </Button>
          <a
            href={mailto}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
          >
            <ExternalLink className="h-4 w-4" aria-hidden /> Open in my email app
          </a>
        </div>
      </section>

      <section aria-label="Organise" className="flex flex-wrap gap-2">
        {status !== "CLOSED" && (
          <Button variant="outline" size="sm" onClick={() => void act("status", { status: "CLOSED" })} loading={busy === "status:CLOSED"} disabled={!!busy}>
            <Archive className="h-4 w-4" aria-hidden /> Close
          </Button>
        )}
        {status !== "NEW" && (
          <Button variant="outline" size="sm" onClick={() => void act("status", { status: "NEW" })} loading={busy === "status:NEW"} disabled={!!busy}>
            <Undo2 className="h-4 w-4" aria-hidden /> Back to New
          </Button>
        )}
        {status !== "SPAM" && (
          <Button variant="outline" size="sm" onClick={() => void act("status", { status: "SPAM" })} loading={busy === "status:SPAM"} disabled={!!busy}>
            <ShieldX className="h-4 w-4" aria-hidden /> Spam
          </Button>
        )}
        {confirmDelete ? (
          <span className="inline-flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 px-3 py-1.5 text-sm text-rose-900" role="group" aria-label="Confirm delete">
            Delete for good?
            <Button size="sm" variant="danger" onClick={() => void act("delete")} loading={busy === "delete"} disabled={!!busy}>
              Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </span>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} disabled={!!busy} className="text-rose-700">
            <Trash2 className="h-4 w-4" aria-hidden /> Delete
          </Button>
        )}
      </section>
    </div>
  );
}
