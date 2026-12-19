import type { Topic } from "./topics";

/** Shared by admin.ts and store.ts (kept apart so neither imports the other). */
export const STATUSES = ["NEW", "REPLIED", "CLOSED", "SPAM"] as const;
export type Status = (typeof STATUSES)[number];

export type Message = {
  id: string;
  topic: Topic;
  name: string;
  email: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  message: string;
  status: Status;
  emailed: boolean;
  read_at: string | null;
  replied_at: string | null;
  created_at: string;
  source: "FORM" | "EMAIL";
  subject: string | null;
  email_message_id: string | null;
};

export type Reply = {
  id: string;
  message_id: string;
  body: string;
  sent_by: string;
  email_status: "SENT" | "FAILED" | "NOT_CONFIGURED";
  email_error: string | null;
  created_at: string;
};
