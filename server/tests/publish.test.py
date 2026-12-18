import json, urllib.request, http.cookiejar, sys

BASE = "http://127.0.0.1:8771"
PW = "league-admin-1"
results = []
def check(n, ok, d=""): results.append((n, bool(ok), d))

class Client:
    def __init__(self, login=True):
        self.cj = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj))
        if login:
            self.call("POST", "/login", {"password": PW})
    def call(self, method, path, body=None):
        d = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(BASE + "/league/api" + path, data=d, method=method,
                                   headers={"Content-Type": "application/json"})
        try:
            with self.op.open(r, timeout=5) as x:
                return x.status, json.loads(x.read().decode())
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read().decode())
            except Exception: return e.code, {}

admin = Client()
anon = Client(login=False)

# 建赛事 + 导入 + 上线（但不发布）
s, j = admin.call("POST", "/admin/events", {"name": "发布流程赛", "accessCode": "", "startDate": "2026-12-01"})
eid = j["event"]["id"]
rows = [{"group": "U8 组", "team": f"队{i}"} for i in range(1, 9)]
admin.call("POST", "/admin/import", {"eventId": eid, "rows": rows})
admin.call("PUT", f"/admin/events/{eid}", {"status": "ongoing"})

s, j = anon.call("GET", f"/events/{eid}")
check("P1 未发布 → 观众看不到", s == 404, f"status={s}")

s, listj = anon.call("GET", "/events")
check("P2 未发布 → 列表里没有", all(e["id"] != eid for e in listj.get("events", [])), str(s))

# 发布
s, j = admin.call("POST", f"/admin/events/{eid}/publish", {})
check("P3 发布成功", s == 200 and j.get("ok"), str(j))

s, j = anon.call("GET", f"/events/{eid}")
check("P4 发布后观众可见", s == 200 and len(j["data"]["groups"][0]["teams"]) == 8, f"status={s}")

# 改草稿（不发布）→ 观众仍看旧
s, ev = admin.call("GET", f"/admin/events/{eid}")
ev = ev["event"]
teams = ev["groups"][0]["teams"]
teams[0]["name"] = "改名后的队"
admin.call("PUT", f"/admin/events/{eid}", {"rev": ev["rev"], "groups": ev["groups"]})

s, j = anon.call("GET", f"/events/{eid}")
names = [t["name"] for t in j["data"]["groups"][0]["teams"]]
check("P5 改草稿未发布 → 观众还是旧名", "改名后的队" not in names, str(names[:3]))

s, j = admin.call("GET", f"/admin/events/{eid}")
check("P6 管理端标记有未发布修改", j["event"]["dirty"] is True, f"dirty={j['event'].get('dirty')}")

# 发布 → 观众更新
admin.call("POST", f"/admin/events/{eid}/publish", {})
s, j = anon.call("GET", f"/events/{eid}")
names = [t["name"] for t in j["data"]["groups"][0]["teams"]]
check("P7 发布后观众看到新名", "改名后的队" in names, str(names[:3]))

s, j = admin.call("GET", f"/admin/events/{eid}")
check("P8 发布后 dirty 归零", j["event"]["dirty"] is False, f"dirty={j['event'].get('dirty')}")

ok = sum(1 for _, o, _ in results if o)
for n, o, d in results:
    print(("PASS  " if o else "FAIL  ") + n + ("" if o else "   <<< " + d))
print("=" * 50)
print(f"结果：{ok}/{len(results)} 通过")
sys.exit(0 if ok == len(results) else 1)

