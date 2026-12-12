/** Shared by the form and the server. */
export const TOPICS = [
  { value: "BANK_PARTNERSHIP", slug: "bank", label: "Bank or fintech partnership" },
  { value: "SAFETY_API", slug: "safety-api", label: "Safety API: live access or a pilot" },
  { value: "INVESTMENT", slug: "investment", label: "Investment" },
  { value: "MEDIA", slug: "media", label: "Media or speaking" },
  { value: "OTHER", slug: "other", label: "Something else" },
] as const;

export type Topic = (typeof TOPICS)[number]["value"];
export const topicLabel = (t: string) => TOPICS.find((x) => x.value === t)?.label ?? t;
export const topicFromSlug = (s: string | null | undefined): Topic =>
  TOPICS.find((x) => x.slug === s || x.value === s)?.value ?? "BANK_PARTNERSHIP";
