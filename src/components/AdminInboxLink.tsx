"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Inbox } from "lucide-react";

function useAdminStatus() {
  const [s, setS] = useState<{ admin: boolean; unread: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => alive && setS({ admin: !!j.admin, unread: Number(j.unread) || 0 }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return s;
}

const unreadText = (n: number) => (n ? `${n} unread` : "No unread messages");

/** Side-menu link (desktop). Shows only for admin accounts. */
export function AdminInboxNavLink({ active }: { active: boolean }) {
  const s = useAdminStatus();
  if (!s?.admin) return null;
  return (
    <Link
      href="/admin/messages"
      aria-current={active ? "page" : undefined}
      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-silver-300 hover:bg-white/5 hover:text-white"
    >
      <Inbox className="h-4.5 w-4.5" aria-hidden /> Admin inbox
      {s.unread > 0 && (
        <span className="ml-auto rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-slate-950">
          {s.unread}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}

/** Card for the Security page (reachable from the phone's bottom bar). */
export function AdminInboxCard() {
  const s = useAdminStatus();
  if (!s?.admin) return null;
  return (
    <Link
      href="/admin/messages"
      className="flex items-center gap-3 rounded-2xl border border-navy-200 bg-navy-900 p-4 text-white shadow-sm hover:bg-navy-800"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10">
        <Inbox className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Admin inbox</span>
        <span className="block text-sm text-silver-200">Business messages · {unreadText(s.unread)}</span>
      </span>
      {s.unread > 0 && <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-sm font-semibold text-slate-950" aria-hidden>{s.unread}</span>}
      <ChevronRight className="h-5 w-5 shrink-0 text-silver-300" aria-hidden />
    </Link>
  );
}
