// CoveyPay Safety for Investec Programmable Card
// ---------------------------------------------------------------------------
// Protects the cardholder if they are forced to pay (express kidnapping):
//
//   beforeTransaction  asks CoveyPay whether safety mode is on. If it is,
//                      only a small "decoy" amount can be spent; anything more
//                      is declined, and the cardholder's guardians are alerted
//                      silently with every attempt.
//   afterTransaction   sends each approved payment to CoveyPay's
//   afterDecline       unusual-spending checks (large, late-night, rapid,
//                      repeated declines) so guardians can be told.
//
// Investec gives beforeTransaction about 2 seconds. If CoveyPay can't answer
// in time (or is misconfigured), the card is APPROVED as normal: an outage on
// our side must never stop the cardholder's real payments.
//
// Settings live in env.json (see README.md). Amounts are cents, as Investec
// sends them. Works in the Investec online IDE simulator with a CoveyPay
// sandbox key (cps_test_…), which never sends SMS and marks alerts as tests.
// ---------------------------------------------------------------------------

const cpConfig = () => ({
  api: String(process.env.coveypayApiUrl || 'https://coveypay.co.za/api/partner/v1').replace(/\/+$/, ''),
  key: process.env.coveypayApiKey,
  ref: process.env.coveypayCustomerRef,
  budgetMs: Number(process.env.coveypayTimeoutMs) || 1500,
});

const cpConfigured = (c) => Boolean(c.key && c.ref && /^cps_(test|live)_/.test(c.key));

// One HTTP call with a hard time limit (fetch has no timeout of its own).
async function cpCall(c, method, path, body, idempotencyKey, timeoutMs) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error(`timeout after ${timeoutMs} ms`));
    }, timeoutMs);
  });
  const headers = { Authorization: `Bearer ${c.key}`, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  // Not awaited on purpose: it races the timeout below, so a slow CoveyPay never holds up a payment.
  const request = fetch(`${c.api}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: controller ? controller.signal : undefined,
  }).then(async (res) => {
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`CoveyPay ${res.status} ${(json.error && json.error.code) || ''}`.trim());
    return json;
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const cpIsZar = (t) => String(t.currencyCode || '').toLowerCase() === 'zar';

const cpMerchant = (t) => {
  const m = t.merchant || {};
  return [m.name, m.city].filter(Boolean).join(', ').slice(0, 80) || undefined;
};

// A stable id per transaction, so a retried call is never counted twice.
const cpTxnId = (t, tag) => {
  const card = String((t.card && t.card.id) || 'card').slice(-12);
  const when = String(t.dateTime || '').replace(/[^0-9]/g, '').slice(0, 14);
  return `inv-${tag}-${card}-${when}-${t.centsAmount}`.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 64);
};

// ATMs are the one channel the merchant code tells us for sure.
const cpChannel = (t) => {
  const code = String((t.merchant && t.merchant.category && t.merchant.category.code) || '');
  return code === '6010' || code === '6011' ? 'ATM' : undefined;
};

// Runs before Investec approves the card payment. true = approve, false = decline.
const beforeTransaction = async (authorization) => {
  const c = cpConfig();
  const started = Date.now();
  if (!cpConfigured(c)) {
    console.log('CoveyPay: not configured (check env.json), approving as normal');
    return true;
  }
  const ref = encodeURIComponent(c.ref);
  try {
    if (!cpIsZar(authorization)) {
      // Foreign currency: the amount isn't in rand, so only ask whether safety mode is on.
      const customer = await cpCall(c, 'GET', `/customers/${ref}`, null, null, c.budgetMs);
      const blocked = Boolean(customer.duress && customer.duress.active);
      console.log(`CoveyPay: ${blocked ? 'declined (safety mode on, foreign currency)' : 'approve'} in ${Date.now() - started} ms`);
      return !blocked;
    }
    const decision = await cpCall(
      c,
      'POST',
      `/customers/${ref}/duress/authorize`,
      { amount_cents: Math.round(Number(authorization.centsAmount)), merchant: cpMerchant(authorization) },
      cpTxnId(authorization, 'auth'),
      c.budgetMs,
    );
    console.log(
      `CoveyPay: ${decision.decision}${decision.duress_active ? ' (safety mode on)' : ''} in ${Date.now() - started} ms` +
        (decision.duress_active ? `, guardians notified: ${decision.contacts_notified}` : ''),
    );
    return decision.decision !== 'DECLINE';
  } catch (err) {
    // Fail open: never block real payments because CoveyPay is slow or down.
    console.log(`CoveyPay unreachable (${err.message}) after ${Date.now() - started} ms: approving as normal`);
    return true;
  }
};

// Sends a finished transaction to CoveyPay's unusual-spending checks.
async function cpReport(transaction, status) {
  const c = cpConfig();
  if (!cpConfigured(c) || !cpIsZar(transaction)) return;
  const id = cpTxnId(transaction, status === 'APPROVED' ? 'ok' : 'no');
  const body = {
    id,
    amount_cents: Math.round(Number(transaction.centsAmount)),
    status,
    merchant: cpMerchant(transaction),
    channel: cpChannel(transaction),
  };
  const when = Date.parse(transaction.dateTime);
  if (Number.isFinite(when)) body.occurred_at = new Date(when).toISOString();
  try {
    const score = await cpCall(c, 'POST', `/customers/${encodeURIComponent(c.ref)}/transactions`, body, id, 5000);
    const flags = (score.flags || []).map((f) => f.code).join(', ');
    console.log(`CoveyPay: ${status.toLowerCase()} payment checked${flags ? `, flags: ${flags}` : ', nothing unusual'}${score.alert_sent ? ', guardians alerted' : ''}`);
  } catch (err) {
    console.log(`CoveyPay: couldn't check this payment (${err.message})`);
  }
}

const afterTransaction = async (transaction) => {
  await cpReport(transaction, 'APPROVED');
};

const afterDecline = async (transaction) => {
  await cpReport(transaction, 'DECLINED');
};
