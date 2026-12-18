import json, urllib.request, time
import sys
B=(sys.argv[1] if len(sys.argv)>1 else "http://localhost:3100").rstrip("/")+"/api/partner"; R="http://127.0.0.1:3998"
P=F=0
def ok(name,c,extra=""):
    global P,F
    if c: P+=1
    else: F+=1
    print("PASS" if c else "FAIL", name, extra)
def call(m,path,body=None,key=None,idem=None):
    h={"Content-Type":"application/json"}
    if key: h["Authorization"]="Bearer "+key
    if idem: h["Idempotency-Key"]=idem
    r=urllib.request.Request(B+path,data=json.dumps(body).encode() if body is not None else None,method=m,headers=h)
    try:
        with urllib.request.urlopen(r) as x: return x.status,json.loads(x.read())
    except urllib.error.HTTPError as e: return e.code,json.loads(e.read())
def events(): return json.loads(urllib.request.urlopen(R+"/_events").read())
def setsec(path,sec,fail=False): urllib.request.urlopen(urllib.request.Request(R+"/_secret",data=json.dumps({"path":path,"secret":sec,"fail":fail}).encode(),method="POST"))

s,j=call("POST","/signup",{"company":"Hollard Demo","email":"ops@demo-insure.co.za"}); key=j["api_key"]
s,w=call("POST","/v1/webhooks",{"url":R+"/hook"},key); setsec("/hook",w["secret"]); ok("webhook registered",s==201,w["id"])
s,w2=call("POST","/v1/webhooks",{"url":R+"/down","events":["incident.created"]},key); setsec("/down",w2["secret"],fail=True)
s,t=call("POST",f"/v1/webhooks/{w['id']}/test",None,key); ok("test ping delivered",t.get("delivered") is True and t["status_code"]==200,str(t))
time.sleep(0.3); e=events(); ok("ping signature verified", any(x["type"]=="ping" and x["sig_ok"] and x["evt_id_match"] for x in e))

call("POST","/v1/customers",{"ref":"cus_1","first_name":"Thandi"},key)
s,c=call("POST","/v1/customers/cus_1/contacts",{"name":"Sipho","relation":"Brother"},key); invite=c["invite_url"].split("/guardian/")[1]
loc={"lat":-26.1076,"lng":28.0567,"accuracy_m":20}
s,d=call("POST","/v1/customers/cus_1/duress",{"action":"start","context":"login","location":loc},key)
ok("duress started", d.get("started") is True)
s,L=call("GET","/v1/incidents",None,key); inc=L["data"][0] if L["data"] else {}
ok("incident opened", inc.get("type")=="DURESS" and inc.get("status")=="open" and len(inc["location_trail"])==1, inc.get("id",""))
iid=inc["id"]
s,a=call("POST","/v1/customers/cus_1/duress/authorize",{"amount_cents":500000,"merchant":"Shell Sandton","location":loc},key)
ok("payment declined in safety mode", a["decision"]=="DECLINE")
time.sleep(1.0)
s,d2=call("POST","/v1/customers/cus_1/duress",{"action":"start","location":{"lat":-26.1952,"lng":28.0341,"accuracy_m":25}},key)
time.sleep(0.8)
s,i=call("GET",f"/v1/incidents/{iid}",None,key)
ok("same incident got news (payment + location)", [t["event"] for t in i["timeline"]]==["duress.started","duress.payment_declined","location.updated"] and len(i["location_trail"])==3, str([t["event"] for t in i["timeline"]]))
e=events(); types=[x["type"] for x in e if x["path"]=="/hook"]
ok("webhooks: created + updated x2 received", types.count("incident.created")==1 and types.count("incident.updated")==2, str(types))
ok("all signatures valid", all(x["sig_ok"] for x in e if x["path"]=="/hook"))
ok("failing endpoint got created event too", any(x["path"]=="/down" for x in e))
s,bad=call("PATCH",f"/v1/incidents/{iid}",{"status":"open"},key); ok("can't set open", s==400)
s,u=call("PATCH",f"/v1/incidents/{iid}",{"status":"acknowledged"},key); ok("acknowledged", u.get("status")=="acknowledged")
s,u=call("PATCH",f"/v1/incidents/{iid}",{"status":"dispatched","responder":{"name":"Unit 12","reference":"JHB-4471"},"note":"ETA 8 min"},key)
ok("dispatched with responder + note", u.get("status")=="dispatched" and u["responder"]["name"]=="Unit 12" and u["timeline"][-1]["event"]=="note", str(u.get("responder")))
s,back=call("PATCH",f"/v1/incidents/{iid}",{"status":"acknowledged"},key); ok("backwards refused 409", s==409 and back["error"]["code"]=="invalid_transition")
s,u=call("PATCH",f"/v1/incidents/{iid}",{"status":"on_scene"},key); ok("on scene", u.get("status")=="on_scene")
s,x=call("PATCH",f"/v1/incidents/{iid}",{"status":"closed"},key); ok("close needs outcome", s==400)
s,x=call("PATCH",f"/v1/incidents/{iid}",{"outcome":"safe"},key); ok("outcome without close refused", s==400)
s,u=call("PATCH",f"/v1/incidents/{iid}",{"status":"closed","outcome":"safe"},key); ok("closed", u.get("status")=="closed" and u["outcome"]=="safe" and u["closed_at"])
s,x=call("PATCH",f"/v1/incidents/{iid}",{"note":"late"},key); ok("closed can't change", s==409 and x["error"]["code"]=="incident_closed")
time.sleep(0.5)
g=json.loads(urllib.request.urlopen(B.replace("/api/partner","")+f"/api/guardian?t={invite}").read())
rk=[a["title"] for a in g["alerts"] if a["kind"]=="RESPONSE"]
ok("guardian got 4 response updates", len(rk)==4, str(rk))
types=[x["type"] for x in events() if x["path"]=="/hook"]
ok("status_changed webhooks", types.count("incident.status_changed")==4, str(types.count("incident.status_changed")))
# new trigger after close opens a NEW incident
s,d3=call("POST","/v1/customers/cus_1/duress",{"action":"start","location":loc},key)
s,L=call("GET","/v1/incidents?status=open",None,key); ok("new incident after close", len(L["data"])==1 and L["data"][0]["id"]!=iid)
s,e1=call("POST","/v1/customers/cus_1/duress",{"action":"end"},key)
s,i2=call("GET",f"/v1/incidents/{L['data'][0]['id']}",None,key); ok("duress end noted, incident stays open", i2["timeline"][-1]["event"]=="duress.ended" and i2["status"]=="open")
# check-in
s,c=call("PATCH","/v1/customers/cus_1",{"checkin_days":4},key); ok("checkin_days set", c.get("checkin",{}).get("enabled") is True and c["checkin"]["days"]==4, str(c.get("checkin")))
s,c=call("PATCH","/v1/customers/cus_1",{"checkin_days":9},key); ok("checkin_days 9 refused", s==400)
call("POST","/v1/customers",{"ref":"cus_2","first_name":"Sipho"},key)
s,ck=call("POST","/v1/customers/cus_2/checkin",None,key); ok("checkin when off stays off", ck["enabled"] is False and ck["last_checkin_at"], str(ck))
s,sm=call("POST","/v1/customers/cus_2/checkin/simulate-missed",None,key); ok("simulate missed", sm.get("simulated") is True and sm["enabled"] is True)
s,L=call("GET","/v1/incidents?customer_ref=cus_2",None,key); ok("CHECKIN_MISSED incident", L["data"] and L["data"][0]["type"]=="CHECKIN_MISSED")
s,ck=call("POST","/v1/customers/cus_2/checkin",None,key)
s,i3=call("GET",f"/v1/incidents/{L['data'][0]['id']}",None,key); ok("back again noted", i3["timeline"][-1]["event"]=="checkin.resumed")
# anomaly
call("POST","/v1/customers",{"ref":"cus_3","first_name":"Lerato"},key)
call("POST","/v1/customers/cus_3/contacts",{"name":"Mom"},key)
s,t=call("POST","/v1/customers/cus_3/transactions",{"id":"t1","amount_cents":850000,"status":"APPROVED","merchant":"Unknown store"},key)
s,L=call("GET","/v1/incidents?customer_ref=cus_3",None,key); ok("ANOMALY incident", t["flags"] and L["data"] and L["data"][0]["type"]=="ANOMALY", str([f["code"] for f in t["flags"]]))
# isolation
s,j=call("POST","/signup",{"company":"Other Co","email":"x@other.co.za"}); k2=j["api_key"]
s,x=call("GET",f"/v1/incidents/{iid}",None,k2); ok("other partner can't see incident", s==404)
s,x=call("GET","/v1/incidents?status=all",None,k2); ok("other partner sees none", x["data"]==[])
s,x=call("GET","/v1/incidents/inc_bad",None,key); ok("bad id 404", s==404)
# retries on failing endpoint
time.sleep(6.5)
s,dl=call("GET",f"/v1/webhooks/{w2['id']}/deliveries",None,key)
first=dl["data"][-1]
ok("failing endpoint: tried twice, retry scheduled", first["attempts"]==2 and first["status"]=="pending" and first["next_attempt_at"] and first["last_status_code"]==500, str({k:first[k] for k in ("attempts","status","last_status_code","next_attempt_at")}))
r=urllib.request.Request(B.replace("/api/partner","")+"/api/cron/webhooks",headers={"Authorization":"Bearer wrong"})
try: urllib.request.urlopen(r); ok("cron wrong secret 404",False)
except urllib.error.HTTPError as e: ok("cron wrong secret 404", e.code==404)
r=urllib.request.Request(B.replace("/api/partner","")+"/api/cron/webhooks",headers={"Authorization":"Bearer testsecret_testsecret_testsecret_1234"})
print("sweep now (nothing due yet):", urllib.request.urlopen(r).read().decode())
# delete customer removes incidents
s,_=call("DELETE","/v1/customers/cus_1",None,key)
s,L=call("GET","/v1/incidents?status=all&customer_ref=cus_1",None,key); ok("customer delete erases incidents", L["data"]==[])
s,spec=call("GET","/v1/openapi.json"); ok("openapi has new paths", all(p in spec["paths"] for p in ["/incidents","/incidents/{id}","/webhooks","/customers/{ref}/checkin"]) and spec["info"]["version"]=="1.1.0")
print(f"\n{P} passed, {F} failed")
