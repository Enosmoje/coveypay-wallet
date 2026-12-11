import "server-only";

/**
 * SMS alerts to safety contacts: ready, but off until a provider is configured.
 * Both are South African-friendly and charge per message (roughly R0.25 to R0.40).
 *
 *   BulkSMS:    BULKSMS_TOKEN_ID + BULKSMS_TOKEN_SECRET   (https://www.bulksms.com)
 *   Clickatell: CLICKATELL_API_KEY                         (https://www.clickatell.com)
 */

export function smsProvider(): "bulksms" | "clickatell" | null {
  if (process.env.BULKSMS_TOKEN_ID && process.env.BULKSMS_TOKEN_SECRET) return "bulksms";
  if (process.env.CLICKATELL_API_KEY) return "clickatell";
  return null;
}

/** "082 123 4567" / "+27 82 123 4567" -> "+27821234567". Null if it doesn't look like a phone number. */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("00")) d = `+${d.slice(2)}`;
  if (/^0\d{9}$/.test(d)) d = `+27${d.slice(1)}`;
  if (/^27\d{9}$/.test(d)) d = `+${d}`;
  return /^\+\d{10,15}$/.test(d) ? d : null;
}

export async function sendSms(to: string, text: string): Promise<boolean> {
  const p = smsProvider();
  if (!p) return false;
  const body = text.slice(0, 300);
  try {
    if (p === "bulksms") {
      const auth = Buffer.from(`${process.env.BULKSMS_TOKEN_ID}:${process.env.BULKSMS_TOKEN_SECRET}`).toString("base64");
      const r = await fetch("https://api.bulksms.com/v1/messages", {
        method: "POST",
        headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
        body: JSON.stringify({ to, body }),
        signal: AbortSignal.timeout(6000),
      });
      return r.ok;
    }
    const r = await fetch("https://platform.clickatell.com/messages", {
      method: "POST",
      headers: { authorization: process.env.CLICKATELL_API_KEY!, "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ channel: "sms", to: to.replace("+", ""), content: body }] }),
      signal: AbortSignal.timeout(6000),
    });
    return r.ok;
  } catch (e) {
    console.warn("[sms]", (e as Error).message);
    return false;
  }
}
