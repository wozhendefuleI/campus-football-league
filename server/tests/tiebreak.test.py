import json, urllib.request, http.cookiejar, sys

BASE = "http://127.0.0.1:8771/league/api"
PW = "league-admin-1"
results = []
def check(n, ok, d=""): results.append((n, bool(ok), d))

class C:
    def __init__(self, login=True):
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        if login: self.call("POST", "/login", {"password": PW})
    def call(self, m, p, b=None):
        d = json.dumps(b).encode() if b is not None else None
        r = urllib.request.Request(BASE + p, data=d, method=m, headers={"Content-Type": "application/json"})
        try:
            with self.op.open(r, timeout=6) as x: return x.status, json.loads(x.read().decode())
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read().decode())
            except Exception: return e.code, {}

adm = C()

def make_event(name, teams):
    s, j = adm.call("POST", "/admin/events", {"name": name, "accessCode": ""})
    eid = j["event"]["id"]
    adm.call("POST", "/admin/import", {"eventId": eid, "rows": [{"group": "U8 组", "team": t} for t in teams]})
    s, ev = adm.call("GET", "/admin/events/" + eid)
    return eid, ev["event"]["groups"][0]

def play(eid, gid, h, a, hs, as_):
    s, f = adm.call("POST", "/admin/fixtures", {"eventId": eid, "groupId": gid,
                     "homeTeamId": h, "awayTeamId": a, "round": 1})
    fid = f["fixture"]["id"]
    adm.call("PATCH", "/admin/fixtures/" + fid + "/score",
             {"eventId": eid, "homeScore": hs, "awayScore": as_, "status": "finished"})

# 场景：P 胜 Q（胜负关系占优），但 Q 净胜球远好于 P → 按新口径 Q 应在前
eid, g = make_event("净胜球优先", ["P", "Q", "R", "S"])
ids = {t["name"]: t["id"] for t in g["teams"]}
gid = g["id"]
play(eid, gid, ids["P"], ids["Q"], 1, 0)
play(eid, gid, ids["P"], ids["R"], 0, 6)
play(eid, gid, ids["Q"], ids["S"], 6, 0)
play(eid, gid, ids["R"], ids["S"], 1, 1)

s, ev = adm.call("GET", "/admin/events/" + eid)
adm.call("POST", "/admin/events/" + eid + "/publish", {})
s, j = adm.call("GET", "/events/" + eid + "/standings")
rows = j["data"]["standings"][gid]["all"]
order = [r["team"]["name"] for r in rows]
check("T1 净胜球优先于胜负关系", order.index("Q") < order.index("P"), str(order))

# 场景：三队只打一场 0:0，出线 1 个，边界完全并列 → 应报警告
eid2, g2 = make_event("边界并列", ["A", "B", "C"])
ids2 = {t["name"]: t["id"] for t in g2["teams"]}
play(eid2, g2["id"], ids2["A"], ids2["B"], 0, 0)
adm.call("PUT", "/admin/groups/" + g2["id"], {"eventId": eid2, "slotCount": 1, "advance": 1})
adm.call("PUT", "/admin/events/" + eid2, {"status": "ongoing"})
adm.call("POST", "/admin/events/" + eid2 + "/publish", {})
s, j = adm.call("GET", "/draw/ko/board?event=" + eid2)
warns = (j.get("board") or {}).get("warnings") or []
check("T2 边界完全并列时给出警告", len(warns) == 1, "warnings=" + str(warns))
check("T2b 警告指明是哪两队", warns and set(warns[0]["teams"]) == {"A", "B"},
      str(warns[0]["teams"]) if warns else "none")

ok = sum(1 for _, o, _ in results if o)
for n, o, d in results:
    print(("PASS  " if o else "FAIL  ") + n + ("" if o else "   <<< " + d))
print("=" * 52)
print("结果：" + str(ok) + "/" + str(len(results)) + " 通过")
sys.exit(0 if ok == len(results) else 1)
