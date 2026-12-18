import json, urllib.request, http.cookiejar, sys

BASE = "http://127.0.0.1:8771/league/api"
PW = "league-admin-1"
results = []
def check(n, ok, d=""): results.append((n, bool(ok), d))

op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def call(m, p, b=None):
    d = json.dumps(b).encode() if b is not None else None
    r = urllib.request.Request(BASE + p, data=d, method=m, headers={"Content-Type": "application/json"})
    try:
        with op.open(r, timeout=6) as x: return x.status, json.loads(x.read().decode())
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read().decode())
        except Exception: return e.code, {}

call("POST", "/login", {"password": PW})
s, j = call("POST", "/admin/events", {"name": "字段清单", "accessCode": "1234"})
eid = j["event"]["id"]
call("POST", "/admin/import", {"eventId": eid, "rows": [
    {"group": "U8 组", "team": "甲", "manager": "张老师", "coaches": [{"name": "王教练"}], "players": [{"no": "9", "name": "张三"}]},
    {"group": "U8 组", "team": "乙"}]})
s, ev = call("GET", "/admin/events/" + eid)
e = ev["event"]

EV = ["id", "name", "status", "startDate", "endDate", "venue", "config", "pitches", "rev",
      "koConfig", "koSlots", "groups", "fixtures", "hasCode", "publishedAt", "dirty"]
missing = [k for k in EV if k not in e]
check("S1 赛事顶层字段齐全", not missing, "缺:" + str(missing))

g = e["groups"][0]
GR = ["id", "name", "order", "advance", "slotCount", "subGroups", "draw", "teams"]
missing2 = [k for k in GR if k not in g]
check("S2 年龄组字段齐全", not missing2, "缺:" + str(missing2))

t = g["teams"][0]
TM = ["id", "name", "short", "subGroupId", "slot", "color", "order", "manager", "coaches", "players"]
missing3 = [k for k in TM if k not in t]
check("S3 队伍字段齐全", not missing3, "缺:" + str(missing3))
check("S4 领队/教练/队员确实返回", t["manager"] == "张老师" and t["coaches"] and t["players"],
      str([t["manager"], t["coaches"], t["players"]]))

check("S5 不泄露 accessCode", "accessCode" not in e, "有 accessCode")
check("S6 hasCode 标记存在", e["hasCode"] is True, str(e.get("hasCode")))

ok = sum(1 for _, o, _ in results if o)
for n, o, d in results:
    print(("PASS  " if o else "FAIL  ") + n + ("" if o else "   <<< " + d))
print("=" * 52)
print("结果：" + str(ok) + "/" + str(len(results)) + " 通过")
sys.exit(0 if ok == len(results) else 1)
