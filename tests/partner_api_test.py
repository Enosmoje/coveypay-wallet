import json, urllib.request, uuid
import sys
B=(sys.argv[1] if len(sys.argv)>1 else "http://localhost:3100").rstrip("/")
def call(method, path, body=None, key=None, idem=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(B+path, data=data, method=method)
    req.add_header("Content-Type","application/json")
    if key: req.add_header("Authorization", f"Bearer {key}")
    if idem: req.add_header("Idempotency-Key", idem)
    try:
        r = urllib.request.urlopen(req); return r.status, json.loads(r.read()), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read()), dict(e.headers)
ok=0; bad=0
def check(name, cond, info=""):
    global ok, bad
    if cond: ok+=1; print("PASS", name)
    else: bad+=1; print("FAIL", name, info)

s,j,_=call("POST","/api/partner/signup",{"company":"Demo Bank","email":"dev@demobank.co.za"})
check("signup 201", s==201 and j["api_key"].startswith("cps_test_"), j); K=j["api_key"]
s,j,_=call("POST","/api/partner/signup",{"company":"x","email":"bad"}); check("signup validation 400", s==400, j)
V="/api/partner/v1"
s,j,_=call("GET",V+"/ping",key=K); check("ping", s==200 and j["partner"]=="Demo Bank" and j["livemode"] is False, j)
s,j,_=call("GET",V+"/ping",key="cps_test_"+"x"*32); check("bad key 401", s==401 and j["error"]["code"]=="invalid_api_key", j)
s,j,_=call("GET",V+"/nope",key=K); check("unknown path 404", s==404, j)
s,j,_=call("PUT",V+"/customers",key=K); check("wrong method 405", s==405, j)
s,j,_=call("POST",V+"/customers",raw=b"{oops",key=K); check("bad json 400", s==400 and j["error"]["code"]=="invalid_json", j)
s,j,_=call("POST",V+"/customers",{"ref":"cus 1","first_name":"T"},key=K); check("bad ref 400", s==400 and j["error"]["field"]=="ref", j)
s,j,_=call("POST",V+"/customers",{"ref":"cus_8841","first_name":"Thandi Mokoena","decoy_balance_cents":150000},key=K)
check("create customer 201, first name only", s==201 and j["first_name"]=="Thandi" and j["duress"]["active"] is False, j)
s,j,_=call("POST",V+"/customers",{"ref":"cus_8841","first_name":"Thandi"},key=K); check("upsert again 200", s==200, j)
s,j,_=call("POST",V+"/customers",{"ref":"cus_x","first_name":"A","decoy_balance_cents":100},key=K); check("decoy range 400", s==400, j)
s,j,_=call("PATCH",V+"/customers/cus_8841",{"decoy_balance_cents":100000},key=K); check("patch decoy", s==200 and j["decoy_balance_cents"]==100000, j)
s,j,_=call("GET",V+"/customers/nobody",key=K); check("missing customer 404", s==404 and j["error"]["code"]=="customer_not_found", j)

s,j,_=call("POST",V+"/customers/cus_8841/contacts",{"name":"Sipho","relation":"Brother","phone":"082 123 4567"},key=K)
check("add guardian + invite url", s==201 and "/guardian/" in j["invite_url"] and j["phone_last4"]=="4567", j); INV=j["invite_url"]; CID=j["id"]
s,j,_=call("POST",V+"/customers/cus_8841/contacts",{"name":"","phone":"12"},key=K); check("guardian validation 400", s==400, j)
s,j,_=call("GET",V+"/customers/cus_8841/contacts",key=K); check("list guardians", s==200 and len(j["data"])==1, j)
# guardian page api works with the invite token
tok=INV.split("/guardian/")[1]
s,j,_=call("GET",f"/api/guardian?t={tok}"); check("guardian link works", s==200, j)

s,j,_=call("POST",V+"/customers/cus_8841/alerts/test",key=K); check("test alert", s==200 and j["alert_sent"] and j["contacts_notified"]==1, j)

# duress
s,j,_=call("POST",V+"/customers/cus_8841/duress/authorize",{"amount_cents":500000},key=K)
check("authorize outside duress → APPROVE", s==200 and j["decision"]=="APPROVE" and j["duress_active"] is False, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress",{"action":"start","context":"login","location":{"lat":-26.2041,"lng":28.0473,"accuracy_m":30}},key=K,idem="d1")
check("duress start", s==200 and j["started"] and j["alert_sent"] and j["customer"]["duress"]["display_balance_cents"]==100000, j)
s,j,h=call("POST",V+"/customers/cus_8841/duress",{"action":"start","context":"login","location":{"lat":-26.2041,"lng":28.0473,"accuracy_m":30}},key=K,idem="d1")
check("idempotent replay", s==200 and h.get("idempotent-replayed")=="true" or h.get("Idempotent-Replayed")=="true", h)
s,j,_=call("POST",V+"/customers/cus_8841/duress",{"action":"end"},key=K,idem="d1"); check("idem key reuse w/ different body 409", s==409, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress/authorize",{"amount_cents":250000,"merchant":"Shell Sandton"},key=K)
check("duress R2500 DECLINE insufficient funds", j.get("decision")=="DECLINE" and j["decline_message"]=="Insufficient funds" and j["display_balance_cents"]==100000, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress/authorize",{"amount_cents":30000,"merchant":"Spar"},key=K)
check("duress R300 APPROVE, balance 700", j.get("decision")=="APPROVE" and j["display_balance_cents"]==70000, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress/authorize",{"amount_cents":80000},key=K)
check("duress R800 > R700 left DECLINE", j.get("decision")=="DECLINE", j)
s,j,_=call("POST",V+"/customers/cus_8841/transactions",{"id":"t-d1","amount_cents":30000,"status":"APPROVED"},key=K)
check("txn during duress: no anomaly alert", s==200 and j["flags"]==[] and j["duress_active"] is True, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress",{"action":"end"},key=K)
check("duress end → SAFE", j.get("ended") and j["customer"]["duress"]["active"] is False, j)
s,j,_=call("POST",V+"/customers/cus_8841/duress",{"action":"end"},key=K); check("end again no-op", j.get("ended") is False, j)

# anomalies: new customer, R6000 → LARGE
s,j,_=call("POST",V+"/customers",{"ref":"cus_9","first_name":"Lerato"},key=K)
call("POST",V+"/customers/cus_9/contacts",{"name":"Mom"},key=K)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"a1","amount_cents":600000,"status":"APPROVED","merchant":"Takealot","channel":"ONLINE","balance_after_cents":100000},key=K)
codes=[f["code"] for f in j.get("flags",[])]
check("LARGE + DRAIN flagged, alert sent", "LARGE" in codes and "DRAIN" in codes and j["alert_sent"], j)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"a1","amount_cents":600000,"status":"APPROVED"},key=K); check("duplicate txn ignored", j.get("duplicate") is True, j)
for i in range(2): call("POST",V+"/customers/cus_9/transactions",{"id":f"d{i}","amount_cents":90000,"status":"DECLINED"},key=K)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"d9","amount_cents":90000,"status":"DECLINED"},key=K)
codes=[f["code"] for f in j.get("flags",[])]
check("BURST/DECLINES new flag re-alerts within cooldown", "DECLINES" in codes and j["alert_sent"], j)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"d10","amount_cents":90000,"status":"DECLINED"},key=K)
check("same flags within cooldown: no repeat alert", j["alert_sent"] is False and len(j["flags"])>0, j)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"z","amount_cents":1,"status":"MAYBE"},key=K); check("bad status 400", s==400, j)
s,j,_=call("POST",V+"/customers/cus_9/transactions",{"id":"z","amount_cents":12.5,"status":"APPROVED"},key=K); check("float cents rejected", s==400, j)

s,j,_=call("GET",V+"/customers/cus_8841/alerts",key=K)
kinds=[a["type"] for a in j["data"]]
check("alerts listed, sandbox-labelled", s==200 and "DURESS" in kinds and "SAFE" in kinds and all(a["title"].startswith("[Sandbox]") for a in j["data"]), kinds)
check("location kept on duress alert", any(a["location"] for a in j["data"] if a["type"]=="DURESS"), "")

s,j,_=call("POST",V+f"/customers/cus_8841/contacts/{CID}/invite",key=K); check("new invite", s==200 and j["invite_url"]!=INV, j)
s,j,_=call("GET",f"/api/guardian?t={tok}"); check("old link dead", s!=200, s)
s,j,_=call("DELETE",V+f"/customers/cus_8841/contacts/{CID}",key=K); check("remove guardian", s==200 and j["deleted"], j)

# isolation: another partner can't see Demo Bank's customer
s,j2,_=call("POST","/api/partner/signup",{"company":"Other Bank","email":"x@other.co.za"}); K2=j2["api_key"]
s,j,_=call("GET",V+"/customers/cus_8841",key=K2); check("partner isolation", s==404, j)
s,j,_=call("DELETE",V+"/customers/cus_8841",key=K); check("delete customer", s==200 and j["deleted"], j)
s,j,_=call("GET",V+"/customers/cus_8841/alerts",key=K); check("deleted → 404", s==404, j)
s,j,_=call("POST","/api/partner/signup",{"company":"Third","email":"t@t.co.za"}); s,j,_=call("POST","/api/partner/signup",{"company":"Fourth","email":"f@f.co.za"})
check("signup limit per network", s==429, j)
s,j,_=call("GET",V+"/openapi.json"); check("openapi", s==200 and j["openapi"]=="3.1.0" and len(j["paths"])>=9, list(j.get("paths",{}).keys()))
print(f"\n{ok} passed, {bad} failed")
