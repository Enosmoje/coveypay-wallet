// Runs main.js the way Investec's card VM does (process.env + fetch + timers,
// no modules) against a CoveyPay API, and checks every path.
//
//   node integrations/investec/test/simulate.mjs http://localhost:3100
//
// Uses a fresh CoveyPay sandbox key each run (self-serve sign-up).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import vm from "node:vm";

const base = (process.argv[2] || "http://localhost:3100").replace(/\/$/, "");
const api = `${base}/api/partner/v1`;
const code = readFileSync(new URL("../main.js", import.meta.url), "utf8");

function load(env) {
  const logs = [];
  const ctx = vm.createContext({
    process: { env },
    fetch,
    AbortController,
    setTimeout,
    clearTimeout,
    console: { log: (...a) => logs.push(a.join(" ")) },
    encodeURIComponent,
    Date,
    JSON,
    Math,
    Number,
    String,
    Boolean,
    Promise,
    Error,
  });
  const hooks = vm.runInContext(`${code}\n;({ beforeTransaction, afterTransaction, afterDecline })`, ctx);
  return { ...hooks, logs };
}

const auth = (cents, extra = {}) => ({
  accountNumber: "10011234567",
  dateTime: new Date().toISOString(),
  centsAmount: cents,
  currencyCode: "zar",
  type: "card",
  reference: "simulation",
  card: { id: "65172" },
  merchant: { category: { code: "5462", key: "bakeries", description: "Bakeries" }, name: "Woolworths Sandton", city: "Johannesburg", country: { code: "ZA", alpha3: "ZAF", name: "South Africa" } },
  ...extra,
});

async function call(method, path, key, body) {
  const r = await fetch(`${api}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}

let pass = 0, fail = 0;
const check = (name, ok, info = "") => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  ${info}`}`);
};
const timed = async (fn) => {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
};

// --- setup: sandbox key, customer, guardian ---
const signup = await fetch(`${base}/api/partner/signup`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ company: "Investec card test", email: "test@example.com" }),
}).then((r) => r.json());
const key = signup.api_key;
const ref = `investec-card-${Date.now()}`;
await call("POST", "/customers", key, { ref, first_name: "Thandi", decoy_balance_cents: 100000 });
await call("POST", `/customers/${ref}/contacts`, key, { name: "Sipho", relation: "Brother" });
const env = { coveypayApiUrl: api, coveypayApiKey: key, coveypayCustomerRef: ref, coveypayTimeoutMs: "1500" };

// --- normal day ---
let card = load(env);
let [ok, ms] = await timed(() => card.beforeTransaction(auth(25000)));
check(`normal R250 approved (${ms} ms)`, ok === true, card.logs);
[ok] = await timed(() => card.beforeTransaction(auth(900000)));
check("normal R9,000 approved (CoveyPay never blocks outside safety mode)", ok === true, card.logs);

// --- safety mode ---
await call("POST", `/customers/${ref}/duress`, key, { action: "start", context: "login" });
card = load(env);
[ok, ms] = await timed(() => card.beforeTransaction(auth(250000, { merchant: { name: "Shell Sandton", city: "Johannesburg", category: { code: "5541" } } })));
check(`safety mode R2,500 declined (${ms} ms)`, ok === false, card.logs);
check("decline answers well inside Investec's 2 s", ms < 2000, ms);
[ok] = await timed(() => card.beforeTransaction(auth(30000)));
check("safety mode R300 approved from decoy", ok === true, card.logs);
[ok] = await timed(() => card.beforeTransaction(auth(80000)));
check("safety mode R800 declined (only R700 decoy left)", ok === false, card.logs);
[ok] = await timed(() => card.beforeTransaction(auth(5000, { currencyCode: "usd" })));
check("safety mode foreign currency declined", ok === false, card.logs);
const alerts = await call("GET", `/customers/${ref}/alerts`, key);
await new Promise((r) => setTimeout(r, 800)); // deferred alerts
const alerts2 = await call("GET", `/customers/${ref}/alerts`, key);
check("guardian alerts recorded for each attempt", alerts2.data.filter((a) => a.type === "DURESS").length >= 4, JSON.stringify(alerts.data.map((a) => a.title)));
await call("POST", `/customers/${ref}/duress`, key, { action: "end" });
card = load(env);
[ok] = await timed(() => card.beforeTransaction(auth(250000)));
check("after safety mode ends, R2,500 approved", ok === true, card.logs);

// --- unusual spending (afterTransaction / afterDecline) ---
card = load(env);
await card.afterTransaction(auth(600000, { dateTime: new Date().toISOString() }));
check("afterTransaction R6,000 flagged LARGE + guardians alerted", card.logs.some((l) => l.includes("LARGE") && l.includes("guardians alerted")), card.logs);
card = load(env);
for (let i = 0; i < 3; i++) await card.afterDecline(auth(90000 + i, { dateTime: new Date(Date.now() + i * 1000).toISOString() }));
check("3 declines flagged DECLINES", card.logs.some((l) => l.includes("DECLINES")), card.logs);
card = load(env);
const t = auth(600000, { dateTime: new Date().toISOString() });
await card.afterTransaction(t);
await card.afterTransaction(t);
check("same transaction twice is not double counted", card.logs.length === 2, card.logs);

// --- failure modes: never block real payments ---
card = load({ ...env, coveypayApiUrl: "http://127.0.0.1:9/api/partner/v1" });
[ok, ms] = await timed(() => card.beforeTransaction(auth(250000)));
check(`CoveyPay down: approved (${ms} ms)`, ok === true && ms < 1700, card.logs);
// A server that takes 3 s to answer (started here, so the test needs nothing else).
const slow = createServer((_req, res) => setTimeout(() => res.end("{}"), 3000));
await new Promise((r) => slow.listen(0, "127.0.0.1", r));
card = load({ ...env, coveypayApiUrl: `http://127.0.0.1:${slow.address().port}/api/partner/v1` });
[ok, ms] = await timed(() => card.beforeTransaction(auth(250000)));
slow.closeAllConnections();
slow.close();
check(`CoveyPay slow (3 s): approved at the 1.5 s cut-off (${ms} ms)`, ok === true && ms >= 1400 && ms < 1900, card.logs);
card = load({ ...env, coveypayApiKey: "cps_test_wrongwrongwrongwrongwrongwrong12" });
[ok] = await timed(() => card.beforeTransaction(auth(250000)));
check("wrong key: approved, logged", ok === true && card.logs.some((l) => l.includes("401")), card.logs);
card = load({});
[ok] = await timed(() => card.beforeTransaction(auth(250000)));
check("no env.json settings: approved", ok === true, card.logs);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
