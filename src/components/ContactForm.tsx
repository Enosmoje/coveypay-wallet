"use client";

import { useRef, useState } from "react";
import { CheckCircle2, Send, TriangleAlert } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";
import { TOPICS, type Topic } from "@/lib/contact/topics";

type Field = "topic" | "name" | "email" | "company" | "role" | "phone" | "message";

/** Business contact form. `id` keeps field ids unique if it appears twice on a page. */
export function ContactForm({ initialTopic = "BANK_PARTNERSHIP", id = "cf" }: { initialTopic?: Topic; id?: string }) {
  const [topic, setTopic] = useState<Topic>(initialTopic);
  const [v, setV] = useState({ name: "", email: "", company: "", role: "", phone: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; field?: Field } | null>(null);
  const [sent, setSent] = useState(false);
  const startedAt = useRef<number>(0);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!startedAt.current) startedAt.current = Date.now();
    setV((s) => ({ ...s, [k]: e.target.value }));
    if (err?.field === k) setErr(null);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, ...v, startedAt: startedAt.current || Date.now() - 60_000 }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr({ text: j.error ?? "We couldn't send your message. Please try again.", field: j.field });
        if (j.field) formRef.current?.querySelector<HTMLElement>(`#${id}-${j.field}`)?.focus();
        return;
      }
      setSent(true);
    } catch {
      setErr({ text: "No connection. Check your internet and try again." });
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden />
        <p className="mt-3 text-lg font-semibold text-emerald-950">Thanks, {v.name.split(" ")[0]}. Your message is with us.</p>
        <p className="mt-1 text-sm text-emerald-900">We usually reply within one working day, to {v.email}.</p>
      </div>
    );
  }

  const fieldProps = (f: Field) => ({
    id: `${id}-${f}`,
    "aria-invalid": err?.field === f || undefined,
    "aria-describedby": err?.field === f ? `${id}-err` : undefined,
  });

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-800">What would you like to talk about?</legend>
        <div className="flex flex-wrap gap-2">
          {TOPICS.map((t) => (
            <label
              key={t.value}
              className={`cursor-pointer rounded-xl border px-3 py-2 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lagoon-500 ${
                topic === t.value ? "border-navy-700 bg-navy-800 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
              }`}
            >
              <input type="radio" name={`${id}-topic`} value={t.value} checked={topic === t.value} onChange={() => setTopic(t.value)} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-1">
          <Label htmlFor={`${id}-name`}>Your name</Label>
          <Input {...fieldProps("name")} value={v.name} onChange={set("name")} autoComplete="name" required maxLength={80} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-email`}>Work email</Label>
          <Input {...fieldProps("email")} type="email" value={v.email} onChange={set("email")} autoComplete="email" required maxLength={120} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-company`}>
            Company <span className="font-normal text-slate-500">(optional)</span>
          </Label>
          <Input {...fieldProps("company")} value={v.company} onChange={set("company")} autoComplete="organization" maxLength={120} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-role`}>
            Your role <span className="font-normal text-slate-500">(optional)</span>
          </Label>
          <Input {...fieldProps("role")} value={v.role} onChange={set("role")} autoComplete="organization-title" maxLength={80} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor={`${id}-phone`}>
            Phone <span className="font-normal text-slate-500">(optional, if you&apos;d like a call)</span>
          </Label>
          <Input {...fieldProps("phone")} type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} autoComplete="tel" maxLength={20} placeholder="082 123 4567" />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${id}-message`}>Message</Label>
        <textarea
          {...fieldProps("message")}
          value={v.message}
          onChange={set("message")}
          required
          rows={5}
          maxLength={4000}
          placeholder="Tell us about your organisation and what you have in mind."
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-lagoon-500 focus:outline-none focus:ring-2 focus:ring-lagoon-500/30 aria-[invalid=true]:border-rose-500"
        />
        <p className="text-right text-xs text-slate-500" aria-live="polite">
          {v.message.length > 3500 ? `${4000 - v.message.length} characters left` : ""}
        </p>
      </div>

      {/* Hidden from people; bots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} />
      </div>

      {err && (
        <p id={`${id}-err`} role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {err.text}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">We use your details only to reply to you, and never share them.</p>
        <Button type="submit" loading={busy} className="w-full shrink-0 sm:w-auto">
          <Send className="h-4 w-4" aria-hidden /> Send message
        </Button>
      </div>
    </form>
  );
}
