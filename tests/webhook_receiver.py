# Fake partner endpoint: verifies Standard Webhooks signatures, records events.
import json, hmac, hashlib, base64, time, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
SECRETS = {}   # path -> secret (set via /_secret?path=...)
EVENTS = []
FAIL = set()
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def j(self,c,o):
        b=json.dumps(o).encode(); self.send_response(c); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path=="/_events": return self.j(200,EVENTS)
        self.j(404,{})
    def do_POST(self):
        n=int(self.headers.get("Content-Length",0)); raw=self.rfile.read(n).decode()
        if self.path.startswith("/_secret"):
            d=json.loads(raw); SECRETS[d["path"]]=d["secret"]
            if d.get("fail"): FAIL.add(d["path"])
            return self.j(200,{})
        sec=SECRETS.get(self.path)
        mid=self.headers.get("webhook-id"); ts=self.headers.get("webhook-timestamp"); sig=self.headers.get("webhook-signature","")
        ok=False
        if sec:
            key=base64.b64decode(sec.split("_",1)[1])
            want="v1,"+base64.b64encode(hmac.new(key,f"{mid}.{ts}.{raw}".encode(),hashlib.sha256).digest()).decode()
            ok=hmac.compare_digest(want,sig) and abs(time.time()-int(ts))<300
        body=json.loads(raw)
        EVENTS.append({"path":self.path,"type":body.get("type"),"id":mid,"sig_ok":ok,"evt_id_match":body.get("id")==mid,"data":body.get("data")})
        if self.path in FAIL: return self.j(500,{"no":1})
        self.j(200 if ok else 401,{"ok":ok})
HTTPServer(("127.0.0.1",3998),H).serve_forever()
