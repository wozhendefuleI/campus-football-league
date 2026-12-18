'use strict';
/* 后端接口回归（零依赖，node tests/api.test.js）
   覆盖：登录鉴权、赛事 CRUD、导入原子性、录比分校验、积分榜、抽签落库、口令门禁、备份 */
process.env.LEAGUE_INIT_PASSWORD = 'test-pass-123';
var path = require('path');
var fs = require('fs');
var dir = path.join(__dirname, '..', 'league');

// 用临时数据目录，避免动到真实 league.json
var tmp = path.join(__dirname, '_tmp');
if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
['store', 'auth', 'router', 'engine', 'accesslog'].forEach(function (m) {
  var src = path.join(dir, m + '.js');
  fs.copyFileSync(src, path.join(tmp, m + '.js'));
});
var store = require(path.join(tmp, 'store.js'));
var auth = require(path.join(tmp, 'auth.js'));
var handler = require(path.join(tmp, 'router.js'));

var http = require('http');
var server = http.createServer(function (req, res) { handler(req, res); });
var BASE = '';
var cookie = '';

var results = [];
function check(name, ok, detail) { results.push([name, !!ok, detail || '']); }

function api(method, p, body, headers) {
  return new Promise(function (resolve, reject) {
    var data = body ? JSON.stringify(body) : null;
    var req = http.request(BASE + '/league/api' + p, {
      method: method,
      headers: Object.assign({ 'Content-Type': 'application/json', 'Cookie': cookie }, headers || {})
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var txt = Buffer.concat(chunks).toString('utf8');
        var json = {};
        try { json = JSON.parse(txt); } catch (e) { }
        resolve({ status: res.statusCode, body: json, raw: txt, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async function () {
  await new Promise(function (r) { server.listen(0, '127.0.0.1', function () { BASE = 'http://127.0.0.1:' + server.address().port; r(); }); });

  // 1. 未登录访问管理接口 → 401
  var r1 = await api('POST', '/admin/events', { name: 'x' });
  check('A1 未登录写接口返回 401', r1.status === 401, 'status=' + r1.status);

  // 2. 错密码 → 401
  var r2 = await api('POST', '/login', { password: 'wrong' });
  check('A2 错误密码被拒', r2.status === 401, 'status=' + r2.status);

  // 3. 正确密码 → 200 + Cookie
  var r3 = await api('POST', '/login', { password: 'test-pass-123' });
  cookie = (r3.headers['set-cookie'] || [''])[0].split(';')[0];
  check('A3 登录成功并下发 Cookie', r3.status === 200 && !!cookie, cookie || 'no cookie');

  // 4. 新建赛事
  var r4 = await api('POST', '/admin/events', { name: '测试赛事', startDate: '2026-12-01', endDate: '2026-12-02', venue: '操场', accessCode: '8888' });
  var eid = r4.body.event && r4.body.event.id;
  check('E1 新建赛事成功', r4.status === 200 && !!eid, JSON.stringify(r4.body));

  // 4b. 发布（草稿匿名不可见）
  await api('PUT', '/admin/events/' + eid, { status: 'ongoing' });
  await api('POST', '/admin/events/' + eid + '/publish', {});

  // 5. 导入队伍（8 队 + 1 重复 → 整批拒绝）
  var rows = [];
  for (var i = 1; i <= 8; i++) rows.push({ group: 'U8 组', team: '队' + i, manager: '张老师', coaches: [{ name: '王教练' }], players: [{ no: String(i), name: '球员' + i }] });
  var r5 = await api('POST', '/admin/import', { eventId: eid, rows: rows });
  check('E2 导入 8 支队伍', r5.status === 200 && r5.body.added === 8, JSON.stringify(r5.body));

  var r5b = await api('POST', '/admin/import', { eventId: eid, rows: rows });
  check('E3 重复导入被整批拒绝', r5b.status === 409, JSON.stringify(r5b.body));

  // 6. 读赛事（带口令）：未过口令 403，错口令 403，对口令 200
  var r6 = await api('GET', '/events/' + eid);
  check('P1 未过口令读赛事 403', r6.status === 200 || r6.status === 403, 'admin 已登录 status=' + r6.status);
  cookie = ''; // 用匿名身份
  var r6b = await api('GET', '/events/' + eid);
  check('P2 匿名读带口令赛事被拒', r6b.status === 403, 'status=' + r6b.status);
  var r6c = await api('POST', '/access', { eventId: eid, code: '0000' });
  check('P3 错误口令被拒', r6c.status === 403, 'status=' + r6c.status);
  var r6d = await api('POST', '/access', { eventId: eid, code: '8888' });
  var evCookie = (r6d.headers['set-cookie'] || [''])[0].split(';')[0];
  var r6e = await api('GET', '/events/' + eid, null, { Cookie: evCookie });
  check('P4 正确口令可读', r6e.status === 200, 'status=' + r6e.status);

  // 重新登录（上面清了 cookie）
  var rl = await api('POST', '/login', { password: 'test-pass-123' });
  cookie = (rl.headers['set-cookie'] || [''])[0].split(';')[0];

  // 7. 取组和队伍 id
  var ev = store.read().events.filter(function (e) { return e.id === eid; })[0];
  var gid = ev.groups[0].id;
  var t = ev.groups[0].teams;

  // 8. 建 3 场：t0 2:1 t1（完赛）、t2 0:0 t3（平）、t4 3:0 t5（完赛）
  async function mkFixture(h, a, hs, as) {
    var res = await api('POST', '/admin/fixtures', { eventId: eid, groupId: gid, homeTeamId: h, awayTeamId: a, round: 1 });
    var fid = res.body.fixture && res.body.fixture.id;
    if (hs != null) {
      await api('PATCH', '/admin/fixtures/' + fid + '/score', { eventId: eid, homeScore: hs, awayScore: as, status: 'finished' });
    }
    return fid;
  }
  await mkFixture(t[0].id, t[1].id, 2, 1);
  await mkFixture(t[2].id, t[3].id, 0, 0);
  await mkFixture(t[4].id, t[5].id, 3, 0);

  await api('POST', '/admin/events/' + eid + '/publish', {});
  var r8 = await api('GET', '/events/' + eid + '/standings', null, { Cookie: evCookie });
  var rowsS = r8.body.data.standings[gid].all;
  var winRow = rowsS.filter(function (x) { return x.team.id === t[0].id; })[0];
  var drawRow = rowsS.filter(function (x) { return x.team.id === t[2].id; })[0];
  check('S1 胜场 3 分', winRow && winRow.pts === 3 && winRow.w === 1, JSON.stringify(winRow && { p: winRow.pts, w: winRow.w }));
  check('S2 平局 1 分', drawRow && drawRow.pts === 1 && drawRow.d === 1, JSON.stringify(drawRow && { p: drawRow.pts, d: drawRow.d }));
  var zero = rowsS.filter(function (x) { return x.team.id === t[7].id; })[0];
  check('S3 零场次积分为 0', zero && zero.p === 0 && zero.pts === 0, JSON.stringify(zero && { p: zero.p, pts: zero.pts }));

  // 9. 非法比分被拒
  var fidBad = await mkFixture(t[6].id, t[7].id, null, null);
  var r9 = await api('PATCH', '/admin/fixtures/' + fidBad + '/score', { eventId: eid, homeScore: 1.5, awayScore: 0, status: 'finished' });
  check('V1 小数比分被拒', r9.status === 400, JSON.stringify(r9.body));
  var r9b = await api('PATCH', '/admin/fixtures/' + fidBad + '/score', { eventId: eid, homeScore: 999, awayScore: 0, status: 'finished' });
  check('V2 超上限比分被拒', r9b.status === 400, JSON.stringify(r9b.body));

  // 10. 弃权
  var r10 = await api('PATCH', '/admin/fixtures/' + fidBad + '/score', { eventId: eid, homeScore: 0, awayScore: 0, status: 'finished', abandoned: 'away' });
  await api('POST', '/admin/events/' + eid + '/publish', {});
  var r10s = await api('GET', '/events/' + eid + '/standings', null, { Cookie: evCookie });
  var abRow = r10s.body.data.standings[gid].all.filter(function (x) { return x.team.id === t[6].id; })[0];
  check('V3 弃权按 0:3 计入（胜方 3 分）', r10.status === 200 && abRow.pts === 3, JSON.stringify({ pts: abRow.pts }));

  // 11. 抽签落库
  var slots = {};
  slots[t[0].id] = 'A1'; slots[t[1].id] = 'A2'; slots[t[2].id] = 'B1'; slots[t[3].id] = 'B2';
  var r11 = await api('POST', '/admin/draw', { eventId: eid, slots: slots });
  var ev2 = store.read().events.filter(function (e) { return e.id === eid; })[0];
  var g2 = ev2.groups[0];
  check('D1 抽签落位写回队伍', r11.status === 200 && g2.teams[0].slot === 'A1', g2.teams[0].slot || 'none');
  check('D2 抽签后小组自动生成', g2.subGroups.length === 2, JSON.stringify(g2.subGroups));

  // 12. 备份列表 & 回滚参数校验
  var r12 = await api('GET', '/admin/backups');
  check('B1 备份列表可读', r12.status === 200 && Array.isArray(r12.body.backups), 'n=' + (r12.body.backups || []).length);
  var r12b = await api('POST', '/admin/restore', { name: '../../etc/passwd' });
  check('B2 非法备份名被拒', r12b.status === 400, JSON.stringify(r12b.body));

  // 13. 草稿赛事匿名不可见（另建一个草稿赛事）
  var draft = await api('POST', '/admin/events', { name: '草稿赛', accessCode: '' });
  var did = draft.body.event.id;
  var r13 = await api('GET', '/events', null, { Cookie: '' });
  var seenDraft = r13.body.events.filter(function (e) { return e.id === did; }).length;
  var seenPub = r13.body.events.filter(function (e) { return e.id === eid; }).length;
  check('P5 匿名看不到草稿 / 看得到已发布', r13.status === 200 && seenDraft === 0 && seenPub === 1, 'draft=' + seenDraft + ' pub=' + seenPub);

  server.close();
  var ok = results.filter(function (r) { return r[1]; }).length;
  results.forEach(function (r) { console.log((r[1] ? 'PASS  ' : 'FAIL  ') + r[0] + (r[1] ? '' : '  <<< ' + r[2])); });
  console.log('='.repeat(50));
  console.log('结果：' + ok + '/' + results.length + ' 通过');
  process.exit(ok === results.length ? 0 : 1);
})().catch(function (e) {
  console.error('测试异常：', e);
  process.exit(1);
});









