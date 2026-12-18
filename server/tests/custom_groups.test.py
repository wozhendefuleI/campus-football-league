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
            with self.op.open(r, timeout=5) as x: return x.status, json.loads(x.read().decode())
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read().decode())
            except Exception: return e.code, {}

adm = C(); anon = C(login=False)

def build(name, teams_per_group, slot_count, advance):
    s, j = adm.call("POST", "/admin/events", {"name": name, "accessCode": "", "startDate": "2026-12-01"})
    eid = j["event"]["id"]
    adm.call("POST", "/admin/import", {"eventId": eid,
             "rows": [{"group": "U8 组", "team": name + "-队" + str(i)} for i in range(1, teams_per_group + 1)]})
    s, ev = adm.call("GET", "/admin/events/" + eid)
    g = ev["event"]["groups"][0]
    adm.call("PUT", "/admin/groups/" + g["id"], {"eventId": eid, "slotCount": slot_count, "advance": advance})
    return eid, g["id"]

# 场景一：6 队分 3 组，每组前 1 出线
eid, gid = build("六队三组", 6, 3, 1)
s, ev = adm.call("GET", "/admin/events/" + eid)
g = ev["event"]["groups"][0]
check("C1 6 队可设 3 个小组", g.get("slotCount") == 3, str(g.get("slotCount")))
check("C2 每组前 1 出线", g.get("advance") == 1, str(g.get("advance")))
s, j = adm.call("POST", "/admin/draw", {"eventId": eid, "slots": {t["id"]: ("ABC"[i % 3]) + str(i // 3 + 1) for i, t in enumerate(g["teams"])}})
s, board = anon.call("GET", "/draw/ko/board?event=" + eid)
check("C3 抽签看板按 3 组算位子", s == 200 and len(board["board"]["slots"]) >= 3,
      str(board.get("board", {}).get("slots")))

# 场景二：12 队分 2 组，每组前 3 出线 → 6 队进淘汰赛
eid2, gid2 = build("十二队两组", 12, 2, 3)
s, ev2 = adm.call("GET", "/admin/events/" + eid2)
g2 = ev2["event"]["groups"][0]
check("C4 12 队可设 2 个小组", g2.get("slotCount") == 2, str(g2.get("slotCount")))
check("C5 每组前 3 出线", g2.get("advance") == 3, str(g2.get("advance")))

ok = sum(1 for _, o, _ in results if o)
for n, o, d in results:
    print(("PASS  " if o else "FAIL  ") + n + ("" if o else "   <<< " + d))
print("=" * 52)
print("结果：" + str(ok) + "/" + str(len(results)) + " 通过")
sys.exit(0 if ok == len(results) else 1)
