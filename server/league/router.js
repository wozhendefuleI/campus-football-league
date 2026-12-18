'use strict';
/* 赛事 API：零依赖，可直接挂在 Express 的 app.use('/league', handler)，
   也可以被 dev-server.js 用 http 模块直接调用。
   注意：必须在 express.json() 之前挂载，否则拿不到原始 body。 */
var crypto = require('crypto');
var store = require('./store');
var auth = require('./auth');
var engine = require('./engine');
var accesslog = require('./accesslog');

var MAX_BODY = 1024 * 1024;

function sha(s) { return crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16); }
function id(prefix) { return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function nowIso() { return new Date().toISOString(); }

function send(res, code, obj, extraHeaders) {
  var body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, extraHeaders || {}));
  res.end(body);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    // 万一被挂到 express.json() 之后，流已被消费：直接返回空体而不是挂死
    if (req.readableEnded) return reject(new Error('body consumed'));
    var chunks = [], size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

/* ---------- 草稿 / 已发布 双份 ---------- */
var PUB_FIELDS = ['name', 'startDate', 'endDate', 'venue', 'accessCode', 'config', 'pitches', 'groups', 'fixtures'];

function snapshotOf(ev) {
  var o = {};
  PUB_FIELDS.forEach(function (k) { o[k] = ev[k]; });
  o.publishedAt = new Date().toISOString();
  return o;
}
function liveOf(ev) {
  if (!ev.published) return ev;
  var o = Object.assign({}, ev, ev.published);
  return o;
}
function isDirty(ev) {
  if (!ev.published) return true;
  var a = {}, b = {};
  PUB_FIELDS.forEach(function (k) {
    a[k] = ev[k];
    b[k] = ev.published[k];
  });
  return JSON.stringify(a) !== JSON.stringify(b);
}

/* ---------- 视图（出口白名单，防止把 accessCode 之类带出去） ---------- */
function publicEvent(ev, full) {
  var out = {
    id: ev.id, name: ev.name, status: ev.status,
    startDate: ev.startDate, endDate: ev.endDate, venue: ev.venue,
    config: ev.config, pitches: ev.pitches, rev: ev.rev || 0,
    koConfig: ev.koConfig || null, koSlots: ev.koSlots || {},
    groups: (ev.groups || []).map(function (g) {
      return {
        id: g.id, name: g.name, order: g.order, advance: (g.advance == null ? 2 : g.advance), slotCount: g.slotCount || null, rounds: g.rounds || null, koMode: g.koMode || null,
        groupCount: g.groupCount || null, pots: !!g.pots,
        subGroups: g.subGroups || [],
        draw: g.draw || {},
        teams: (g.teams || []).map(function (t) {
          return {
            id: t.id, name: t.name, short: t.short, subGroupId: t.subGroupId, pot: t.pot || null,
            slot: t.slot || null, color: t.color, order: t.order,
            manager: t.manager, coaches: t.coaches, players: t.players
          };
        })
      };
    }),
    fixtures: ev.fixtures || []
  };
  out.hasCode = !!ev.accessCode;
  return out;
}

function withStandings(ev) {
  var v = publicEvent(ev, true);
  v.standings = {};
  v.scorers = {};
  var allGroups = {};
  (ev.groups || []).forEach(function (g) {
    v.standings[g.id] = { all: engine.standings(ev, g.id), bySub: {} };
    (g.subGroups || []).forEach(function (sg) {
      v.standings[g.id].bySub[sg.id] = engine.standings(ev, g.id, sg.id);
    });
    v.scorers[g.id] = engine.scorers(ev, g.id);
  });
  v.scorers.__all = engine.scorers(ev, null);
  return v;
}

/* ---------- 业务动作 ---------- */
function addAudit(ev, action, target, before, after) {
  ev.audit = ev.audit || [];
  ev.audit.unshift({ at: nowIso(), action: action, target: target, before: before, after: after });
  if (ev.audit.length > 2000) ev.audit.length = 2000;
}

function main(req, res) {
  var url = req.url.replace(/^\/league/, '').replace(/^\/api/, '');
  var qs = url.indexOf('?');
  var pathname = qs < 0 ? url : url.slice(0, qs);
  var query = {};
  if (qs >= 0) url.slice(qs + 1).split('&').forEach(function (kv) {
    var p = kv.split('=');
    try {
      query[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    } catch (e) {
      query[p[0]] = p[1] || '';   // 畸形编码不要抛
    }
  });
  var method = req.method.toUpperCase();
  var cookies = auth.parseCookies(req.headers.cookie);
  /* 只信 socket 地址：X-Forwarded-For 可伪造，会绕过限速 */
  var ip = (req.socket && req.socket.remoteAddress || req.connection && req.connection.remoteAddress || 'unknown').toString();
  /* 免密模式：设置环境变量 LEAGUE_OPEN=1 时跳过登录（本地演示/内网部署用）。
     生产环境请勿设置该变量——不设时走常规密码认证。 */
  var isAdmin = process.env.LEAGUE_OPEN === '1' ? true : auth.checkToken(cookies.lt);

  var parts = pathname.split('/').filter(Boolean);
  var seg = parts.slice(1);

  function requireAdmin() {
    if (!isAdmin) { send(res, 401, { ok: false, error: '需要管理员登录' }); return false; }
    return true;
  }
  function findEvent(data, eid) {
    return (data.events || []).filter(function (x) { return x.id === eid; })[0];
  }
  function canView(ev) {
    if (!ev.accessCode) return true;
    if (isAdmin) return true;
    return cookies['le_' + ev.id] === sha(ev.accessCode);
  }

  return readBody(req).then(function (body) {
    /* ---------------- 登录 ---------------- */
    if (method === 'POST' && parts[0] === 'login') {
      if (!auth.rateLimit('login:' + ip, 5, 10 * 60 * 1000)) {
        return send(res, 429, { ok: false, error: '尝试过多，请 10 分钟后再试' });
      }
      var cfg = auth.ensureConfig();
      if (!auth.verifyPassword(body.password, cfg.passwordHash)) {
        return send(res, 401, { ok: false, error: '密码错误' });
      }
      auth.clearLimit('login:' + ip);
      var t = auth.issueToken();
      return send(res, 200, { ok: true, admin: true }, { 'Set-Cookie': auth.cookie('lt', t) });
    }
    if (method === 'POST' && parts[0] === 'logout') {
      if (cookies.lt) auth.revokeToken(cookies.lt);
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'lt=; Path=/; Max-Age=0' });
    }

    /* ---------------- 赛事口令 ---------------- */
    if (method === 'POST' && parts[0] === 'access') {
      if (!auth.rateLimit('acc:' + ip, 20, 10 * 60 * 1000)) {
        return send(res, 429, { ok: false, error: '尝试过多，请稍后再试' });
      }
      var d0 = store.read();
      var ev0 = findEvent(d0, body.eventId);
      if (!ev0) return send(res, 404, { ok: false, error: '赛事不存在' });
      if (!ev0.accessCode) return send(res, 200, { ok: true });
      if (sha(body.code) !== sha(ev0.accessCode)) return send(res, 403, { ok: false, error: '口令不对' });
      return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookie('le_' + ev0.id, sha(ev0.accessCode), 30 * 24 * 3600) });
    }

    /* ---------------- 访问统计（管理员） ---------------- */
    if (method === 'GET' && parts[0] === 'stats') {
      if (!requireAdmin()) return;
      return send(res, 200, { ok: true, data: accesslog.stats(query.days) });
    }

    /* ---------------- 公开读取 ---------------- */
    if (method === 'GET' && parts[0] === 'events' && !parts[1]) {
      var data = store.read();
      var list = (data.events || []).filter(function (e) {
        if (isAdmin) return true;
        return e.status !== 'draft' && !!e.published;
      }).map(function (e) {
        var v = liveOf(e);
        return {
          id: e.id, name: v.name, status: e.status, startDate: v.startDate, endDate: v.endDate,
          venue: v.venue, groups: (v.groups || []).length, fixtures: (v.fixtures || []).length,
          hasCode: !!v.accessCode, dirty: isAdmin ? isDirty(e) : undefined,
          publishedAt: e.published ? e.published.publishedAt : null
        };
      });
      return send(res, 200, { ok: true, events: list, admin: isAdmin });
    }
    /* 日历导出 iCal（公开；带口令的赛事需 code 参数） */
    if (parts[0] === 'events' && parts[2] === 'ics' && method === 'GET') {
      var iv = store.read();
      var iev = findEvent(iv, parts[1]);
      if (!iev) return send(res, 404, { ok: false, error: '赛事不存在' });
      if (iev.accessCode && query.code !== iev.accessCode) return send(res, 403, { ok: false, error: '口令不对' });
      var nm = {};
      (iev.groups || []).forEach(function (g) {
        (g.teams || []).forEach(function (t) { nm[t.id] = (g.name ? g.name : '') + t.name; });
      });
      var stMap = { group: '小组赛', ko: '淘汰赛', r2: '小组赛', swiss: '瑞士轮' };
      function pad(n) { return (n < 10 ? '0' : '') + n; }
      function utc(iso) {
        var dt = new Date(iso);
        if (isNaN(dt)) return null;
        return dt.getUTCFullYear() + pad(dt.getUTCMonth() + 1) + pad(dt.getUTCDate()) + 'T' +
          pad(dt.getUTCHours()) + pad(dt.getUTCMinutes()) + pad(dt.getUTCSeconds()) + 'Z';
      }
      var out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SchoolCup//CN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + (iev.name || '赛程')];
      (iev.fixtures || []).forEach(function (f) {
        if (!f.kickoff) return;
        var s2 = utc(f.kickoff);
        if (!s2) return;
        var e2d = new Date(f.kickoff); e2d.setMinutes(e2d.getMinutes() + 50);
        var e2 = e2d.getUTCFullYear() + pad(e2d.getUTCMonth() + 1) + pad(e2d.getUTCDate()) + 'T' + pad(e2d.getUTCHours()) + pad(e2d.getUTCMinutes()) + pad(e2d.getUTCSeconds()) + 'Z';
        var hn = nm[f.homeTeamId] || '待定', an = nm[f.awayTeamId] || '待定';
        var pt = (iev.pitches || []).filter(function (pp) { return pp.id === f.pitchId; })[0];
        var tag = f.stage === 'ko' ? (f.third ? '季军赛' : '淘汰赛') : (stMap[f.stage] || '小组赛') + '第' + f.round + '轮';
        out.push('BEGIN:VEVENT');
        out.push('UID:' + f.id + '@schoolcup');
        out.push('DTSTART:' + s2);
        out.push('DTEND:' + e2);
        out.push('SUMMARY:' + hn + ' vs ' + an + (tag ? '（' + tag + '）' : ''));
        out.push('LOCATION:' + (pt ? pt.name : (iev.venue || '')));
        out.push('DESCRIPTION:' + iev.name);
        out.push('END:VEVENT');
      });
      out.push('END:VCALENDAR');
      var body2 = out.join('\r\n');
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="schedule.ics"' });
      return res.end(body2);
    }

    if (method === 'GET' && parts[0] === 'events' && parts[1]) {
      var dd = store.read();
      var ev = findEvent(dd, parts[1]);
      if (!ev) return send(res, 404, { ok: false, error: '赛事不存在' });
      if (!isAdmin && (ev.status === 'draft' || !ev.published)) {
        return send(res, 404, { ok: false, error: '赛事不存在' });
      }
      var shown = isAdmin ? ev : liveOf(ev);
      if (!canView(shown)) return send(res, 403, { ok: false, error: '需要访问口令' });
      return send(res, 200, { ok: true, data: withStandings(shown), draft: isAdmin ? isDirty(ev) : undefined });
    }

    /* 抽签看板 */
    if (parts[0] === 'draw' && parts[1] === 'board' && method === 'GET') {
      var bd = store.read();
      var bev = findEvent(bd, query.event || query.eventId || '');
      if (!bev) return send(res, 404, { ok: false, error: '赛事不存在' });
      return send(res, 200, { ok: true, board: drawBoard(bev, query.group || '') });
    }
    /* 淘汰赛阶段配置：直接抽位 / 重新分组 */
    if (seg[0] === 'ko' && seg[1] === 'config' && method === 'PUT') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        ev.koConfig = {
          mode: body.mode === 'regroup' ? 'regroup' : 'direct',
          groupCount: Math.max(2, Math.min(8, parseInt(body.groupCount, 10) || 4)),
          advance: Math.max(1, Math.min(8, parseInt(body.advance, 10) || 2))
        };
        ev.koSlots = {};
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !f.autoKo; });
        addAudit(ev, 'config', '淘汰赛设置', '-', ev.koConfig.mode + ' / ' + ev.koConfig.groupCount + ' 组 / 前 ' + ev.koConfig.advance);
        return ev.koConfig;
      }, 'auto').then(function (r) { send(res, 200, { ok: true, koConfig: r }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事不存在' }); });
    }
    /* 淘汰赛抽签看板 */
    if (parts[0] === 'draw' && parts[1] === 'ko' && parts[2] === 'board' && method === 'GET') {
      var kd = store.read();
      var kev = findEvent(kd, query.event || '');
      if (!kev) return send(res, 404, { ok: false, error: '赛事不存在' });
      return send(res, 200, { ok: true, board: koBoard(kev, query.group || '') });
    }

    /* 淘汰赛抽签落位（领队自助） */
    if (parts[0] === 'draw' && parts[1] === 'ko' && parts[2] === 'claim' && method === 'POST') {
      if (!auth.rateLimit('ko:' + ip, 60, 60 * 1000)) return send(res, 429, { ok: false, error: '操作太频繁' });
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        if (ev.accessCode && !isAdmin && sha(body.code || '') !== sha(ev.accessCode)) throw new Error('code');
        var myG = null;
        ev.groups.forEach(function (g) { g.teams.forEach(function (t) { if (t.id === body.teamId) myG = g; }); });
        var plan = koPlan(ev, myG ? myG.id : '');
        var me = plan.list.filter(function (x) { return x.teamId === body.teamId; })[0];
        if (!me) throw new Error('404');
        var cGate = myG && myG.draw && myG.draw.locked;
        var cFx = (ev.fixtures || []).filter(function (f) { return myG && f.groupId === myG.id && f.stage !== 'ko'; });
        if (!(cGate && cFx.length > 0 && cFx.every(function (f) { return f.status === 'finished'; }))) throw new Error('notready');
        var myTids = {};
        (myG ? myG.teams : []).forEach(function (t) { myTids[t.id] = 1; });
        if (ev.koSlots && ev.koSlots[me.teamId]) throw new Error('already:' + ev.koSlots[me.teamId]);
        var taken = {};
        Object.keys(ev.koSlots || {}).forEach(function (tid) { if (myTids[tid]) taken[ev.koSlots[tid]] = tid; });
        var free = plan.slots.filter(function (s) { return !taken[s]; });
        var rule = plan.mode === 'regroup' ? 'random' : (body.rule || 'random');
        if (rule === 'tier') {
          var wantOdd = me.rank === 1;
          var f2 = free.filter(function (s) { var i = +s.slice(1); return wantOdd ? i % 2 === 1 : i % 2 === 0; });
          if (f2.length) free = f2;
        }
        if (rule === 'avoid') {
          var f3 = free.filter(function (s) {
            var i = +s.slice(1);
            var otherSlot = i % 2 === 1 ? 'K' + (i + 1) : 'K' + (i - 1);
            var otherId = taken[otherSlot];
            if (!otherId) return true;
            var other = plan.list.filter(function (x) { return x.teamId === otherId; })[0];
            return !other || other.gid !== me.gid;
          });
          if (f3.length) free = f3;
        }
        if (!free.length) throw new Error('full');
        var pick = free[Math.floor(Math.random() * free.length)];
        if (!ev.koSlots) ev.koSlots = {};
        ev.koSlots[me.teamId] = pick;
        addAudit(ev, 'draw', '淘汰赛', '-', me.name + ' → ' + pick);
        return { slot: pick, board: koBoard(ev, myG ? myG.id : '') };
      }, 'draw').then(function (r) { send(res, 200, { ok: true, slot: r.slot, board: r.board }); })
        .catch(function (e) {
          var m = e.message;
          var code = m === 'code' ? 403 : (m === 'full' || m === 'notready' || m.indexOf('already:') === 0) ? 409 : 404;
          var msg = m === 'code' ? '口令不对' : m === 'full' ? '没有空位了' :
            m === 'notready' ? '小组赛还没全部完赛' :
            (m.indexOf('already:') === 0 ? ('已抽到 ' + m.slice(8)) : '赛事或队伍不存在');
          send(res, code, { ok: false, error: msg });
        });
    }
    /* ---------------- 领队自助抽签（公开） ---------------- */
    if (parts[0] === 'draw' && parts[1] === 'claim' && method === 'POST') {
      if (!auth.rateLimit('draw:' + ip, 60, 60 * 1000)) return send(res, 429, { ok: false, error: '操作太频繁' });
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        if (ev.accessCode && !isAdmin && sha(body.code || '') !== sha(ev.accessCode)) throw new Error('code');
        var g = (ev.groups || []).filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        if (g.draw && g.draw.locked) throw new Error('locked');
        var team = g.teams.filter(function (t) { return t.id === body.teamId; })[0];
        if (!team) throw new Error('404');
        if (team.slot) throw new Error('already:' + team.slot);
        var slots = groupSlots(g);
        var taken = {};
        g.teams.forEach(function (t) { if (t.slot) taken[t.slot] = 1; });
        var free = slots.filter(function (s) { return !taken[s]; });
        if (!free.length) throw new Error('full');
        var pick = free[Math.floor(Math.random() * free.length)];
        team.slot = pick;
        team.subGroupId = pick.charAt(0);
        var letters = {};
        g.teams.forEach(function (t) { if (t.slot) letters[t.slot.charAt(0)] = 1; });
        g.subGroups = Object.keys(letters).sort().map(function (k) { return { id: k, name: k + ' 组' }; });
        g.draw = Object.assign({}, g.draw, { at: nowIso() });
        addAudit(ev, 'draw', g.name, '-', team.name + ' → ' + pick);
        return { slot: pick, board: drawBoard(ev, g.id) };
      }, 'draw').then(function (r) { send(res, 200, { ok: true, slot: r.slot, board: r.board }); })
        .catch(function (e) {
          var m = e.message;
          var code = m === 'code' ? 403 : m === 'locked' ? 409 : m === 'full' ? 409 :
            (m.indexOf('already:') === 0 ? 409 : 404);
          var msg = m === 'code' ? '口令不对' : m === 'locked' ? '分组已锁定' : m === 'full' ? '没有空位了' :
            (m.indexOf('already:') === 0 ? ('该队已抽到 ' + m.slice(8)) : '赛事/组/队伍不存在');
          send(res, code, { ok: false, error: msg });
        });
    }

    /* ---------------- 以下需要管理员 ---------------- */
    if (parts[0] !== 'admin') return send(res, 404, { ok: false, error: 'not found' });
    if (!requireAdmin()) return;
    var W_LIMIT = parseInt(process.env.LEAGUE_WRITE_LIMIT || '300', 10);
    if (!auth.rateLimit('w:' + ip, W_LIMIT, 60 * 1000)) return send(res, 429, { ok: false, error: '操作太频繁' });

    /* seg 已在上面定义 */

    /* 赛事 */
    if (seg[0] === 'events' && seg.length === 1 && method === 'POST') {
      return store.update(function (data) {
        var cfg = (data.events && data.events[0] && data.events[0].config) || null;
        var ev = {
          id: id('e'), name: body.name || '未命名赛事', status: 'draft',
          startDate: body.startDate || '', endDate: body.endDate || '',
          venue: body.venue || '', note: '', accessCode: body.accessCode || '',
          rev: 0,
          config: body.config || defaultConfig(),
          pitches: body.pitches || [], groups: [], fixtures: [], audit: []
        };
        addAudit(ev, 'event', ev.name, '-', '新建');
        data.events.push(ev);
        return ev;
      }, 'init').then(function (ev) { send(res, 200, { ok: true, event: { id: ev.id } }); });
    }

    /* 管理员赛事列表（含草稿） */
    if (seg[0] === 'events' && seg.length === 1 && method === 'GET') {
      var al = store.read();
      return send(res, 200, {
        ok: true, admin: true,
        events: (al.events || []).map(function (e) {
          return { id: e.id, name: e.name, status: e.status, startDate: e.startDate, endDate: e.endDate,
                   venue: e.venue, groups: (e.groups || []).length, fixtures: (e.fixtures || []).length,
                   hasCode: !!e.accessCode };
        })
      });
    }
    /* 管理员读完整赛事（含草稿） */
    if (seg[0] === 'events' && seg[1] && seg.length === 2 && method === 'GET') {
      var ad = store.read();
      var aev = findEvent(ad, seg[1]);
      if (!aev) return send(res, 404, { ok: false, error: '赛事不存在' });
      var out = withStandings(aev);
      out.publishedAt = aev.published ? aev.published.publishedAt : null;
      out.dirty = isDirty(aev);
      return send(res, 200, { ok: true, event: out });
    }

    if (seg[0] === 'events' && seg[1] && seg.length === 2) {
      var eid = seg[1];
      if (method === 'PUT') {
        return store.update(function (data) {
          var ev = findEvent(data, eid);
          if (!ev) throw new Error('404');
          if (body.rev !== undefined && (ev.rev || 0) !== body.rev) throw new Error('conflict');
          ['name', 'startDate', 'endDate', 'venue', 'accessCode'].forEach(function (k) {
            if (body[k] !== undefined) ev[k] = body[k];
          });
          if (body.status !== undefined) {
            if (['draft', 'ongoing', 'finished'].indexOf(body.status) < 0) throw new Error('status');
            ev.status = body.status;
          }
          ['config', 'pitches', 'groups', 'fixtures'].forEach(function (k) {
            if (body[k] !== undefined) ev[k] = body[k];
          });
          ev.rev = (ev.rev || 0) + 1;
          (ev.fixtures || []).filter(function (x) { return x.stage === 'ko' && x.status === 'finished'; })
            .sort(function (a, b) { return a.round - b.round; })
            .forEach(function (x) { advanceKoWinner(ev, x); });
          (ev.groups || []).forEach(function (g0) { autoKoForGroup(ev, g0.id); });
          if (body.publish === true) {
            if (ev.status === 'draft') ev.status = 'ongoing';
            ev.published = snapshotOf(ev);
            ev.publishedRev = (ev.publishedRev || 0) + 1;
          }
          addAudit(ev, 'config', ev.name, '-', body.publish === true ? '整包保存并发布' : '整包保存');
          return ev.rev;
        }, 'auto').then(function (rev) { send(res, 200, { ok: true, rev: rev }); })
          .catch(function (e) {
            if (e.message === 'status') return send(res, 400, { ok: false, error: '状态不合法' });
            send(res, e.message === 'conflict' ? 409 : 404,
              { ok: false, error: e.message === 'conflict' ? '数据已被别处修改，请刷新' : '赛事不存在' });
          });
      }
      if (method === 'DELETE') {
        return store.update(function (data) {
          data.events = data.events.filter(function (x) { return x.id !== eid; });
        }, 'delete').then(function () { send(res, 200, { ok: true }); });
      }
    }

    /* 发布修改：把当前草稿整包推到观众端 */
    if (seg[0] === 'events' && seg[1] && seg[2] === 'publish' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, seg[1]);
        if (!ev) throw new Error('404');
        if (ev.status === 'draft') ev.status = 'ongoing';
        ev.published = snapshotOf(ev);
        ev.publishedRev = (ev.publishedRev || 0) + 1;
        /* 发布不动 rev：否则客户端保存会误判冲突 */
        addAudit(ev, 'publish', ev.name, '-', '发布到观众端');
        return { publishedAt: ev.published.publishedAt, rev: ev.rev || 0 };
      }, 'publish').then(function (r) {
        send(res, 200, { ok: true, publishedAt: r.publishedAt, rev: r.rev });
      }).catch(function () { send(res, 404, { ok: false, error: '赛事不存在' }); });
    }


    /* 年龄组配置：小组数 + 每组出线名额 */
    if (seg[0] === 'groups' && seg[1] && method === 'PUT') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = (ev.groups || []).filter(function (x) { return x.id === seg[1]; })[0];
        if (!g) throw new Error('404');
        if (body.slotCount !== undefined) g.slotCount = Math.max(1, Math.min(26, parseInt(body.slotCount, 10) || 1));
        if (body.advance !== undefined) g.advance = Math.max(1, Math.min(16, parseInt(body.advance, 10) || 1));
        if (body.name !== undefined) g.name = body.name;
        addAudit(ev, 'config', g.name, '-', '小组数/出线名额调整');
        return { slotCount: g.slotCount || null, advance: g.advance };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, group: r }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事或组不存在' }); });
    }
    /* 队伍 */
    if (seg[0] === 'teams' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = ev.groups.filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        if (g.teams.some(function (t) { return t.name === body.name; })) throw new Error('dup');
        var t = {
          id: id('t'), name: body.name, short: body.short || String(body.name).slice(0, 2),
          subGroupId: body.subGroupId || '', slot: null, seedRank: 0,
          order: g.teams.length + 1, color: body.color || '#22d3ee',
          manager: body.manager || '', coaches: body.coaches || [], players: body.players || []
        };
        g.teams.push(t);
        addAudit(ev, 'team', g.name, '-', '新增 ' + t.name);
        return t;
      }, 'import').then(function (t) { send(res, 200, { ok: true, team: t }); })
        .catch(function (e) { send(res, e.message === 'dup' ? 409 : 404, { ok: false, error: e.message === 'dup' ? '队伍重名' : '赛事或组不存在' }); });
    }

    /* 导入（整批原子） */
    if (seg[0] === 'import' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var rows = body.rows || [];
        if (!rows.length) throw new Error('empty');
        var seen = {};
        rows.forEach(function (r) {
          var g = ev.groups.filter(function (x) { return x.name === r.group; })[0];
          if (!g) {
            g = { id: id('g'), name: r.group, order: ev.groups.length + 1, advance: 2, subGroups: [], draw: {}, teams: [] };
            ev.groups.push(g);
          }
          var key = r.group + '|' + r.team;
          if (seen[key] || g.teams.some(function (t) { return t.name === r.team; })) throw new Error('dup:' + r.team);
          seen[key] = 1;
          g.teams.push({
            id: id('t'), name: r.team, short: String(r.team).slice(0, 2), subGroupId: '', slot: null,
            seedRank: 0, order: g.teams.length + 1, color: '#22d3ee',
            manager: r.manager || '', coaches: r.coaches || [], players: r.players || []
          });
        });
        addAudit(ev, 'import', '队伍导入', '-', rows.length + ' 队');
        return rows.length;
      }, 'import').then(function (n) { send(res, 200, { ok: true, added: n }); })
        .catch(function (e) {
          var msg = e.message.indexOf('dup:') === 0 ? ('队名重复：' + e.message.slice(4)) : '导入失败';
          send(res, 409, { ok: false, error: msg });
        });
    }

    /* 抽签结果落库 */
    if (seg[0] === 'draw' && seg.length === 1 && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var map = body.slots || {};
        var g0id = body.groupId || ((ev.groups || [])[0] || {}).id;
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoKo && (!g0id || f.groupId === g0id)); });
        Object.keys(map).forEach(function (tid) {
          ev.groups.forEach(function (g) {
            g.teams.forEach(function (t) {
              if (t.id === tid) { t.slot = map[tid]; var m2 = String(map[tid]).match(/^[A-Z]+/); t.subGroupId = m2 ? m2[0] : String(map[tid]).charAt(0); }
            });
          });
        });
        ev.groups.forEach(function (g) {
          var ids = {};
          g.teams.forEach(function (t) { if (t.slot) { var m3 = String(t.slot).match(/^[A-Z]+/); ids[m3 ? m3[0] : t.slot.charAt(0)] = 1; } });
          g.subGroups = Object.keys(ids).sort().map(function (k) { return { id: k, name: k + ' 组' }; });
          g.draw = Object.assign({}, g.draw, { locked: body.locked === true, at: nowIso() });
        });
        addAudit(ev, 'draw', '抽签', '-', Object.keys(map).length + ' 队落位');
      }, 'draw').then(function () { send(res, 200, { ok: true }); });
    }

    /* 场次 */
    if (seg[0] === 'fixtures' && seg.length === 1 && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var f = {
          id: id('m'), groupId: body.groupId, subGroupId: body.subGroupId || '',
          stage: body.stage || 'group', round: body.round || 1, seq: body.seq || 1,
          homeTeamId: body.homeTeamId, awayTeamId: body.awayTeamId,
          pitchId: body.pitchId || '', kickoff: body.kickoff || null,
          status: 'scheduled', homeScore: null, awayScore: null,
          extraHome: null, extraAway: null, penHome: null, penAway: null,
          goals: [], abandoned: null, note: '', updatedAt: null
        };
        if (!f.homeTeamId || !f.awayTeamId || f.homeTeamId === f.awayTeamId) throw new Error('bad');
        ev.fixtures.push(f);
        addAudit(ev, 'fixture', body.groupId, '-', '新增 1 场');
        return f;
      }, 'auto').then(function (f) { send(res, 200, { ok: true, fixture: f }); })
        .catch(function () { send(res, 400, { ok: false, error: '参数不合法' }); });
    }

    /* 生成小组赛程：按小组内单循环，可重复点击（先删上次自动生成的） */
    if (seg[0] === 'fixtures' && seg[1] === 'generate' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !f.autoGroup; });
        var targets = (ev.groups || []).filter(function (g) { return !body.groupId || g.id === body.groupId; });
        var made = 0, noSlot = 0;
        targets.forEach(function (g) {
          var subs = (g.subGroups || []).length ? g.subGroups.map(function (s) { return s.id; }) : [''];
          subs.forEach(function (sg) {
            var teams = (g.teams || []).filter(function (t) {
        if (!sg) return true;
        return t.subGroupId === sg || (t.slot && String(t.slot).charAt(0) === sg);
      });
            if (teams.length < 2) return;
            var fmt = (g.rounds === 2 || (g.rounds == null && ev.config && ev.config.format === 'double')) ? 'double' : 'single';
      var pairs = roundRobin(teams.map(function (t) { return t.id; }));
      if (fmt === 'double') {
        pairs = pairs.concat(pairs.map(function (m) {
          return { round: m.round + Math.max.apply(null, pairs.map(function (x) { return x.round; })), home: m.away, away: m.home };
        }));
      }
      pairs.forEach(function (m) {
              ev.fixtures.push({
                id: id('m'), groupId: g.id, subGroupId: sg, stage: 'group', round: m.round,
                seq: made + 1, homeTeamId: m.home, awayTeamId: m.away,
                pitchId: '', kickoff: null, status: 'scheduled',
                homeScore: null, awayScore: null,
                extraHome: null, extraAway: null, penHome: null, penAway: null,
                goals: [], abandoned: null, note: '', updatedAt: null, autoGroup: true
              });
              made++;
            });
          });
          (g.teams || []).forEach(function (t) { if (!t.subGroupId) noSlot++; });
        });
        addAudit(ev, 'fixture', '小组赛程', '-', '生成 ' + made + ' 场');
        return { made: made, noSlot: noSlot };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, created: r.made, noSlot: r.noSlot }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事不存在' }); });
    }
    /* 自动排时间：多时段窗口 + 场地/队伍时间段冲突检测 + 可选整份重排
       body: eventId, dates[], windows（"08:00-11:30,15:00-18:00"）或 dayStart/dayEnd,
             slotMinutes, gapMinutes（同场地两场间隔）, teamGapMinutes（同队两场间隔）,
             maxPerTeamPerDay, onlyFree（true=只排未排的，false=清掉未完赛/未延期的再全部重排） */
    if (seg[0] === 'schedule' && seg[1] === 'auto' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var cfg = (ev.config && ev.config.sched) || {};
        var dates = (body.dates || cfg.dates || []).map(function (d) { return String(d).trim(); }).filter(Boolean);
        if (!dates.length) throw new Error('nodate');
        var slot = +(body.slotMinutes || cfg.slotMinutes || 40);
        if (!(slot >= 5)) slot = 40;
        var gap = +(body.gapMinutes != null ? body.gapMinutes : (cfg.gapMinutes != null ? cfg.gapMinutes : 10));
        if (!(gap >= 0)) gap = 0;
        var teamGap = +(body.teamGapMinutes != null ? body.teamGapMinutes : (cfg.teamGapMinutes != null ? cfg.teamGapMinutes : 60));
        if (!(teamGap >= 0)) teamGap = 0;
        var maxPerDay = +(body.maxPerTeamPerDay || cfg.maxPerTeamPerDay || 2);
        if (!(maxPerDay >= 1)) maxPerDay = 2;
        var pitches = (ev.pitches || []).map(function (p) { return p.id; });
        if (!pitches.length) throw new Error('nopitch');

        function mins(t) { var a = String(t).split(':'); return (+a[0]) * 60 + (+a[1]); }
        /* 每天时段：body.windows 优先；否则兼容旧的 dayStart/dayEnd */
        var wraw = body.windows != null ? String(body.windows)
          : ((body.dayStart || cfg.dayStart || '08:00') + '-' + (body.dayEnd || cfg.dayEnd || '17:00'));
        var wins = [];
        wraw.split(/[,，;；]/).forEach(function (one) {
          one = String(one).trim();
          if (!one) return;
          var ab = one.split(/[-~至]/);
          if (ab.length !== 2) throw new Error('window');
          var a = mins(ab[0].trim()), b = mins(ab[1].trim());
          if (!isFinite(a) || !isFinite(b) || a < 0 || b > 24 * 60 || b <= a) throw new Error('window');
          wins.push([a, b]);
        });
        if (!wins.length) throw new Error('window');
        var slotList = [];
        wins.forEach(function (w) {
          for (var m = w[0]; m + slot <= w[1]; m += slot + gap) slotList.push(m);
        });
        slotList.sort(function (a, b) { return a - b; });
        slotList = slotList.filter(function (v, i) { return i === 0 || v !== slotList[i - 1]; });

        var onlyFree = body.onlyFree !== false && body.onlyFree !== 'false' && body.onlyFree !== 0 && body.onlyFree !== '0';
        var cleared = 0;
        if (!onlyFree) {
          (ev.fixtures || []).forEach(function (f) {
            if (f.status === 'finished' || f.status === 'postponed') return;
            if (f.kickoff || f.pitchId) { f.kickoff = null; f.pitchId = ''; cleared++; }
          });
        }

        function pushInt(map, key, s, e) { (map[key] = map[key] || []).push([s, e]); }
        function fits(map, key, s, e, pad) {
          var arr = map[key] || [];
          for (var i = 0; i < arr.length; i++) {
            if (s < arr[i][1] + pad && arr[i][0] < e + pad) return false;
          }
          return true;
        }
        var pitchBusy = {}, teamBusy = {}, teamDay = {};
        (ev.fixtures || []).forEach(function (f) {
          if (!f.kickoff) return;
          var d = String(f.kickoff).slice(0, 10);
          var s0 = mins(String(f.kickoff).slice(11, 16)), e0 = s0 + slot;
          if (f.pitchId) pushInt(pitchBusy, d + '|' + f.pitchId, s0, e0);
          [f.homeTeamId, f.awayTeamId].forEach(function (tid) {
            if (!tid) return;
            pushInt(teamBusy, d + '|' + tid, s0, e0);
            teamDay[d + '|' + tid] = (teamDay[d + '|' + tid] || 0) + 1;
          });
        });

        var todo = (ev.fixtures || []).filter(function (f) { return !f.kickoff || !f.pitchId; })
          .sort(function (a, b) {
            var ak = a.stage === 'ko' ? 1 : 0, bk = b.stage === 'ko' ? 1 : 0;
            if (ak !== bk) return ak - bk; /* 小组赛先排，淘汰赛排后面 */
            return ((a.round || 0) - (b.round || 0)) || ((a.seq || 0) - (b.seq || 0));
          });
        var assigned = 0, failed = [];
        todo.forEach(function (f) {
          var placed = false;
          for (var di = 0; di < dates.length && !placed; di++) {
            var d = dates[di];
            for (var si = 0; si < slotList.length && !placed; si++) {
              var mm = slotList[si], ee = mm + slot;
              var teams = [f.homeTeamId, f.awayTeamId].filter(Boolean);
              var okTeam = true;
              for (var ti = 0; ti < teams.length; ti++) {
                var tid = teams[ti];
                if ((teamDay[d + '|' + tid] || 0) >= maxPerDay) { okTeam = false; break; }
                if (!fits(teamBusy, d + '|' + tid, mm, ee, teamGap)) { okTeam = false; break; }
              }
              if (!okTeam) continue;
              for (var pi = 0; pi < pitches.length; pi++) {
                var pid = pitches[pi];
                if (!fits(pitchBusy, d + '|' + pid, mm, ee, 0)) continue;
                var hh = String(Math.floor(mm / 60)); if (hh.length < 2) hh = '0' + hh;
                var mi = String(mm % 60); if (mi.length < 2) mi = '0' + mi;
                f.kickoff = d + 'T' + hh + ':' + mi + ':00+08:00';
                f.pitchId = pid;
                f.updatedAt = nowIso();
                pushInt(pitchBusy, d + '|' + pid, mm, ee);
                teams.forEach(function (t) {
                  pushInt(teamBusy, d + '|' + t, mm, ee);
                  teamDay[d + '|' + t] = (teamDay[d + '|' + t] || 0) + 1;
                });
                assigned++;
                placed = true;
                break;
              }
            }
          }
          if (!placed) failed.push(f.id);
        });
        if (ev.config) {
          ev.config.sched = ev.config.sched || {};
          ev.config.sched.dates = dates;
          ev.config.sched.windows = wraw;
          ev.config.sched.slotMinutes = slot;
          ev.config.sched.gapMinutes = gap;
          ev.config.sched.teamGapMinutes = teamGap;
          ev.config.sched.maxPerTeamPerDay = maxPerDay;
        }
        addAudit(ev, 'fixture', '自动排时间', '-', assigned + ' 场' + (cleared ? '（整份重排，清掉 ' + cleared + ' 场旧时间）' : ''));
        return { assigned: assigned, failed: failed.length, left: failed, cleared: cleared };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, assigned: r.assigned, failed: r.failed, cleared: r.cleared }); })
        .catch(function (e) {
          send(res, 400, { ok: false, error: e.message === 'nodate' ? '先设置比赛日'
            : e.message === 'nopitch' ? '先添加场地'
            : e.message === 'window' ? '时段格式不对，例：08:00-11:30,15:00-18:00'
            : '赛事不存在' });
        });
    }

    /* 冲突检测：同场地同时段、同队间隔不足 */
    if (seg[0] === 'schedule' && seg[1] === 'conflicts' && method === 'GET') {
      var ds = store.read();
      var dv = findEvent(ds, query.event || '');
      if (!dv) { res.writeHead(404); return res.end('[]'); }
      var gapM = +(((dv.config || {}).sched || {}).teamGapMinutes || 60);
      var out = [];
      var seen = {};
      (dv.fixtures || []).forEach(function (f) {
        if (!f.kickoff || !f.pitchId) return;
        var key = String(f.kickoff).slice(0, 10) + '|' + f.pitchId + '|' + String(f.kickoff).slice(11, 16);
        if (seen[key]) out.push({ id: f.id, type: 'pitch', msg: '同场地同时段撞了' });
        else seen[key] = f.id;
      });
      var byTeam = {};
      (dv.fixtures || []).forEach(function (f) {
        if (!f.kickoff) return;
        [f.homeTeamId, f.awayTeamId].forEach(function (tid) {
          if (!tid) return;
          (byTeam[tid] = byTeam[tid] || []).push(f);
        });
      });
      Object.keys(byTeam).forEach(function (tid) {
        var arr = byTeam[tid].sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
        for (var i = 1; i < arr.length; i++) {
          var t1 = new Date(arr[i - 1].kickoff).getTime(), t2 = new Date(arr[i].kickoff).getTime();
          if ((t2 - t1) / 60000 < gapM) out.push({ id: arr[i].id, type: 'gap', msg: '同一队两场间隔不足 ' + gapM + ' 分钟' });
        }
      });
      return send(res, 200, { ok: true, conflicts: out });
    }
    /* 批量顺延：把某天「未完赛、未延期」的场次整体后移 N 天（雨天用） */
    if (seg[0] === 'schedule' && seg[1] === 'postpone' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var date = String(body.date || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('nodate');
        var days = +(body.days || 1);
        if (!(days >= 1 && days <= 60)) throw new Error('days');
        var sc = (ev.config && ev.config.sched) || {};
        var slot = +(sc.slotMinutes || 40); if (!(slot >= 5)) slot = 40;
        var teamGap = +(sc.teamGapMinutes != null ? sc.teamGapMinutes : 60); if (!(teamGap >= 0)) teamGap = 0;
        var gap = +(sc.gapMinutes != null ? sc.gapMinutes : 10); if (!(gap >= 0)) gap = 0;
        function mins(t) { var a = String(t).split(':'); return (+a[0]) * 60 + (+a[1]); }
        function pad2(n) { n = Math.floor(n); return (n < 10 ? '0' : '') + n; }
        function pushInt(map, key, s, e) { (map[key] = map[key] || []).push([s, e]); }
        function fits(map, key, s, e, pad) {
          var arr = map[key] || [];
          for (var i = 0; i < arr.length; i++) if (s < arr[i][1] + pad && arr[i][0] < e + pad) return false;
          return true;
        }
        /* 时段表：顺延撞车时用来找当天下一个空闲槽 */
        var wins = [];
        String(sc.windows || ((sc.dayStart || '08:00') + '-' + (sc.dayEnd || '17:00'))).split(/[,，;；]/).forEach(function (one) {
          var ab = String(one).trim().split(/[-~至]/);
          if (ab.length === 2) {
            var a = mins(ab[0]), b = mins(ab[1]);
            if (isFinite(a) && isFinite(b) && a >= 0 && b <= 24 * 60 && b > a) wins.push([a, b]);
          }
        });
        if (!wins.length) wins.push([8 * 60, 17 * 60]);

        var todo = (ev.fixtures || []).filter(function (f) {
          if (!f.kickoff || f.status === 'finished' || f.status === 'postponed') return false;
          if (String(f.kickoff).slice(0, 10) !== date) return false;
          if (!body.allGroups && body.groupId && f.groupId !== body.groupId) return false;
          return true;
        });
        var moving = {};
        todo.forEach(function (f) { moving[f.id] = 1; });
        /* 占位表：不动的场次按现位置占用；顺延场次成功后也计入（防互相撞） */
        var pitchBusy = {}, teamBusy = {};
        (ev.fixtures || []).forEach(function (f) {
          if (!f.kickoff || moving[f.id]) return;
          var d = String(f.kickoff).slice(0, 10);
          var s0 = mins(String(f.kickoff).slice(11, 16)), e0 = s0 + slot;
          if (f.pitchId) pushInt(pitchBusy, d + '|' + f.pitchId, s0, e0);
          [f.homeTeamId, f.awayTeamId].forEach(function (tid) {
            if (tid) pushInt(teamBusy, d + '|' + tid, s0, e0);
          });
        });
        /* 目标日期 = 基准日期 + N 天（UTC 日历算，无时区漂移） */
        var pd = date.split('-');
        var dt = new Date(Date.UTC(+pd[0], +pd[1] - 1, +pd[2]));
        dt.setUTCDate(dt.getUTCDate() + days);
        var nd = dt.toISOString().slice(0, 10);

        todo.sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
        var moved = 0, skipped = 0;
        todo.forEach(function (f) {
          var s0 = mins(String(f.kickoff).slice(11, 16));
          var teams = [f.homeTeamId, f.awayTeamId].filter(Boolean);
          var pOrder = [];
          if (f.pitchId) pOrder.push(f.pitchId);
          (ev.pitches || []).forEach(function (p) { if (p.id !== f.pitchId) pOrder.push(p.id); });
          var cands = [s0];
          wins.forEach(function (w) {
            for (var m = w[0]; m + slot <= w[1]; m += slot + gap) if (cands.indexOf(m) < 0) cands.push(m);
          });
          var placed = false;
          for (var ci = 0; ci < cands.length && !placed; ci++) {
            var mm = cands[ci], ee = mm + slot;
            var okTeam = true;
            for (var ti = 0; ti < teams.length; ti++) {
              if (!fits(teamBusy, nd + '|' + teams[ti], mm, ee, teamGap)) { okTeam = false; break; }
            }
            if (!okTeam) continue;
            for (var pi = 0; pi < pOrder.length && !placed; pi++) {
              var pid = pOrder[pi];
              if (!fits(pitchBusy, nd + '|' + pid, mm, ee, 0)) continue;
              f.kickoff = nd + 'T' + pad2(mm / 60) + ':' + pad2(mm % 60) + ':00+08:00';
              f.pitchId = pid;
              f.updatedAt = nowIso();
              pushInt(pitchBusy, nd + '|' + pid, mm, ee);
              teams.forEach(function (t) { pushInt(teamBusy, nd + '|' + t, mm, ee); });
              moved++;
              placed = true;
            }
          }
          if (!placed) skipped++;
        });
        addAudit(ev, 'fixture', '批量顺延', date, '+' + days + ' 天，移动 ' + moved + ' 场' + (skipped ? '，跳过 ' + skipped + ' 场' : ''));
        return { moved: moved, skipped: skipped };
      }, 'postpone').then(function (r) { send(res, 200, { ok: true, moved: r.moved, skipped: r.skipped }); })
        .catch(function (e) {
          send(res, 400, { ok: false, error: e.message === 'nodate' ? '基准日期不对'
            : e.message === 'days' ? '顺延天数要在 1-60 之间'
            : '赛事不存在' });
        });
    }
    /* 导出赛程 CSV（Excel 可直接打开） */
    if (seg[0] === 'fixtures' && seg[1] === 'export' && method === 'GET') {
      var ex = store.read();
      var xev = findEvent(ex, query.event || '');
      if (!xev) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('赛事不存在'); }
      var rows = [['组别', '轮次', '阶段', '主队', '客队', '日期时间', '场地', '状态', '主队比分', '客队比分']];
      var nameOf = {};
      (xev.groups || []).forEach(function (g) {
        (g.teams || []).forEach(function (t) { nameOf[t.id] = { team: t.name, group: g.name }; });
      });
      (xev.fixtures || []).forEach(function (f) {
        var h = nameOf[f.homeTeamId] || {}, a = nameOf[f.awayTeamId] || {};
        var pt = (xev.pitches || []).filter(function (p) { return p.id === f.pitchId; })[0];
        var st = { scheduled: '未开始', live: '进行中', finished: '完赛', cancelled: '取消', postponed: '延期' }[f.status] || f.status;
        rows.push([h.group || '', f.round || '', f.stage || 'group', h.team || '', a.team || '',
          f.kickoff ? String(f.kickoff).replace('T', ' ').slice(0, 16) : '', pt ? pt.name : '',
          st, f.homeScore == null ? '' : f.homeScore, f.awayScore == null ? '' : f.awayScore]);
      });
      var csv = rows.map(function (r) {
        return r.map(function (v) {
          v = String(v == null ? '' : v);
          return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
        }).join(',');
      }).join('\r\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="schedule.csv"'
      });
      return res.end('\uFEFF' + csv);
    }

    /* 导入赛程：按 组别+轮次+主队+客队 匹配，更新时间和场地（可选比分） */
    if (seg[0] === 'fixtures' && seg[1] === 'import' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var rows = body.rows || [];
        var nameOf = {};
        (ev.groups || []).forEach(function (g) {
          (g.teams || []).forEach(function (t) { nameOf[g.name + '|' + t.name] = { gid: g.id, tid: t.id }; });
        });
        var pitchByName = {};
        (ev.pitches || []).forEach(function (p) { pitchByName[p.name] = p.id; });
        var matched = 0, missed = [];
        rows.forEach(function (r) {
          var gname = String(r.group || '').trim();
          var round = parseInt(r.round, 10);
          var hk = gname + '|' + String(r.home || '').trim();
          var ak = gname + '|' + String(r.away || '').trim();
          var H = nameOf[hk], A = nameOf[ak];
          if (!H || !A) { missed.push(r.home + ' vs ' + r.away); return; }
          var f = (ev.fixtures || []).filter(function (x) {
            return x.homeTeamId === H.tid && x.awayTeamId === A.tid && (!round || x.round === round);
          })[0];
          if (!f) { missed.push(r.home + ' vs ' + r.away); return; }
          var t = String(r.time || '').trim().replace(' ', 'T');
          if (t) f.kickoff = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t) ? (t + ':00+08:00') : t;
          if (r.pitch) f.pitchId = pitchByName[String(r.pitch).trim()] || f.pitchId;
          if (r.homeScore !== '' && r.homeScore != null) {
            var hs = Number(r.homeScore), as = Number(r.awayScore);
            if (isFinite(hs) && isFinite(as)) { f.homeScore = hs; f.awayScore = as; f.status = 'finished'; }
          }
          f.updatedAt = new Date().toISOString();
          matched++;
        });
        addAudit(ev, 'fixture', '导入赛程', '-', matched + ' 场');
        return { matched: matched, missed: missed };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, matched: r.matched, missed: r.missed }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事不存在' }); });
    }
    /* 录比分 */
    if (seg[0] === 'fixtures' && seg[2] === 'score' && method === 'PATCH') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var f = ev.fixtures.filter(function (x) { return x.id === seg[1]; })[0];
        if (!f) throw new Error('404');
        var max = (ev.config && ev.config.maxScore) || 99;
        if (body.abandoned !== undefined && body.abandoned !== null && body.abandoned !== '' &&
          ['home', 'away'].indexOf(body.abandoned) < 0) throw new Error('abandoned');
        /* 显式清空：字段出现在 body 里就生效（null/'' 清掉，数字校验后写入），没出现的字段不动 */
        var prevStatus = f.status;
        ['homeScore', 'awayScore', 'extraHome', 'extraAway', 'penHome', 'penAway'].forEach(function (k) {
          if (!(k in body)) return;
          if (body[k] === null || body[k] === '') { f[k] = null; return; }
          var n = Number(body[k]);
          if (!isFinite(n) || Math.floor(n) !== n || n < 0 || n > max) throw new Error('score:' + k);
          f[k] = n;
        });
        /* 时间 / 场地：字段出现在 body 里就生效（null / 空串 = 清掉）；YYYY-MM-DDTHH:MM 自动补时区 */
        if ('kickoff' in body) {
          var kk = body.kickoff;
          if (kk === null || kk === '') f.kickoff = null;
          else if (typeof kk === 'string') {
            if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(kk)) f.kickoff = kk + ':00+08:00';
            else if (!isNaN(new Date(kk).getTime())) f.kickoff = kk;
            else throw new Error('kickoff');
          } else throw new Error('kickoff');
        }
        if ('pitchId' in body) f.pitchId = body.pitchId ? String(body.pitchId) : '';
        if (body.status) {
          if (['scheduled', 'finished', 'postponed'].indexOf(body.status) < 0) throw new Error('status');
          if (body.status === 'finished' && f.homeScore == null && f.awayScore == null && !body.abandoned && !f.abandoned) {
            throw new Error('noscore');
          }
          f.status = body.status;
        }
        if (body.abandoned !== undefined) f.abandoned = body.abandoned || null;
        if (body.goals) f.goals = body.goals;
        if (body.cards) f.cards = body.cards;
        if (f.stage !== 'ko' && prevStatus === 'finished' && f.status !== 'finished' && f.groupId) {
          var bk = (ev.fixtures || []).filter(function (x) { return x.autoKo && x.groupId === f.groupId; }).length;
          if (bk) {
            ev.fixtures = ev.fixtures.filter(function (x) { return !(x.autoKo && x.groupId === f.groupId); });
            addAudit(ev, 'fixture', '淘汰赛', '-', '小组赛回退，撤销该组淘汰赛 ' + bk + ' 场');
          }
        }
        if (f.status === 'finished') { advanceKoWinner(ev, f); if (f.groupId) autoKoForGroup(ev, f.groupId); }
        addAudit(ev, 'score', f.id, '-', '更新比分');
        return f;
      }, 'auto').then(function (f) { send(res, 200, { ok: true, fixture: f }); })
        .catch(function (e) {
          var msg = e.message.indexOf('score:') === 0 ? '比分必须是 0-99 的整数'
            : e.message === 'status' ? '状态不合法'
            : e.message === 'abandoned' ? '弃权只能是 home / away'
            : e.message === 'noscore' ? '要标完赛，先填比分（或标弃权）'
            : e.message === 'kickoff' ? '时间格式不对'
            : '赛事或场次不存在';
          send(res, 400, { ok: false, error: msg });
        });
    }

    /* 一键生成淘汰赛：按各组排名取出线队，自动排成 8强/4强/决赛 */
    if (seg[0] === 'ko' && seg[1] === 'auto' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var adv = (body.advance && +body.advance > 0) ? +body.advance : null;
        /* claims 模式：按领队抽签落位（K1..Kn 相邻配对）生成该组淘汰赛 */
        if (body.mode === 'claims') {
          var cg = (ev.groups || []).filter(function (x) { return x.id === (body.groupId || ''); })[0];
          if (!cg) throw new Error('404');
          var cgf = (ev.fixtures || []).filter(function (f) { return f.groupId === cg.id && f.stage !== 'ko'; });
          var cgReady = cg.draw && cg.draw.locked && cgf.length > 0 && cgf.every(function (f) { return f.status === 'finished'; });
          if (!cgReady) throw new Error('notready');
          var tids = {};
          (cg.teams || []).forEach(function (t) { tids[t.id] = 1; });
          var ordered = Object.keys(ev.koSlots || {})
            .filter(function (tid) { return tids[tid]; })
            .sort(function (a, b) {
              var sa = parseInt(String(ev.koSlots[a]).slice(1), 10) || 0;
              var sb = parseInt(String(ev.koSlots[b]).slice(1), 10) || 0;
              return sa - sb;
            });
          if (ordered.length < 2) throw new Error('noclaims');
          var rr = generateGroupKo(ev, cg.id, cg.advance || 2, 'rank', false, ordered);
          if (!rr.made) throw new Error('few');
          addAudit(ev, 'fixture', '淘汰赛', cg.name, '按抽签结果生成 ' + rr.made + ' 场');
          return { made: rr.made, teams: rr.teams };
        }
        var list = [];
        var onlyGid = body.groupId || '';
        if (onlyGid) {
          var gr0 = (ev.groups || []).filter(function (x) { return x.id === onlyGid; })[0];
          var gf0 = (ev.fixtures || []).filter(function (f) { return f.groupId === onlyGid && f.stage !== 'ko'; });
          var ready0 = gr0 && gr0.draw && gr0.draw.locked && gf0.length > 0 && gf0.every(function (f) { return f.status === 'finished'; });
          if (!ready0) throw new Error('notready');
        }
        (ev.groups || []).filter(function (g) { return !onlyGid || g.id === onlyGid; }).forEach(function (g) {
          var a = (adv == null) ? ((g.advance === 0) ? 0 : (g.advance || 2)) : adv;
          var subs = (g.subGroups || []).length ? g.subGroups.map(function (s) { return s.id; }) : [null];
          subs.forEach(function (sg) {
            var rows = engine.standings(ev, g.id, sg || undefined);
            rows.slice(0, a).forEach(function (r, i) {
              list.push({ gid: g.id, tid: r.team.id, rank: i + 1, name: r.team.name, pts: r.pts, gd: r.gd, gf: r.gf, sg: sg || '' });
            });
          });
        });
        if (list.length < 2) throw new Error('few');
        list.sort(function (x, y) {
          if (x.rank !== y.rank) return x.rank - y.rank;
          if (y.pts !== x.pts) return y.pts - x.pts;
          if (y.gd !== x.gd) return y.gd - x.gd;
          return y.gf - x.gf;
        });
        var R = (ev.config && ev.config.koRules) || {};
        var mode = body.mode || R.mode || 'rank';
        if ((mode === 'double') && onlyGid) {
          var aD = (adv == null) ? ((gr0.advance === 0) ? 0 : (gr0.advance || 2)) : adv;
          var dd = generateDoubleKo(ev, onlyGid, aD, null);
          if (dd.err) throw new Error(dd.err === 'few' ? 'few' : '404');
          addAudit(ev, 'fixture', '双败淘汰', '-', '生成 ' + dd.made + ' 场');
          return { made: dd.made, teams: dd.teams, byes: 0 };
        }
        var avoid = (body.avoidSameGroup !== undefined) ? !!body.avoidSameGroup : (R.avoidSameGroup !== false);
        var seedOrder = body.seedOrder || R.seedOrder || 'firsts';
        function shuf(a) {
          for (var si = a.length - 1; si > 0; si--) {
            var sj = Math.floor(Math.random() * (si + 1));
            var st = a[si]; a[si] = a[sj]; a[sj] = st;
          }
          return a;
        }
        if (mode === 'draw') {
          if (seedOrder === 'firsts') {
            var firsts = list.filter(function (x) { return x.rank === 1; });
            var others = list.filter(function (x) { return x.rank !== 1; });
            shuf(firsts); shuf(others);
            list = firsts.concat(others);
          } else {
            list = shuf(list.slice());
          }
        }
        var N = list.length;
        var size = 2; while (size < N) size *= 2;
        var byes = size - N;
        var rounds = Math.log(size) / Math.log(2);
        var names = { 1: '决赛', 2: '半决赛', 3: '8强', 4: '16强', 5: '32强' };
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoKo && (!onlyGid || f.groupId === onlyGid)); });
        var made = 0, seq = 0;
        function nameOf(r) { return r || (rounds >= 2 ? '待定' : '待定'); }
        // 第一轮：与预览共用同一算法（轮空 + 首尾配对 + 同组回避）
        var pk = koPairsFor(ev, onlyGid, adv || 2, mode, avoid);
        var firstRound = pk.pairs;
        var rounds = pk.rounds, size = pk.size, byes = pk.byes, N = pk.list.length;
        if (pk.kind === 'rr3') {
          roundRobin(pk.list.map(function (x) { return x.tid; })).forEach(function (m) {
            ev.fixtures.push({
              id: id('ko'), groupId: onlyGid, subGroupId: '', stage: 'ko', koRound: 1, round: m.round,
              seq: ++seq, homeTeamId: m.home, awayTeamId: m.away,
              pitchId: '', kickoff: null, status: 'scheduled',
              homeScore: null, awayScore: null, extraHome: null, extraAway: null,
              penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
            });
            made++;
          });
          addAudit(ev, 'fixture', '淘汰赛', '-', '生成 ' + made + ' 场');
          return { made: made, teams: N, byes: 0 };
        }
        firstRound.forEach(function (pair) {
          ev.fixtures.push({
            id: id('ko'), groupId: onlyGid, subGroupId: '', stage: 'ko', koRound: rounds,
            round: 1, seq: ++seq,
            homeTeamId: pair[0] ? pair[0].tid : null, awayTeamId: pair[1] ? pair[1].tid : null,
            homeLabel: '', awayLabel: '',
            pitchId: '', kickoff: null, status: 'scheduled',
            homeScore: null, awayScore: null, extraHome: null, extraAway: null,
            penHome: null, penAway: null, goals: [], abandoned: null, note: '',
            updatedAt: null, autoKo: true
          });
          made++;
        });
        // 三四名决赛（4 队以上才有，可关闭）
        var hasThirdR = !((ev.config && ev.config.koRules && ev.config.koRules.hasThird) === false);
        if (size >= 4 && hasThirdR) {
          ev.fixtures.push({
            id: id('ko'), groupId: onlyGid, subGroupId: '', stage: 'ko', koRound: rounds,
            round: rounds, seq: ++seq, third: true,
            homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
            pitchId: '', kickoff: null, status: 'scheduled',
            homeScore: null, awayScore: null, extraHome: null, extraAway: null,
            penHome: null, penAway: null, goals: [], abandoned: null, note: '',
            updatedAt: null, autoKo: true
          });
          made++;
        }
        // 后续轮次占位
        for (var r = 2; r <= rounds; r++) {
          var cnt = size / Math.pow(2, r);
          for (var j = 0; j < cnt; j++) {
            ev.fixtures.push({
              id: id('ko'), groupId: onlyGid, subGroupId: '', stage: 'ko', koRound: rounds - r + 1,
              round: r, seq: ++seq,
              homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
              pitchId: '', kickoff: null, status: 'scheduled',
              homeScore: null, awayScore: null, extraHome: null, extraAway: null,
              penHome: null, penAway: null, goals: [], abandoned: null, note: '',
              updatedAt: null, autoKo: true
            });
            made++;
          }
        }
        ev.koConfig = Object.assign({}, ev.koConfig, { generatedAt: new Date().toISOString(), size: size, byes: byes });
        addAudit(ev, 'fixture', '淘汰赛', '-', '生成 ' + made + ' 场');
        return { made: made, teams: N, byes: byes };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, created: r.made, teams: r.teams, byes: r.byes }); })
        .catch(function (e) {
          send(res, 400, { ok: false, error: (e.message === 'few' ? '出线队不足 2 支，先把小组赛打完' : e.message === 'noclaims' ? '领队还没抽满（至少 2 支）' : e.message === 'notready' ? '小组赛还没全部完赛'  : ('内部错误: ' + e.message)) });
        });
    }
    /* 淘汰赛预览：不算写入，只算对阵 */
    if (seg[0] === 'ko' && seg[1] === 'preview' && method === 'GET') {
      var pv = store.read();
      var pev = findEvent(pv, query.event || '');
      if (!pev) { res.writeHead(404); return res.end('{}'); }
      var pg = (pev.groups || []).filter(function (x) { return x.id === (query.group || ''); })[0];
      if (!pg) { res.writeHead(404); return res.end('{}'); }
      var pgfx = (pev.fixtures || []).filter(function (f) { return f.groupId === pg.id && f.stage !== 'ko'; });
      var pgReady = pg.draw && pg.draw.locked && pgfx.length > 0 && pgfx.every(function (f) { return f.status === 'finished'; });
      if (!pgReady) return send(res, 200, { ok: true, ready: false, reason: '小组赛还没全部完赛（并锁定分组）', pairs: [], teams: 0 });
      var padv = +(query.advance || pg.advance || 2);
      /* 已生成过淘汰赛：预览直接展示实际对阵，避免与算法结果不一致 */
      var genFx = (pev.fixtures || []).filter(function (f) { return f.autoKo && f.groupId === pg.id && !f.third; });
      if (genFx.length) {
        var nm2 = {};
        (pg.teams || []).forEach(function (t) { nm2[t.id] = t.name; });
        var g1 = genFx.filter(function (f) { return f.round === 1; }).sort(function (a, b) { return a.seq - b.seq; });
        var gpairs = g1.map(function (f) {
          return [{ tid: f.homeTeamId, name: nm2[f.homeTeamId] || '待定' }, { tid: f.awayTeamId, name: nm2[f.awayTeamId] || '待定' }];
        });
        return send(res, 200, { ok: true, group: pg.name, teams: g1.length * 2, pairs: gpairs, generated: true, byes: 0, size: genFx.length ? (g1[0] && g1[0].koRound ? Math.pow(2, g1[0].koRound) : g1.length * 2) : 0 });
      }
      var avoidPV = (pev.config && pev.config.koRules && pev.config.koRules.avoidSameGroup) !== false;
      var pk = koPairsFor(pev, pg.id, padv, 'rank', avoidPV);
      if (pk.kind === 'few') return send(res, 200, { ok: true, ready: false, reason: '出线队不足，先把小组赛打完', pairs: [], teams: pk.list.length });
      if (pk.kind === 'rr3') return send(res, 200, { ok: true, group: pg.name, teams: 3, roundrobin: true, pairs: [], byes: pk.byes });
      var pairs = pk.pairs.map(function (pp) {
        return [{ tid: pp[0].tid, name: pp[0].name }, { tid: pp[1].tid, name: pp[1].name }];
      });
      return send(res, 200, { ok: true, group: pg.name, teams: pk.list.length, pairs: pairs, byes: pk.byes, size: pk.size });
    }

    /* 管理台积分榜 */
    if (seg[0] === 'standings' && method === 'GET') {
      var sv = store.read();
      var sev = findEvent(sv, query.event || '');
      if (!sev) { res.writeHead(404); return res.end('{}'); }
      var out = {};
      (sev.groups || []).forEach(function (g) {
        if (query.group && g.id !== query.group) return;
        var subs = (g.subGroups || []).length ? g.subGroups.map(function (x) { return x.id; }) : [null];
        out[g.id] = { name: g.name, groups: subs.map(function (sg) {
          return { key: sg || '', rows: engine.standings(sev, g.id, sg || undefined) };
        }) };
      });
      return send(res, 200, { ok: true, standings: out });
    }

    /* 一次性修复：给缺三四名的淘汰赛补一场（不清比分） */
    if (seg[0] === 'ko' && seg[1] === 'repair' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var added = 0;
        var gids = {};
        (ev.fixtures || []).forEach(function (f) { if (f.autoKo) gids[f.groupId] = 1; });
        Object.keys(gids).forEach(function (gid) {
          var ko = (ev.fixtures || []).filter(function (f) { return f.stage === 'ko' && f.groupId === gid; });
          if (ko.some(function (f) { return f.third; })) return;
          var maxRound = ko.reduce(function (m, f) { return Math.max(m, f.round); }, 0);
          if (maxRound < 2) return;   // 决赛阶段不足两轮（2队）不加
          var seq = ko.reduce(function (m, f) { return Math.max(m, f.seq || 0); }, 0) + 1;
          var semis = ko.filter(function (f) { return f.round === maxRound - 1; })
            .sort(function (a, b) { return a.seq - b.seq; });
          var third = {
            id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', koRound: maxRound,
            round: maxRound, seq: seq, third: true,
            homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
            pitchId: '', kickoff: null, status: 'scheduled',
            homeScore: null, awayScore: null, extraHome: null, extraAway: null,
            penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
          };
          if (semis.length === 2 && semis.every(function (x) { return x.status === 'finished' && engine.winnerOf(x, ev.config); })) {
            third.homeTeamId = engine.winnerOf(semis[0], ev.config) === 'home' ? semis[0].awayTeamId : semis[0].homeTeamId;
            third.awayTeamId = engine.winnerOf(semis[1], ev.config) === 'home' ? semis[1].awayTeamId : semis[1].homeTeamId;
          }
          ev.fixtures.push(third);
          added++;
        });
        addAudit(ev, 'fixture', '淘汰赛', '-', '补三四名 ' + added + ' 场');
        return added;
      }, 'auto').then(function (n) { send(res, 200, { ok: true, added: n }); })
        .catch(function () { send(res, 400, { ok: false, error: '赛事不存在' }); });
    }

    /* 瑞士轮：开始（第 1 轮） */
    if (seg[0] === 'swiss' && seg[1] === 'start' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = (ev.groups || []).filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        var total = +((ev.config && ev.config.sched && ev.config.sched.swissRounds) || body.rounds || 4);
        ev.config.format = 'swiss';
        ev.config.sched = ev.config.sched || {};
        ev.config.sched.swissRounds = total;
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoGroup && f.groupId === g.id); });
        var teams = g.teams.map(function (t) { return t.id; });
        for (var i = teams.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = teams[i]; teams[i] = teams[j]; teams[j] = tmp;
        }
        var made = 0, seq = 0;
        for (var k = 0; k + 1 < teams.length; k += 2) {
          ev.fixtures.push({
            id: id('sw'), groupId: g.id, subGroupId: '', stage: 'swiss', round: 1, seq: ++seq,
            homeTeamId: teams[k], awayTeamId: teams[k + 1],
            pitchId: '', kickoff: null, status: 'scheduled',
            homeScore: null, awayScore: null, extraHome: null, extraAway: null,
            penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoGroup: true
          });
          made++;
        }
        addAudit(ev, 'fixture', '瑞士轮', '-', '第1轮 ' + made + ' 场');
        return { made: made, total: total };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, created: r.made, total: r.total }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事或组不存在' }); });
    }

    /* 瑞士轮：生成下一轮（需上一轮全部完赛） */
    if (seg[0] === 'swiss' && seg[1] === 'next' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = (ev.groups || []).filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        var mine = (ev.fixtures || []).filter(function (f) { return f.stage === 'swiss' && f.groupId === g.id; });
        if (!mine.length) throw new Error('nostart');
        var total = +((ev.config.sched && ev.config.sched.swissRounds) || 4);
        var lastRound = mine.reduce(function (m, f) { return Math.max(m, f.round); }, 0);
        if (lastRound >= total) throw new Error('done');
        var pending = mine.filter(function (f) { return f.round === lastRound && f.status !== 'finished'; });
        if (pending.length) throw new Error('pending');
        var pairs = swissPair(ev, g, lastRound + 1);
        var made = 0, seq = 0;
        pairs.forEach(function (p) {
          ev.fixtures.push({
            id: id('sw'), groupId: g.id, subGroupId: '', stage: 'swiss', round: lastRound + 1, seq: ++seq,
            homeTeamId: p[0], awayTeamId: p[1],
            pitchId: '', kickoff: null, status: 'scheduled',
            homeScore: null, awayScore: null, extraHome: null, extraAway: null,
            penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoGroup: true
          });
          made++;
        });
        addAudit(ev, 'fixture', '瑞士轮', '-', '第' + (lastRound + 1) + '轮 ' + made + ' 场');
        return { made: made, round: lastRound + 1, total: total };
      }, 'auto').then(function (r) { send(res, 200, { ok: true, created: r.made, round: r.round, total: r.total }); })
        .catch(function (e) {
          var msg = e.message === 'pending' ? '上一轮还没全部完赛'
            : e.message === 'done' ? '已达到设定的轮次数'
            : e.message === 'nostart' ? '还没开始瑞士轮' : '赛事或组不存在';
          send(res, 400, { ok: false, error: msg });
        });
    }
    /* 锁定分组：锁定并立即生成小组赛程 */
    if (seg[0] === 'draw' && seg[1] === 'lock' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = (ev.groups || []).filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        g.draw = Object.assign({}, g.draw, { locked: true, lockedAt: new Date().toISOString() });
        var r = generateGroupFixtures(ev, g.id);
        addAudit(ev, 'draw', g.name, '-', '锁定并生成 ' + r.made + ' 场');
        return r;
      }, 'draw').then(function (r) { send(res, 200, { ok: true, created: r.made, noSlot: r.noSlot }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事或组不存在' }); });
    }
    /* 把还没抽的队伍随机补进空位（管理员一键收尾） */
    if (seg[0] === 'draw' && seg[1] === 'fill' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var g = (ev.groups || []).filter(function (x) { return x.id === body.groupId; })[0];
        if (!g) throw new Error('404');
        var slots = groupSlots(g);
        var taken = {};
        g.teams.forEach(function (t) { if (t.slot) taken[t.slot] = 1; });
        var free = slots.filter(function (s) { return !taken[s]; });
        var rest = g.teams.filter(function (t) { return !t.slot; });
        var filled = 0;
        rest.forEach(function (t) {
          if (!free.length) return;
          var i = Math.floor(Math.random() * free.length);
          var pick = free.splice(i, 1)[0];
          t.slot = pick; t.subGroupId = pick.charAt(0);
          filled++;
        });
        var letters = {};
        g.teams.forEach(function (t) { if (t.slot) letters[t.slot.charAt(0)] = 1; });
        g.subGroups = Object.keys(letters).sort().map(function (k) { return { id: k, name: k + ' 组' }; });
        addAudit(ev, 'draw', g.name, '-', '补齐 ' + filled + ' 队');
        return { filled: filled, left: rest.length - filled };
      }, 'draw').then(function (r) { send(res, 200, { ok: true, filled: r.filled, left: r.left }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事或组不存在' }); });
    }
    /* 把淘汰赛抽签结果应用到赛程 */
    if (seg[0] === 'ko' && seg[1] === 'apply' && method === 'POST') {
      return store.update(function (data) {
        var ev = findEvent(data, body.eventId);
        if (!ev) throw new Error('404');
        var plan = koPlan(ev);
        var map = ev.koSlots || {};
        var bySlot = {};
        Object.keys(map).forEach(function (tid) { bySlot[map[tid]] = tid; });
        // 幂等：先移除上次自动生成的淘汰赛场次
        ev.fixtures = (ev.fixtures || []).filter(function (f) { return !f.autoKo; });
        var made = 0;
        var teamOf = function (tid) {
          var g = null;
          ev.groups.forEach(function (gg) { if (gg.teams.some(function (t) { return t.id === tid; })) g = gg; });
          return g;
        };
        if (plan.mode === 'regroup') {
          var letters = {};
          Object.keys(bySlot).forEach(function (s) {
            var L = s.charAt(0);
            (letters[L] = letters[L] || []).push(bySlot[s]);
          });
          Object.keys(letters).sort().forEach(function (L) {
            var ids = letters[L];
            for (var i = 0; i < ids.length; i++) {
              for (var j = i + 1; j < ids.length; j++) {
                var g1 = teamOf(ids[i]);
                if (!g1) continue;
                ev.fixtures.push({
                  id: id('r2'), groupId: g1.id, subGroupId: L, stage: 'r2', round: 1, seq: made + 1, autoKo: true,
                  homeTeamId: ids[i], awayTeamId: ids[j], pitchId: '', kickoff: null,
                  status: 'scheduled', homeScore: null, awayScore: null,
                  extraHome: null, extraAway: null, penHome: null, penAway: null,
                  goals: [], abandoned: null, note: '', updatedAt: null
                });
                made++;
              }
            }
          });
        } else {
          var keys = Object.keys(bySlot).sort(function (a, b) { return parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10); });
          for (var k = 0; k < keys.length; k += 2) {
            var t1 = bySlot[keys[k]], t2 = bySlot[keys[k + 1]];
            if (!t1 || !t2) continue;
            var gg = teamOf(t1);
            if (!gg) continue;
            ev.fixtures.push({
              id: id('ko'), groupId: gg.id, subGroupId: '', stage: 'qf', round: 1, seq: made + 1, autoKo: true,
              homeTeamId: t1, awayTeamId: t2, pitchId: '', kickoff: null,
              status: 'scheduled', homeScore: null, awayScore: null,
              extraHome: null, extraAway: null, penHome: null, penAway: null,
              goals: [], abandoned: null, note: '', updatedAt: null
            });
            made++;
          }
        }
        addAudit(ev, 'fixture', '淘汰赛', '-', '生成 ' + made + ' 场');
        return made;
      }, 'auto').then(function (r) { send(res, 200, { ok: true, created: r.made, noSlot: r.noSlot }); })
        .catch(function () { send(res, 404, { ok: false, error: '赛事不存在' }); });
    }
    /* 备份 */
    if (seg[0] === 'backups' && method === 'GET') {
      var fs = require('fs');
      var files = [];
      try {
        files = fs.readdirSync(store.BACKUP_DIR).filter(function (f) { return /\.json$/.test(f); })
          .sort().reverse().slice(0, 50).map(function (f) {
            var st = fs.statSync(store.BACKUP_DIR + '/' + f);
            return { name: f, size: st.size, at: st.mtime.toISOString() };
          });
      } catch (e) { }
      return send(res, 200, { ok: true, backups: files });
    }
    if (seg[0] === 'restore' && method === 'POST') {
      var nm = String(body.name || '');
      if (!/^[A-Za-z0-9_\-]+\.json$/.test(nm)) return send(res, 400, { ok: false, error: '备份名不合法' });
      return store.restoreFrom(nm).then(function () {
        send(res, 200, { ok: true });
      }).catch(function (e) {
        var msg = e && e.message === 'bad name' ? '备份名不合法'
          : (e && e.code === 'ENOENT' ? '备份不存在' : '备份文件损坏，已放弃恢复');
        send(res, e && (e.code === 'ENOENT' || e.message === 'bad name') ? 404 : 400, { ok: false, error: msg });
      });
    }

    return send(res, 404, { ok: false, error: 'not found' });
  }).catch(function (e) {
    var tooBig = e && e.message === 'body too large';
    send(res, tooBig ? 413 : 400, { ok: false, error: tooBig ? '请求体过大' : (e.message === 'bad json' ? '请求体不是合法 JSON' : '请求失败') });
  });
}

function groupSlots(g) {
  var n = (g.teams || []).length;
  var cnt = g.slotCount ? Math.max(1, Math.min(26, g.slotCount)) : Math.max(1, Math.ceil(n / 4));
  var base = Math.floor(n / cnt), rest = n % cnt;
  var slots = [];
  for (var i = 0; i < cnt; i++) {
    var cap = base + (i < rest ? 1 : 0);
    for (var k = 1; k <= cap; k++) slots.push(String.fromCharCode(65 + i) + k);
  }
  return slots;
}

function drawBoard(ev, groupId) {
  var groups = (ev.groups || []).filter(function (g) { return !groupId || g.id === groupId; }).map(function (g) {
    var slots = groupSlots(g);
    var taken = {}, placed = {};
    (g.teams || []).forEach(function (t) {
      if (t.slot) { taken[t.slot] = t.name; placed[t.id] = t.slot; }
    });
    return {
      id: g.id, name: g.name, slots: slots, taken: taken, placed: placed,
      locked: !!(g.draw && g.draw.locked),
      teams: (g.teams || []).map(function (t) { return { id: t.id, name: t.name, slot: t.slot || null }; })
    };
  });
  var warn = boundaryTies(ev).filter(function (w) {
    if (!groupId) return false;
    var g0 = (ev.groups || []).filter(function (x) { return x.id === groupId; })[0];
    return g0 ? w.group.indexOf(g0.name) === 0 : false;
  });
  return { eventId: ev.id, eventName: ev.name, hasCode: !!ev.accessCode, groups: groups, warnings: warn };
}

function qualifiedList(ev, gid) {
  var out = [];
  (ev.groups || []).filter(function (g) { return !gid || g.id === gid; }).forEach(function (g) {
    var adv = g.advance || 2;
    var subs = (g.subGroups || []).length ? g.subGroups.map(function (s) { return s.id; }) : [null];
    subs.forEach(function (sg) {
      var rows = engine.standings(ev, g.id, sg);
      rows.slice(0, adv).forEach(function (r, i) {
        out.push({
          teamId: r.team.id, name: r.team.name, gid: g.id,
          gname: g.name + (sg ? ' ' + sg + ' 组' : ''), rank: i + 1
        });
      });
    });
  });
  return out;
}

function koConfigOf(ev) {
  var c = ev.koConfig || {};
  return {
    mode: c.mode === 'regroup' ? 'regroup' : 'direct',
    groupCount: Math.max(2, Math.min(8, c.groupCount || 4)),
    advance: Math.max(1, Math.min(8, c.advance || 2))
  };
}

/* 出线边界上的完全并列（同分同净胜同进球）——需要人工抽签决定 */
function boundaryTies(ev, gid) {
  var out = [];
  (ev.groups || []).filter(function (g) { return !gid || g.id === gid; }).forEach(function (g) {
    var adv = g.advance || 2;
    var subs = (g.subGroups || []).length ? g.subGroups.map(function (s) { return s.id; }) : [null];
    subs.forEach(function (sg) {
      var rows = engine.standings(ev, g.id, sg);
      if (rows.length > adv) {
        var a = rows[adv - 1], b = rows[adv];
        if (a && b && a.pts === b.pts && a.gd === b.gd && a.gf === b.gf && a.w === b.w) {
          out.push({
            group: g.name + (sg ? ' ' + sg + ' 组' : ''),
            teams: [a.team.name, b.team.name],
            hint: '同分、同净胜球、同进球数，需抽签或加赛决定谁出线'
          });
        }
      }
    });
  });
  return out;
}
function koPlan(ev, gid) {
  var list = qualifiedList(ev, gid);
  var n = list.length;
  var cfg = koConfigOf(ev);
  if (cfg.mode === 'regroup') {
    var cnt = Math.min(cfg.groupCount, Math.max(1, n));
    var per = Math.ceil(n / cnt);
    var gslots = [];
    for (var i = 0; i < cnt; i++) {
      for (var k = 1; k <= per && gslots.length < n; k++) gslots.push(String.fromCharCode(65 + i) + k);
    }
    return { list: list, slots: gslots, size: gslots.length, mode: 'regroup', cfg: cfg };
  }
  var size = 1;
  while (size < n) size *= 2;
  var slots = [];
  for (var j = 1; j <= size; j++) slots.push('K' + j);
  return { list: list, slots: slots, size: size, mode: 'direct', cfg: cfg };
}

function koBoard(ev, gid) {
  var plan = koPlan(ev, gid);
  var inGroup = {};
  plan.list.forEach(function (t) { inGroup[t.teamId] = 1; });
  var slotsMap = {};
  Object.keys(ev.koSlots || {}).forEach(function (tid) { if (inGroup[tid]) slotsMap[tid] = ev.koSlots[tid]; });
  var bySlot = {}, placed = {};
  Object.keys(slotsMap).forEach(function (tid) {
    bySlot[slotsMap[tid]] = tid;
    placed[tid] = slotsMap[tid];
  });
  var nameOf = {};
  plan.list.forEach(function (t) { nameOf[t.teamId] = t.name; });
  var taken = {};
  Object.keys(bySlot).forEach(function (s) { taken[s] = nameOf[bySlot[s]] || '?'; });
  return {
    eventId: ev.id, eventName: ev.name, hasCode: !!ev.accessCode,
    mode: plan.mode, cfg: plan.cfg, warnings: boundaryTies(ev, gid),
    groupId: gid || null,
    size: plan.size, slots: plan.slots, taken: taken, placed: placed,
    teams: plan.list.map(function (t) { return { id: t.teamId, name: t.name, gname: t.gname, rank: t.rank, slot: placed[t.teamId] || null }; })
  };
}
/* 单循环编排（圆桌法），返回 [{round, home, away}] */
function roundRobin(ids) {
  var t = ids.slice();
  if (t.length % 2) t.push(null);
  var n = t.length, half = n / 2, out = [];
  for (var r = 0; r < n - 1; r++) {
    for (var i = 0; i < half; i++) {
      var h = t[i], a = t[n - 1 - i];
      if (h && a) out.push({ round: r + 1, home: h, away: a });
    }
    t.splice(1, 0, t.pop());
  }
  return out;
}
/* 淘汰赛胜者自动进入下一轮 */

/* 生成某组的淘汰赛（或 3 队时的决赛单循环），返回生成场次 */
/* 出线名单与首轮对阵：预览与生成共用，避免各处逻辑漂移 */
function koPairsFor(ev, gid, adv, mode, avoid, ordered) {
  var g = (ev.groups || []).filter(function (x) { return x.id === gid; })[0];
  if (!g) return { list: [], pairs: [], size: 0, byes: 0, rounds: 0, kind: 'none' };
  var list = [];
  var subs = (g.subGroups || []).length ? g.subGroups.map(function (x) { return x.id; }) : [null];
  var AD = (adv === 0 || g.advance === 0) ? 0 : (adv || g.advance || 2);
  subs.forEach(function (sg) {
    var rows = engine.standings(ev, gid, sg || undefined);
    rows.slice(0, AD).forEach(function (r, i) {
      list.push({ gid: gid, tid: r.team.id, name: r.team.name, rank: i + 1, pts: r.pts, gd: r.gd, gf: r.gf });
    });
  });
  if (ordered && ordered.length >= 2) {
    list = ordered.map(function (tid) { return { gid: gid, tid: tid, name: '', rank: 1, pts: 0, gd: 0, gf: 0 }; });
  } else {
    list.sort(function (x, y) {
      if (x.rank !== y.rank) return x.rank - y.rank;
      if (y.pts !== x.pts) return y.pts - x.pts;
      if (y.gd !== x.gd) return y.gd - x.gd;
      return y.gf - x.gf;
    });
    if (mode === 'draw') {
      var firsts = list.filter(function (x) { return x.rank === 1; });
      var others = list.filter(function (x) { return x.rank !== 1; });
      [firsts, others].forEach(function (arr) {
        for (var i2 = arr.length - 1; i2 > 0; i2--) {
          var j2 = Math.floor(Math.random() * (i2 + 1));
          var t2 = arr[i2]; arr[i2] = arr[j2]; arr[j2] = t2;
        }
      });
      list = firsts.concat(others);
    }
  }
  if (list.length < 2) return { list: list, pairs: [], size: list.length, byes: 0, rounds: 0, kind: 'few' };
  if (list.length === 3 && !(ordered && ordered.length)) {
    return { list: list, pairs: [], size: 4, byes: 1, rounds: 1, kind: 'rr3' };
  }
  var n = list.length, size = 1;
  while (size < n) size *= 2;
  var byes = size - n, rounds = Math.log(size) / Math.log(2);
  var rest = list.slice(byes);
  var pairs = [];
  var lo = 0, hi = rest.length - 1;
  while (lo < hi) { pairs.push([rest[lo], rest[hi]]); lo++; hi--; }
  if (avoid) {
    for (var pi = 0; pi < pairs.length; pi++) {
      var pr = pairs[pi];
      if (!pr[0] || !pr[1]) continue;
      for (var pj = 0; pj < pairs.length; pj++) {
        if (pj === pi) continue;
        var q = pairs[pj];
        if (!q[1]) continue;
        if (q[1].rank !== pr[0].rank && q[1].rank !== q[0].rank) {
          var tmp = pr[1]; pr[1] = q[1]; q[1] = tmp; break;
        }
      }
    }
  }
  return { list: list, pairs: pairs, size: size, byes: byes, rounds: rounds, kind: 'bracket' };
}

function generateGroupKo(ev, gid, adv, mode, avoid, ordered) {
  var pk0 = koPairsFor(ev, gid, adv, mode, avoid, ordered);
  var list = pk0.list;
  if (list.length < 2) return { made: 0, teams: list.length };
  ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoKo && f.groupId === gid); });
  var made = 0, seq = 0;
  if (pk0.kind === 'rr3') {
    roundRobin(list.map(function (x) { return x.tid; })).forEach(function (m) {
      ev.fixtures.push({
        id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', koRound: 1, round: m.round,
        seq: ++seq, homeTeamId: m.home, awayTeamId: m.away,
        pitchId: '', kickoff: null, status: 'scheduled',
        homeScore: null, awayScore: null, extraHome: null, extraAway: null,
        penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
      });
      made++;
    });
    return { made: made, teams: list.length };
  }
  var rounds = pk0.rounds, pairs = pk0.pairs, size = pk0.size, byes = pk0.byes;
  pairs.forEach(function (pr) {
    ev.fixtures.push({
      id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', koRound: rounds, round: 1,
      seq: ++seq, third: false,
      homeTeamId: pr[0] ? pr[0].tid : null, awayTeamId: pr[1] ? pr[1].tid : null,
      pitchId: '', kickoff: null, status: 'scheduled',
      homeScore: null, awayScore: null, extraHome: null, extraAway: null,
      penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
    });
    made++;
  });
  for (var r = 2; r <= rounds; r++) {
    var cnt = Math.pow(2, rounds - r);
    for (var k2 = 0; k2 < cnt; k2++) {
      ev.fixtures.push({
        id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', koRound: rounds - r + 1, round: r,
        seq: ++seq, third: false,
        homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
        pitchId: '', kickoff: null, status: 'scheduled',
        homeScore: null, awayScore: null, extraHome: null, extraAway: null,
        penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
      });
      made++;
    }
  }
  var hasThird = !((ev.config && ev.config.koRules && ev.config.koRules.hasThird) === false);
  if (size >= 4 && hasThird) {
    ev.fixtures.push({
      id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', koRound: rounds, round: rounds,
      seq: ++seq, third: true,
      homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
      pitchId: '', kickoff: null, status: 'scheduled',
      homeScore: null, awayScore: null, extraHome: null, extraAway: null,
      penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true
    });
    made++;
  }
  return { made: made, teams: list.length };
}

/* 双败淘汰：生成 胜者组(WB)+败者组(LB)+总决赛(GF) 完整骨架，预置晋级/下落字段 */
function generateDoubleKo(ev, gid, adv, ordered) {
  var g = (ev.groups || []).filter(function (x) { return x.id === gid; })[0];
  if (!g) return { made: 0, err: '404' };
  var R = (ev.config && ev.config.koRules) || {};
  var pk = koPairsFor(ev, gid, adv, 'rank', R.avoidSameGroup !== false, ordered);
  if (pk.kind === 'few' || pk.kind === 'rr3' || pk.kind === 'none') return { made: 0, err: 'few' };
  var list = pk.list;
  if (list.length < 4) return { made: 0, err: 'few' };
  ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoKo && f.groupId === gid); });
  var made = 0, seq = 0;
  var size = pk.size, k = Math.log(size) / Math.log(2), W = k, L = 2 * k - 2;
  function base(br, round) {
    return { id: id('ko'), groupId: gid, subGroupId: '', stage: 'ko', bracket: br, round: round,
      seq: ++seq, third: false, homeTeamId: null, awayTeamId: null, homeLabel: '', awayLabel: '',
      pitchId: '', kickoff: null, status: 'scheduled',
      homeScore: null, awayScore: null, extraHome: null, extraAway: null,
      penHome: null, penAway: null, goals: [], abandoned: null, note: '', updatedAt: null, autoKo: true };
  }
  var wb = [null], lb = [null];
  for (var r = 1; r <= W; r++) {
    wb[r] = [];
    for (var j = 0; j < (size >> r); j++) { var f2 = base('wb', r); wb[r][j] = f2; ev.fixtures.push(f2); made++; }
  }
  for (var q = 1; q <= L; q++) {
    lb[q] = [];
    var cnt = q === 1 ? size / 4 : size >> (Math.floor(q / 2) + 1);
    for (var j2 = 0; j2 < cnt; j2++) { var f3 = base('lb', q); lb[q][j2] = f3; ev.fixtures.push(f3); made++; }
  }
  var gf1 = base('gf', 1); ev.fixtures.push(gf1); made++;
  var rest = list.slice(pk.byes);
  var lo = 0, hi = rest.length - 1;
  for (var r1 = 0; r1 < wb[1].length; r1++) {
    wb[1][r1].homeTeamId = rest[lo] ? rest[lo].tid : null;
    wb[1][r1].awayTeamId = rest[hi] ? rest[hi].tid : null;
    lo++; hi--;
  }
  for (var by = 0; by < pk.byes; by++) { if (wb[2] && wb[2][by]) wb[2][by].homeTeamId = list[by].tid; }
  for (var r2 = 1; r2 <= W; r2++) {
    var cnt2 = size >> r2;
    for (var j3 = 0; j3 < cnt2; j3++) {
      var me = wb[r2][j3];
      if (r2 < W) { var t = wb[r2 + 1][Math.floor(j3 / 2)]; me.advW = { id: t.id, pos: 'away' }; }
      else { me.advW = { id: gf1.id, pos: 'home' }; }
      if (r2 === 1) { var t2 = lb[1][Math.floor(j3 / 2)]; me.dropL = { id: t2.id, pos: (j3 % 2 === 0 ? 'home' : 'away') }; }
      else { var t3 = lb[2 * (r2 - 1)][j3]; me.dropL = { id: t3.id, pos: 'away' }; }
    }
  }
  for (var q2 = 1; q2 <= L; q2++) {
    var cnt3 = lb[q2].length;
    for (var j4 = 0; j4 < cnt3; j4++) {
      var me2 = lb[q2][j4];
      if (q2 < L) { var t4 = lb[q2 + 1][Math.floor(j4 / 2)]; me2.advW = { id: t4.id, pos: (j4 % 2 === 0 ? 'home' : 'away') }; }
      else { me2.advW = { id: gf1.id, pos: 'away' }; }
    }
  }
  addAudit(ev, 'fixture', '双败淘汰', '-', '生成 ' + made + ' 场');
  return { made: made, teams: list.length };
}

/* 双败推进：胜者按 advW、败者按 dropL 填位；总决赛 LB 方获胜则加赛 */
function advanceDouble(ev, f) {
  var w = engine.winnerOf(f, ev.config);
  if (!w) return;
  var tid = w === 'home' ? f.homeTeamId : f.awayTeamId;
  var lid = w === 'home' ? f.awayTeamId : f.homeTeamId;
  function fill(ref, who) {
    if (!ref) return;
    var t = (ev.fixtures || []).filter(function (x) { return x.id === ref.id; })[0];
    if (!t) return;
    if (ref.pos === 'home') t.homeTeamId = who; else t.awayTeamId = who;
  }
  fill(f.advW, tid);
  fill(f.dropL, lid);
}

/* 小组赛全部完赛后，自动生成该组淘汰赛（仅"按排名"模式） */
function autoKoForGroup(ev, gid) {
  return 0; /* 淘汰赛改为手动生成：抽签页按当前落位方式点击生成，保证生成前可确认赛制 */
  var g = (ev.groups || []).filter(function (x) { return x.id === gid; })[0];
  if (!g) return 0;
  if ((ev.config && ev.config.format) === 'swiss') return 0;
  var gf = (ev.fixtures || []).filter(function (f) { return f.groupId === gid && (f.stage === 'group' || f.stage === 'r2'); });
  if (!gf.length || gf.some(function (f) { return f.status !== 'finished'; })) return 0;
  if ((ev.fixtures || []).some(function (f) { return f.autoKo && f.groupId === gid; })) return 0;
  var R = (ev.config && ev.config.koRules) || {};
  if ((R.mode || 'rank') === 'draw') return 0;
  if ((g.advance || 0) === 0) return 0; /* 纯循环：不出线，不生成淘汰赛 */
  if ((R.mode || 'rank') === 'double') return generateDoubleKo(ev, gid, g.advance, null, false).made;
  return generateGroupKo(ev, gid, g.advance, 'rank', R.avoidSameGroup !== false).made;
}

function advanceKoWinner(ev, f) {
  if (!f || f.stage !== 'ko') return;
  if (f.bracket === 'wb' || f.bracket === 'lb' || f.bracket === 'gf') return advanceDouble(ev, f);
  var koFixtures = (ev.fixtures || []).filter(function (x) { return x.stage === 'ko' && !x.third && x.groupId === f.groupId; });
  var roundMatches = koFixtures.filter(function (x) { return x.round === f.round; })
    .sort(function (a, b) { return a.seq - b.seq; });
  var idx = roundMatches.indexOf(f);
  if (idx < 0) return;
  var nextRound = koFixtures.filter(function (x) { return x.round === f.round + 1; })
    .sort(function (a, b) { return a.seq - b.seq; });
  if (!nextRound.length) return;
  var target = nextRound[Math.floor(idx / 2)];
  if (!target) return;
  var w = engine.winnerOf(f, ev.config);
  if (!w) return;
  var tid = w === 'home' ? f.homeTeamId : f.awayTeamId;
  if (!tid) return;
  if (idx % 2 === 0) target.homeTeamId = tid; else target.awayTeamId = tid;

  // 三四名：半决赛的负方
  var third = (ev.fixtures || []).filter(function (x) { return x.stage === 'ko' && x.third && x.groupId === f.groupId; })[0];
  if (third) {
    var roundsAll = (ev.fixtures || []).filter(function (x) { return x.stage === 'ko' && !x.third && x.groupId === f.groupId; });
    var semiRound = third.round - 1;
    var semis = roundsAll.filter(function (x) { return x.round === semiRound; })
      .sort(function (a, b) { return a.seq - b.seq; });
    if (semis.length === 2 && semis.every(function (x) { return x.status === 'finished' && engine.winnerOf(x, ev.config); })) {
      var l1 = engine.winnerOf(semis[0], ev.config) === 'home' ? semis[0].awayTeamId : semis[0].homeTeamId;
      var l2 = engine.winnerOf(semis[1], ev.config) === 'home' ? semis[1].awayTeamId : semis[1].homeTeamId;
      third.homeTeamId = l1 || null;
      third.awayTeamId = l2 || null;
    }
  }
}
/* 瑞士轮：按当前排名贪心配对，避开重复对手；贪心死路时打乱重试（尽量不重复） */
function swissPair(ev, g, roundNo) {
  var rows = engine.standings(ev, g.id, undefined);
  var order = rows.map(function (r) { return r.team.id; });
  (g.teams || []).forEach(function (t) { if (order.indexOf(t.id) < 0) order.push(t.id); });
  var playedBase = {};
  (ev.fixtures || []).forEach(function (f) {
    if (f.stage !== 'swiss') return;
    var a = f.homeTeamId, b = f.awayTeamId;
    if (!a || !b) return;
    playedBase[a + '|' + b] = 1; playedBase[b + '|' + a] = 1;
  });
  function greedy(order2) {
    var played = Object.assign({}, playedBase);
    var rest = order2.slice();
    var pairs = [], dup = 0;
    while (rest.length > 1) {
      var x = rest.shift();
      var pick = -1;
      for (var i = 0; i < rest.length; i++) {
        if (!played[x + '|' + rest[i]]) { pick = i; break; }
      }
      if (pick < 0) { pick = 0; dup++; }
      var y = rest.splice(pick, 1)[0];
      pairs.push([x, y]);
      played[x + '|' + y] = 1; played[y + '|' + x] = 1;
    }
    return { pairs: pairs, dup: dup };
  }
  var best = greedy(order);
  if (best.dup > 0) {
    /* 贪心死路：打乱排名顺序重试，取重复最少的一次 */
    var bestOrder = order;
    for (var att = 0; att < 40 && best.dup > 0; att++) {
      var o2 = order.slice();
      for (var si = o2.length - 1; si > 0; si--) {
        var sj = Math.floor(Math.random() * (si + 1));
        var st = o2[si]; o2[si] = o2[sj]; o2[sj] = st;
      }
      var cand = greedy(o2);
      if (cand.dup < best.dup) { best = cand; bestOrder = o2; }
    }
  }
  return best.pairs;
}

/* 生成某组的小组赛程（按小组单循环），返回生成场次 */
function generateGroupFixtures(ev, groupId) {
  ev.fixtures = (ev.fixtures || []).filter(function (f) { return !(f.autoGroup && (!groupId || f.groupId === groupId)); });
  var targets = (ev.groups || []).filter(function (g) { return !groupId || g.id === groupId; });
  var made = 0, noSlot = 0;
  targets.forEach(function (g) {
    var subs = (g.subGroups || []).length ? g.subGroups.map(function (s) { return s.id; }) : [''];
    subs.forEach(function (sg) {
      var teams = (g.teams || []).filter(function (t) {
        if (!sg) return true;
        return t.subGroupId === sg || (t.slot && String(t.slot).charAt(0) === sg);
      });
      if (teams.length < 2) return;
      var fmt = (ev.config && ev.config.format) || 'single';
      var pairs = roundRobin(teams.map(function (t) { return t.id; }));
      if (fmt === 'double') {
        pairs = pairs.concat(pairs.map(function (m) {
          return { round: m.round + Math.max.apply(null, pairs.map(function (x) { return x.round; })), home: m.away, away: m.home };
        }));
      }
      pairs.forEach(function (m) {
        ev.fixtures.push({
          id: id('m'), groupId: g.id, subGroupId: sg, stage: 'group', round: m.round,
          seq: made + 1, homeTeamId: m.home, awayTeamId: m.away,
          pitchId: '', kickoff: null, status: 'scheduled',
          homeScore: null, awayScore: null,
          extraHome: null, extraAway: null, penHome: null, penAway: null,
          goals: [], abandoned: null, note: '', updatedAt: null, autoGroup: true
        });
        made++;
      });
    });
    (g.teams || []).forEach(function (t) { if (!t.subGroupId) noSlot++; });
  });
  return { made: made, noSlot: noSlot };
}
function defaultConfig() {
  return {
    points: { win: 3, draw: 1, loss: 0 },
    /* 国际足联口径：积分相同 → 净胜球 → 进球数 → 胜负关系 */
    tieBreakers: ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'],
    abandonScore: { winner: 3, loser: 0 },
    columns: { played: 1, win: 1, draw: 1, loss: 1, gf: 1, ga: 1, gd: 1, points: 1 },
    show: { pitch: 1, kickoff: 1, coach: 0, liveBadge: 1, roundName: 1, goals: 1, tieRank: 1 },
    extraTime: { enabled: true, minutes: 10, countInStandings: true },
    penalty: { enabled: true, countInStandings: true },
    stages: [
      { id: 'group', name: '小组赛', allowExtra: false, allowPen: false },
      { id: 'r2', name: '第二轮小组', allowExtra: false, allowPen: false },
      { id: 'qf', name: '8 强', allowExtra: true, allowPen: true },
      { id: 'sf', name: '半决赛', allowExtra: true, allowPen: true },
      { id: 'final', name: '决赛', allowExtra: true, allowPen: true }
    ],
    labels: { footer: '', roundPrefix: '第', roundSuffix: '轮', watermark: '' },
    theme: 'cyan', refreshSec: 30, maxScore: 99,
    view: { groupStageBy: 'round' },          /* round=按轮次 / group=按小组 */
    koRules: { mode: 'rank', avoidSameGroup: true, seedOrder: 'firsts' },
    showKoLabels: true
  };
}

function handler(req, res) {
  try {
    var p = main(req, res);
    if (p && p.catch) p.catch(function (e) {
      if (res.headersSent) { try { res.end(); } catch (x) { } return; }
      try { console.error('[league] 外层异常:', e); } catch (x) { }
      send(res, 500, { ok: false, error: '服务器内部错误' });
    });
    return p;
  } catch (e) {
    if (res.headersSent) { try { res.end(); } catch (x) { } return; }
    try { console.error('[league] 同步异常:', e); } catch (x) { }
    send(res, 500, { ok: false, error: '服务器内部错误' });
  }
}

module.exports = handler;
module.exports.defaultConfig = defaultConfig;































