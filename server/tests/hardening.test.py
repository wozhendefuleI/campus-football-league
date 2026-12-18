import json, urllib.request, http.cookiejar, sys

BASE = "http://127.0.0.1:8771/league/api"
PW = "league-admin-1"
results = []
def check(n, ok, d=""): results.append((n, bool(ok), d))

class C:
    def __init__(self, login=True):
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        if login: self.call("POST", "/login", {"password": PW})
    def call(self, m, p, b=None, headers=None):
        d = json.dumps(b).encode() if b is not None else None
        h = {"Content-Type": "application/json"}
        if headers: h.update(headers)
        r = urllib.request.Request(BASE + p, data=d, method=m, headers=h)
        try:
            with self.op.open(r, timeout=8) as x: return x.status, json.loads(x.read().decode() or "{}")
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read().decode() or "{}")
            except Exception: return e.code, {}

adm = C()

# 1) 畸形 Cookie 不崩
try:
    s, j = adm.call("GET", "/events", None, {"Cookie": "lt=%zz; other=%"})
    check("H1 畸形 Cookie 不崩", s in (200, 401), "status=" + str(s))
except Exception as e:
    check("H1 畸形 Cookie 不崩", False, str(e))

# 2) 畸形 query 不崩
try:
    s, j = adm.call("GET", "/events?x=%zz")
    check("H2 畸形 query 不崩", s == 200, "status=" + str(s))
except Exception as e:
    check("H2 畸形 query 不崩", False, str(e))

# 3) 超大 body → 413 且服务仍活
big = {"name": "x" * 2000000}
s, j = adm.call("PUT", "/admin/events/whatever", big)
check("H3 超大 body 返回 413", s == 413, "status=" + str(s))
s2, _ = adm.call("GET", "/events")
check("H3b 之后服务仍可用", s2 == 200, "status=" + str(s2))

# 4) restore 非法 JSON 被拒且数据不变
s, bk = adm.call("GET", "/admin/backups")
names = [b["name"] for b in bk.get("backups", [])]
if names:
    before = adm.call("GET", "/admin/events")[1].get("events")
    s, j = adm.call("POST", "/admin/restore", {"name": "../../x.json"})
    check("H4 非法备份名被拒", s in (400, 404), "status=" + str(s))
    after = adm.call("GET", "/admin/events")[1].get("events")
    check("H4b 赛事数量未变", len(before or []) == len(after or []), str(len(after or [])))
else:
    check("H4 非法备份名被拒", False, "无备份")

# 5) 完赛但无比分 → 拒绝
s, j = adm.call("POST", "/admin/events", {"name": "校验用例", "accessCode": ""})
eid = j["event"]["id"]
adm.call("POST", "/admin/import", {"eventId": eid, "rows": [{"group": "U8 组", "team": "A"}, {"group": "U8 组", "team": "B"}]})
s, ev = adm.call("GET", "/admin/events/" + eid)
g = ev["event"]["groups"][0]
s, f = adm.call("POST", "/admin/fixtures", {"eventId": eid, "groupId": g["id"],
                 "homeTeamId": g["teams"][0]["id"], "awayTeamId": g["teams"][1]["id"]})
fid = f["fixture"]["id"]
s, j = adm.call("PATCH", "/admin/fixtures/" + fid + "/score", {"eventId": eid, "status": "finished"})
check("H5 完赛但无比分被拒", s == 400, "status=" + str(s) + " " + str(j.get("error")))
s, j = adm.call("PATCH", "/admin/fixtures/" + fid + "/score", {"eventId": eid, "status": "finished", "homeScore": 1, "awayScore": 0})
check("H5b 带比分可完赛", s == 200, "status=" + str(s))

# 6) 非法弃权值 → 拒绝
s, j = adm.call("PATCH", "/admin/fixtures/" + fid + "/score", {"eventId": eid, "abandoned": "XYZ"})
check("H6 非法弃权值被拒", s == 400, "status=" + str(s))

# 7) 非法 status → 拒绝
s, j = adm.call("PUT", "/admin/events/" + eid, {"status": "hacked"})
check("H7 非法状态被拒", s in (400, 404), "status=" + str(s))

# 8) ko/apply 幂等
adm.call("PUT", "/admin/groups/" + g["id"], {"eventId": eid, "slotCount": 1, "advance": 2})
s, ev = adm.call("GET", "/admin/events/" + eid)
g = ev["event"]["groups"][0]
adm.call("POST", "/draw/ko/claim", {"eventId": eid, "teamId": g["teams"][0]["id"], "rule": "random"})
adm.call("POST", "/draw/ko/claim", {"eventId": eid, "teamId": g["teams"][1]["id"], "rule": "random"})
s1, r1 = adm.call("POST", "/admin/ko/apply", {"eventId": eid})
s2, r2 = adm.call("POST", "/admin/ko/apply", {"eventId": eid})
after = adm.call("GET", "/admin/events/" + eid)[1]["event"]
auto = [x for x in after["fixtures"] if x.get("autoKo")]
check("H8 ko/apply 幂等（重复点不重复生成）", len(auto) == 1, "auto场次=" + str(len(auto)))

ok = sum(1 for _, o, _ in results if o)
for n, o, d in results:
    print(("PASS  " if o else "FAIL  ") + n + ("" if o else "   <<< " + d))
print("=" * 52)
print("结果：" + str(ok) + "/" + str(len(results)) + " 通过")
sys.exit(0 if ok == len(results) else 1)

