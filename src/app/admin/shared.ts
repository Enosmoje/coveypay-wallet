import type { Status } from "@/lib/contact/admin";

export const STATUS_STYLE: Record<Status, string> = {
  NEW: "bg-sky-100 text-sky-900",
  REPLIED: "bg-emerald-100 text-emerald-900",
  CLOSED: "bg-slate-200 text-slate-700",
  SPAM: "bg-rose-100 text-rose-900",
};

export function when(iso: string) {
  return new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
}
