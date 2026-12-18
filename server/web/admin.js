/* 管理端原型逻辑 */
(function () {
  var EVENTS = [];
  var state = { page: 'events', evId: null, gid: null, logged: false, drawEvId: null, drawGid: null, drawManual: false };
  var app = document.getElementById('app');
  var $ = function (s) { return document.querySelector(s); };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var tt;
  function toast(m) {
    var t = $('#toast'); t.textContent = m; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('on'); }, 2000);
  }
  function getEv(id) { return EVENTS.filter(function (e) { return e.id === id; })[0]; }
  function openDlg(html) { $('#dlgBody').innerHTML = html; $('#dlgMask').classList.add('on'); }
  function closeDlg() { $('#dlgMask').classList.remove('on'); }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-close]') : null;
    if (t) closeDlg();
  });
  $('#dlgMask').onclick = function (e) { if (e.target === this) closeDlg(); };

  /* ================= 登录 ================= */
  $('#loginForm').onsubmit = function (e) {
    e.preventDefault();
    var v = $('#pwd').value;
    if (!v) { toast('请输入密码'); return; }
    API.login(v).then(function (j) {
      if (!j || !j.ok) { toast((j && j.error) || '登录失败'); return; }
      state.logged = true;
      $('#loginMask').classList.remove('on');
      toast('登录成功');
      loadEvents();
    });
  };
  function loadEvents() {
    return API.adminList().then(function (j) {
      if (!j || !j.ok) return;
      return Promise.all(j.events.map(function (e) { return API.adminEvent(e.id); })).then(function (list) {
        EVENTS = list.filter(Boolean).map(function (e) { if (typeof MOCK !== 'undefined' && MOCK.applyDraft) MOCK.applyDraft(e); return e; });
        if (typeof MOCK !== 'undefined') MOCK.events = EVENTS;
        EVENTS.forEach(function (e) { markSaved(e); });
        if (EVENTS.length && !state.evId) state.evId = EVENTS[0].id;
        setSaveState('已加载', 'ok');
        render();
      });
    });
  }
  $('#btnLogout').onclick = function () {
    state.logged = false;
    $('#loginMask').classList.add('on');
    $('#pwd').value = '';
  };

  /* ================= 导航 ================= */
  document.getElementById('nav').onclick = function (e) {
    var a = e.target.closest('a[data-p]');
    if (!a) return;
    state.page = a.dataset.p;
    Array.prototype.forEach.call(this.querySelectorAll('a'), function (x) { x.classList.toggle('on', x === a); });
    render();
  };

  /* ================= 渲染入口 ================= */
  function render() {
    if (!state.logged) { app.innerHTML = '<div class="empty">请先登录</div>'; return; }
    if (state.page === 'events') renderEvents();
    else if (state.page === 'draw') renderDraw();
    else if (state.page === 'quick') renderQuick();
    else if (state.page === 'config') renderConfig();
    else if (state.page === 'audit') renderAudit();
    else if (state.page === 'backup') renderBackup();
  }

  /* ================= 赛事列表 ================= */
  function renderEvents() {
    $('#subLine').textContent = '共 ' + EVENTS.length + ' 届赛事 · 草稿仅管理员可见';
    var h = '<div class="panel"><div class="panel-h"><h2>赛事</h2><div class="sp"></div>' +
      '<button class="btn primary" id="btnNew">＋ 新建赛事</button></div>' +
      '<div class="ev-grid">';
    EVENTS.forEach(function (ev) {
      var st = ev.status === 'draft' ? '<span class="badge wait">草稿</span>'
        : ev.status === 'finished' ? '<span class="badge done">已结束</span>'
          : '<span class="badge live">进行中</span>';
      h += '<div class="ev-card">' +
        '<div class="st">' + st + '</div>' +
        '<h3>' + esc(ev.name) + '</h3>' +
        '<div class="m"><span>' + esc(ev.startDate) + ' ~ ' + esc(ev.endDate) + '</span>' +
        '<span>' + ev.groups.length + ' 组 / ' + ev.fixtures.length + ' 场</span>' +
        (ev.accessCode ? '<span>口令：' + esc(ev.accessCode) + '</span>' : '<span>无口令</span>') +
        '</div>' +
        '<div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap">' +
        '<button class="btn sm" data-act="edit" data-id="' + ev.id + '">管理</button>' +
        '<button class="btn sm" data-act="import" data-id="' + ev.id + '">导入队伍</button>' +
        '<button class="btn sm ghost" data-act="draw" data-id="' + ev.id + '">抽签</button>' +
        '<button class="btn sm ghost" data-act="pub" data-id="' + ev.id + '">' +
        (ev.status === 'draft' ? '上线' : '下线') + '</button>' +
        '<button class="btn sm ' + ((ev.dirty || !ev.publishedAt) ? 'primary' : 'ghost') + '" data-act="publish" data-id="' + ev.id + '">' +
        ((ev.dirty || !ev.publishedAt) ? '发布修改 ●' : '已发布') + '</button>' +
        '<button class="btn sm ghost" data-act="copy" data-id="' + ev.id + '">复制队伍</button>' +
        '<button class="btn sm danger" data-act="del" data-id="' + ev.id + '">删除</button>' +
        '</div></div>';
    });
    h += '</div></div>';
    app.innerHTML = h;
    $('#btnNew').onclick = openWizard;
    app.onclick = function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b) return;
      var id = b.dataset.id, ev = getEv(id);
      if (b.dataset.act === 'edit') { state.evId = id; state.page = 'quick'; syncNav(); render(); }
      if (b.dataset.act === 'pub') {
        ev.status = ev.status === 'draft' ? 'ongoing' : 'draft';
        toast(ev.status === 'draft' ? '已转为草稿（观众端隐藏）' : '已发布，老师现在能看到了');
        renderEvents();
      }
      if (b.dataset.act === 'publish') {
        API.publish(id).then(function (r) {
          if (r && r.ok) { toast('已发布到观众端'); loadEvents(); }
          else { toast((r && r.error) || '发布失败'); }
        });
      }
      if (b.dataset.act === 'copy') openCopy(id);
      if (b.dataset.act === 'import') openImport(id);
      if (b.dataset.act === 'draw') { state.drawEvId = id; state.drawGid = null; state.drawManual = false; state.page = 'draw'; syncNav(); render(); }
      if (b.dataset.act === 'del') {
        openDlg('<h3>删除赛事？</h3><p>「' + esc(ev.name) + '」删除后不可恢复（正式版会先自动备份并二次确认）。</p>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" data-close>取消</button>' +
          '<button class="btn danger" id="delYes">确认删除</button></div>');
        $('#delYes').onclick = function () {
          EVENTS = EVENTS.filter(function (x) { return x.id !== id; });
          if (typeof MOCK !== 'undefined') MOCK.events = EVENTS;
          closeDlg(); toast('已删除'); renderEvents();
        };
      }
    };
  }

  function syncNav() {
    Array.prototype.forEach.call($('#nav').querySelectorAll('a'), function (a) {
      a.classList.toggle('on', a.dataset.p === state.page);
    });
  }

  /* 复制往届队伍 */
  function openCopy(targetId) {
    var tgt = getEv(targetId);
    var others = EVENTS.filter(function (e) { return e.id !== targetId; });
    var opt = others.map(function (e) { return '<option value="' + e.id + '">' + esc(e.name) + '</option>'; }).join('');
    openDlg('<h3>复制队伍到「' + esc(tgt.name) + '」</h3>' +
      '<p>从往届复制组别与队伍（比分和赛程可选是否一并复制）。</p>' +
      '<label class="fld"><span>源赛事</span><select id="cpSrc">' + opt + '</select></label>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:14px">' +
      '<input type="checkbox" id="cpFix" style="width:auto"> 同时复制赛程（比分清零）</label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button class="btn ghost" data-close>取消</button>' +
      '<button class="btn primary" id="cpGo">复制</button></div>');
    $('#cpGo').onclick = function () {
      var src = getEv($('#cpSrc').value);
      var gMap = {}, tMap = {};
      tgt.groups = JSON.parse(JSON.stringify(src.groups));
      tgt.groups.forEach(function (g, gi) {
        var oldG = g.id;
        g.id = 'g-' + gi;
        gMap[oldG] = g.id;
        g.teams.forEach(function (t, ti) {
          var oldT = t.id;
          t.id = 't-' + gi + '-' + ti;
          t.subGroupId = '';
          tMap[oldT] = t.id;
        });
        g.subGroups = [];
        g.draw = { locked: false };
      });
      var fixCount = 0;
      if ($('#cpFix').checked) {
        tgt.fixtures = JSON.parse(JSON.stringify(src.fixtures)).map(function (f) {
          f.id = 'm-' + Date.now().toString(36) + '-' + (fixCount++);
          f.groupId = gMap[f.groupId];
          f.homeTeamId = tMap[f.homeTeamId];
          f.awayTeamId = tMap[f.awayTeamId];
          f.status = 'scheduled';
          f.homeScore = null; f.awayScore = null;
          f.extraHome = null; f.extraAway = null;
          f.penHome = null; f.penAway = null;
          f.goals = []; f.note = ''; f.updatedAt = null;
          f.kickoff = null;
          return f;
        }).filter(function (f) { return f.groupId && f.homeTeamId && f.awayTeamId; });
      } else {
        tgt.fixtures = [];
      }
      closeDlg();
      toast('已复制 ' + src.groups.length + ' 个组 / ' + tgt.fixtures.length + ' 场赛程');
      renderEvents();
    };
  }

  /* ================= 建赛向导 ================= */
  var wiz = null;
  var STEP_NAMES = ['基本信息', '年龄组', '队伍', '场地与赛程'];

  function openWizard() {
    wiz = {
      step: 1,
      ev: {
        name: '2026 校内足球赛', startDate: '2026-12-01', endDate: '2026-12-03',
        venue: '学校操场', accessCode: '2026'
      },
      groups: [{ name: 'U8 组', teams: [] }, { name: 'U10 组', teams: [] }],
      pitches: [{ name: '1号场' }, { name: '2号场' }],
      fixtures: [],
      drawDone: false
    };
    $('#wizMask').classList.add('on');
    wizRender();
  }
  $('#wizClose').onclick = function () { $('#wizMask').classList.remove('on'); };

  function wizRender() {
    var s = document.getElementById('wizSteps');
    s.innerHTML = STEP_NAMES.map(function (n, i) {
      var k = i + 1;
      var cls = wiz.step === k ? 'on' : (wiz.step > k ? 'done' : '');
      return '<div class="step ' + cls + '">' + k + '. ' + n + '</div>';
    }).join('');
    document.getElementById('wizPrev').disabled = (wiz.step === 1);
    document.getElementById('wizNext').textContent = wiz.step === 4 ? '完成并保存为草稿' : '下一步';
    var b = document.getElementById('wizBody');
    if (wiz.step === 1) b.innerHTML = wizStep1();
    if (wiz.step === 2) b.innerHTML = wizStep2();
    if (wiz.step === 3) b.innerHTML = wizStep3();
    if (wiz.step === 4) b.innerHTML = wizStep5();
    if (wiz.step === 5) b.innerHTML = wizStep5();
    wizBind();
  }

  function wizStep1() {
    var e = wiz.ev;
    return '<label class="fld"><span>赛事名称</span><input id="w-name" value="' + esc(e.name) + '"></label>' +
      '<div class="grid2"><label class="fld"><span>开始日期</span><input type="date" id="w-sd" value="' + e.startDate + '"></label>' +
      '<label class="fld"><span>结束日期</span><input type="date" id="w-ed" value="' + e.endDate + '"></label></div>' +
      '<div class="grid2"><label class="fld"><span>地点</span><input id="w-venue" value="' + esc(e.venue) + '"></label>' +
      '<label class="fld"><span>访问口令（留空=不需要）</span><input id="w-code" value="' + esc(e.accessCode) + '"></label></div>';
  }
  function wizStep2() {
    var h = '<p class="hint" style="margin:0 0 12px">组名自己填，数量随意。比赛按组各自算积分榜。</p>';
    wiz.groups.forEach(function (g, i) {
      h += '<div style="display:flex;gap:8px;margin-bottom:8px;align-items:center">' +
        '<input data-gi="' + i + '" class="wg-name" value="' + esc(g.name) + '">' +
        '<span class="hint" style="white-space:nowrap">' + g.teams.length + ' 队</span>' +
        '<button class="btn sm danger" data-delg="' + i + '">删</button></div>';
    });
    h += '<button class="btn sm" id="addGroup">＋ 增加一个组</button>';
    h += '<div class="panel" style="margin-top:12px;background:rgba(34,211,238,.05)">' +
      '<div class="panel-h"><h2 style="font-size:13px">批量导入组别</h2></div>' +
      '<textarea id="bulkGroups" rows="3" placeholder="U8 组&#10;U10 组&#10;U12 组, U14 组"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:8px;align-items:center">' +
      '<button class="btn sm" id="bulkGroupBtn">导入组别</button>' +
      '<span class="hint">每行一个，或用逗号分隔；重名自动跳过</span></div></div>';
    return h;
  }
  function wizStep3() {
    var h = '<p class="hint" style="margin:0 0 10px">每行一个队名；也可以从 Excel 复制“组别,队名”两列粘贴到下面批量导入。</p>';
    wiz.groups.forEach(function (g, i) {
      h += '<div style="margin-bottom:14px"><div style="font-size:13px;color:var(--cyan);margin-bottom:6px">' + esc(g.name) +
        ' <span class="hint">（' + g.teams.length + ' 队）</span></div>' +
        '<textarea class="wg-text" data-gi="' + i + '" rows="3" placeholder="雷霆少年&#10;蓝鲸&#10;小火箭">' +
        esc(g.teams.join('\n')) + '</textarea></div>';
    });
    h += '<div class="panel" style="margin-top:6px;background:rgba(34,211,238,.05)">' +
      '<div class="panel-h"><h2 style="font-size:13px">批量导入</h2></div>' +
      '<textarea id="bulkText" rows="3" placeholder="U8 组,雷霆少年&#10;U8 组,蓝鲸&#10;U10 组,猛虎"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:8px"><button class="btn sm" id="bulkParse">解析导入</button>' +
      '<span class="hint" id="bulkTip">支持逗号/制表符分隔</span></div></div>';
    return h;
  }
  function wizStep5() {
    var totalMatches = 0;
    wiz.groups.forEach(function (g) {
      if (!g.drawRes) { var n = g.teams.length; totalMatches += n * (n - 1) / 2; return; }
      g.drawRes.forEach(function (sg) { var n = sg.teams.length; totalMatches += n * (n - 1) / 2; });
    });
    var h = '<p class="hint" style="margin:0 0 10px">先定场地，再一键生成对阵；生成后每场的时间和场地都能单独改。</p>';
    h += '<div class="panel" style="margin-top:0"><div class="panel-h"><h2 style="font-size:13px">场地</h2></div>';
    wiz.pitches.forEach(function (p, i) {
      h += '<div style="display:flex;gap:8px;margin-bottom:8px"><input class="wp-name" data-pi="' + i + '" value="' + esc(p.name) + '">' +
        '<button class="btn sm danger" data-delp="' + i + '">删</button></div>';
    });
    h += '<button class="btn sm" id="addPitch">＋ 增加场地</button></div>';
    h += '<div class="panel"><div class="panel-h"><h2 style="font-size:13px">赛程</h2><div class="sp"></div>' +
      '<button class="btn sm primary" id="genFix">一键生成小组单循环</button></div>' +
      '<div class="kv"><span class="k">预计场次</span><span>' + (wiz.fixtures && wiz.fixtures.length ? wiz.fixtures.length : totalMatches) + ' 场</span></div>' +
      '<div class="kv"><span class="k">比赛形式</span><span>逐轮循环，时间为空时先不排时段</span></div>' +
      ((wiz.fixtures && wiz.fixtures.length) ? '<div class="hint" style="margin-top:8px">✓ 已生成 ' + wiz.fixtures.length + ' 场对阵，可在速录台里改时间和场地</div>' : '') +
      '</div>';
    return h;
  }

  function wizBind() {
    var body = document.getElementById('wizBody');
    if (wiz.step === 1) {
      var bind = function (id, key, num) {
        var el = document.getElementById(id);
        if (!el) return;
        el.oninput = function () { wiz.ev[key] = el.value; };
      };
      bind('w-name', 'name'); bind('w-sd', 'startDate'); bind('w-ed', 'endDate');
      bind('w-venue', 'venue'); bind('w-code', 'accessCode');
    }
    if (wiz.step === 2) {
      Array.prototype.forEach.call(body.querySelectorAll('.wg-name'), function (el) {
        el.oninput = function () { wiz.groups[+el.dataset.gi].name = el.value; };
      });
      Array.prototype.forEach.call(body.querySelectorAll('[data-delg]'), function (b) {
        b.onclick = function () { wiz.groups.splice(+b.dataset.delg, 1); wizRender(); };
      });
      var add = document.getElementById('addGroup');
      if (add) add.onclick = function () { wiz.groups.push({ name: '新组别', teams: [] }); wizRender(); };
      var bg = document.getElementById('bulkGroupBtn');
      if (bg) bg.onclick = function () {
        var raw = (document.getElementById('bulkGroups') || {}).value || '';
        var names = raw.split(/[\n,，、;；\t]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        var added = 0;
        names.forEach(function (nm) {
          if (wiz.groups.some(function (g) { return g.name === nm; })) return;
          wiz.groups.push({ name: nm, teams: [] });
          added++;
        });
        wizRender();
        toast(added ? ('已导入 ' + added + ' 个组别') : '没有新增（重名已跳过）');
      };
    }
    if (wiz.step === 3) {
      Array.prototype.forEach.call(body.querySelectorAll('.wg-text'), function (el) {
        el.oninput = function () {
          wiz.groups[+el.dataset.gi].teams = el.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        };
      });
      var bp = document.getElementById('bulkParse');
      if (bp) bp.onclick = function () {
        var raw = document.getElementById('bulkText').value || '';
        var lines = raw.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        var added = 0;
        lines.forEach(function (ln) {
          var parts = ln.split(/[,，\t]/).map(function (s) { return s.trim(); }).filter(Boolean);
          var gname = parts[0], tname = parts[1], roster = parts[2] || '';
          if (!tname) { gname = wiz.groups[0].name; tname = parts[0]; roster = parts[1] || ''; }
          var g = wiz.groups.filter(function (x) { return x.name === gname; })[0];
          if (!g) { g = { name: gname, teams: [], rosters: {} }; wiz.groups.push(g); }
          if (g.teams.indexOf(tname) < 0) { g.teams.push(tname); added++; }
          if (roster) { g.rosters = g.rosters || {}; g.rosters[tname] = roster; }
        });
        wizRender();
        toast('已导入 ' + added + ' 支队伍');
      };
    }
    if (wiz.step === 4) {
      Array.prototype.forEach.call(body.querySelectorAll('.wp-name'), function (el) {
        el.oninput = function () { wiz.pitches[+el.dataset.pi].name = el.value; };
      });
      Array.prototype.forEach.call(body.querySelectorAll('[data-delp]'), function (b) {
        b.onclick = function () { wiz.pitches.splice(+b.dataset.delp, 1); wizRender(); };
      });
      var ap = document.getElementById('addPitch');
      if (ap) ap.onclick = function () { wiz.pitches.push({ name: '新场地' }); wizRender(); };
      var gf = document.getElementById('genFix');
      if (gf) gf.onclick = function () {
        wiz.fixtures = [];
        wiz.groups.forEach(function (g) {
          var sets = (g.drawRes && g.drawRes.length) ? g.drawRes.map(function (s) { return s.teams; }) : [g.teams];
          sets.forEach(function (teams) {
            if (!teams || teams.length < 2) return;
            roundRobin(teams).forEach(function (m) {
              wiz.fixtures.push({ group: g.name, round: m.round, home: m.home, away: m.away });
            });
          });
        });
        wizRender();
        toast('已生成 ' + wiz.fixtures.length + ' 场对阵');
      };
    }
  }

  /* 解析名单字符串："10张三,7李四" → [{no,name}] */
  function parseRoster(str) {
    if (!str) return [];
    var out = [];
    String(str).split(/[,，;；\/\s]+/).filter(Boolean).forEach(function (seg) {
      var m = seg.match(/^#?(\d{1,2})?(.+)$/);
      if (!m) return;
      var name = (m[2] || '').trim();
      if (!name) return;
      out.push({ no: m[1] || '', name: name });
    });
    return out;
  }


  /* 单循环编排（圆桌法）：多出的一队轮空 */
  function roundRobin(list) {
    var t = list.slice();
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

  document.getElementById('wizPrev').onclick = function () { if (wiz.step > 1) { wiz.step--; wizRender(); } };
  document.getElementById('wizNext').onclick = function () {
    if (wiz.step < 4) { wiz.step++; wizRender(); return; }
    // 完成
    var ev = {
      id: 'e-new-' + Date.now(), name: wiz.ev.name, status: 'draft',
      startDate: wiz.ev.startDate, endDate: wiz.ev.endDate, venue: wiz.ev.venue, note: '',
      accessCode: wiz.ev.accessCode,
      config: JSON.parse(JSON.stringify((EVENTS[0] && EVENTS[0].config) || (window.MOCK && MOCK.events && MOCK.events[0] && MOCK.events[0].config) || {
        points: { win: 3, draw: 1, loss: 0 },
        tieBreakers: ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'],
        abandonScore: { winner: 3, loser: 0 },
        columns: { played: 1, win: 1, draw: 1, loss: 1, gf: 1, ga: 1, gd: 1, points: 1 },
        show: { pitch: 1, kickoff: 1, coach: 0, liveBadge: 1, roundName: 1, goals: 1, tieRank: 1 },
        extraTime: { enabled: true, minutes: 10, countInStandings: false },
        penalty: { enabled: true, countInStandings: true },
        labels: { footer: '', roundPrefix: '第', roundSuffix: '轮', watermark: '' },
        theme: 'cyan', refreshSec: 30, maxScore: 99
      })),
      pitches: wiz.pitches.map(function (p, i) { return { id: 'p' + (i + 1), name: p.name, order: i + 1 }; }),
      groups: [], fixtures: [], audit: []
    };
    var nameToId = {};
    wiz.groups.forEach(function (g, gi) {
      var gid = 'g-' + gi;
      var teams = [];
      if (g.drawRes) {
        g.drawRes.forEach(function (sg) {
          sg.teams.forEach(function (t, ti) {
            var nm = (typeof t === 'string') ? t : (t.name || '');
            teams.push({ id: 't-' + gi + '-' + teams.length, name: nm, short: nm.slice(0, 2), subGroupId: sg.id, seedRank: 0, order: teams.length + 1, color: '#22d3ee', players: parseRoster((g.rosters || {})[nm]) });
          });
        });
      } else {
        g.teams.forEach(function (t, ti) {
          teams.push({ id: 't-' + gi + '-' + ti, name: t, short: t.slice(0, 2), subGroupId: '', seedRank: 0, order: ti + 1, color: '#22d3ee', players: parseRoster((g.rosters || {})[t]) });
        });
      }
      teams.forEach(function (t) { nameToId[g.name + '|' + t.name] = { gid: gid, tid: t.id, sg: t.subGroupId || '' }; });
      var subIds = [];
      teams.forEach(function (t) { if (t.subGroupId && subIds.indexOf(t.subGroupId) < 0) subIds.push(t.subGroupId); });
      ev.groups.push({
        id: gid, name: g.name, order: gi + 1,
        subGroups: subIds.map(function (s) { return { id: s, name: s + ' 组' }; }),
        draw: { locked: !!g.locked, at: new Date().toISOString(), seed: Date.now() % 100000 },
        teams: teams
      });
    });
    var mseq = 0;
    (wiz.fixtures || []).forEach(function (m) {
      var H = nameToId[m.group + '|' + m.home], A = nameToId[m.group + '|' + m.away];
      if (!H || !A) return;
      ev.fixtures.push({
        id: 'm-' + Date.now().toString(36) + '-' + (mseq++),
        groupId: H.gid, subGroupId: H.sg, stage: 'group',
        round: m.round, seq: mseq,
        homeTeamId: H.tid, awayTeamId: A.tid,
        pitchId: '', kickoff: null,
        status: 'scheduled', homeScore: null, awayScore: null,
        extraHome: null, extraAway: null, penHome: null, penAway: null,
        goals: [], abandoned: null, note: '', updatedAt: null
      });
    });
    EVENTS.unshift(ev);
    if (typeof MOCK !== 'undefined') MOCK.events = EVENTS;
    state.evId = ev.id;
    $('#wizMask').classList.remove('on');
    toast('已保存为草稿，发布后老师可见');
    state.page = 'events'; syncNav(); renderEvents();
  };

  /* ================= 抽签（独立页） ================= */
  function renderDraw() {
    var ev = getEv(state.drawEvId) || EVENTS[0];
    if (!ev) { app.innerHTML = '<div class="empty">还没有赛事</div>'; return; }
    state.drawEvId = ev.id;
    if (!state.drawGid || !ev.groups.some(function (x) { return x.id === state.drawGid; })) {
      state.drawGid = ev.groups.length ? ev.groups[0].id : null;
    }
    var g = ev.groups.filter(function (x) { return x.id === state.drawGid; })[0];
    $('#subLine').textContent = '抽签 · ' + ev.name;

    var h = '<div class="ev-title-bar">抽签 <b>' + esc(ev.name) + '</b></div>';

    h += '<div class="panel"><div class="panel-h"><h2>小组抽签</h2><div class="sp"></div>' +
      (EVENTS.length > 1 ? '<select id="dEv" style="width:auto">' + EVENTS.map(function (e) {
        return '<option value="' + e.id + '"' + (e.id === ev.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
      }).join('') + '</select>' : '') + '</div>';
    h += '<div class="chips" style="padding:2px 0 10px">';
    ev.groups.forEach(function (gg) {
      h += '<div class="chip' + (g && gg.id === g.id ? ' on' : '') + '" data-dg="' + gg.id + '">' +
        esc(gg.name) + ' · ' + gg.teams.length + ' 队</div>';
    });
    h += '</div>';
    if (!g) {
      h += '<div class="empty">该赛事还没有年龄组</div></div>';
      app.innerHTML = h;
      bindDrawSimple();
      return;
    }

    var n = g.teams.length;
    var cnt = Math.max(1, Math.ceil(n / 4));
    var locked = !!(g.draw && g.draw.locked);
    var placed = g.teams.filter(function (t) { return !!t.slot; }).length;

    h += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<span class="hint">' + n + ' 队 · 已分 ' + placed + ' 队 · 建议 ' + cnt + ' 组</span>' +
      (locked ? '<span class="badge done">已锁定</span>' : '<span class="badge wait">未锁定</span>') + '</div>';

    if (!n) {
      h += '<div class="empty">该组还没有队伍，先去「赛事 → 导入队伍」</div></div>';
      app.innerHTML = h; bindDrawSimple(); return;
    }

    h += '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn primary" id="dRand"' + (locked ? ' disabled' : '') + '>随机抽签</button>' +
      '<button class="btn" id="dManual"' + (locked ? ' disabled' : '') + '>手工分组</button>' +
      '<button class="btn" id="dFill"' + (locked ? ' disabled' : '') + '>补齐未抽</button>' +
      '<button class="btn ghost" id="dClear"' + (locked ? ' disabled' : '') + '>清空</button>' +
      '<button class="btn ' + (locked ? 'ghost' : 'primary') + '" id="dLock">' + (locked ? '解锁' : '锁定分组并生成赛程') + '</button></div>';

    if (state.drawManual && !locked) {
      h += '<div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px">';
      g.teams.forEach(function (t) {
        h += '<label style="display:flex;gap:6px;align-items:center;font-size:13px;min-width:44%">' +
          '<span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t.name) + '</span>' +
          '<select class="d-sel" data-tid="' + t.id + '" style="width:auto;padding:3px 6px"><option value="">未分</option>';
        for (var k = 0; k < cnt; k++) {
          var L = String.fromCharCode(65 + k);
          for (var m = 1; m <= 4; m++) {
            var sl = L + m;
            h += '<option value="' + sl + '"' + (t.slot === sl ? ' selected' : '') + '>' + sl + '</option>';
          }
        }
        h += '</select></label>';
      });
      h += '</div><button class="btn sm primary" id="dManualSave" style="margin-top:10px">保存分组</button>';
    }

    /* 分组结果 */
    if (placed) {
      var bySlot = {};
      g.teams.forEach(function (t) { if (t.slot) bySlot[t.slot] = t.name; });
      var letters = {};
      g.teams.forEach(function (t) { if (t.slot) letters[String(t.slot).charAt(0)] = 1; });
      var ls = Object.keys(letters).sort();
      h += '<div style="margin-top:12px"><div class="hint" style="margin-bottom:6px">分组结果</div>';
      h += '<div style="display:flex;gap:10px;flex-wrap:wrap">';
      ls.forEach(function (L) {
        h += '<div style="flex:1;min-width:150px;border:1px solid var(--line);border-radius:10px;padding:8px 10px">' +
          '<div style="font-weight:700;font-size:12.5px;color:var(--cyan);margin-bottom:4px">' + L + ' 组</div>';
        Object.keys(bySlot).filter(function (s2) { return String(s2).charAt(0) === L; })
          .sort().forEach(function (s2) {
            h += '<div style="display:flex;justify-content:space-between;font-size:12.5px;padding:2px 0">' +
              '<span class="hint">' + esc(s2) + '</span><span>' + esc(bySlot[s2]) + '</span></div>';
          });
        h += '</div>';
      });
      if (!ls.length) h += '<div class="hint">还没有队伍落位</div>';
      h += '</div></div>';
    }
    var url = location.href.replace(/admin\.html.*$/, '') + 'draw.html?e=' + ev.id + '&g=' + g.id;
    h += '<div style="margin-top:12px"><div class="hint" style="margin-bottom:6px">领队抽签链接（发给各位领队，自己点队名抽位）</div>' +
      '<div style="display:flex;gap:6px"><input id="dUrl" readonly value="' + esc(url) + '" style="flex:1">' +
      '<button class="btn sm" id="dCopy">复制</button></div></div>';

    h += '<div style="margin-top:12px;display:flex;align-items:center;gap:8px">' +
      '<span class="hint">每组前</span><input type="number" id="dAdv" value="' + (g.advance || 2) + '" style="width:64px">' +
      '<span class="hint">名出线</span></div>';

    h += '</div>';

    /* 淘汰赛 */
    var koCount = ev.fixtures.filter(function (f) { return f.autoKo; }).length;
    h += '<div class="panel"><div class="panel-h"><h2>淘汰赛</h2><div class="sp"></div>' +
      (koCount ? '<span class="badge done">已生成 ' + koCount + ' 场</span>' : '<span class="badge wait">未生成</span>') + '</div>';
    h += '<div class="hint" style="line-height:1.8;margin-bottom:10px">' +
      '按规则排：各组第一名交叉对阵别组排名靠后的队（两组时就是 <b>A1 对 B2、B1 对 A2</b>），轮空给排名最高的队。' +
      '<br>生成后可在「速录台」排时间、录比分；上一轮打完，胜者自动进下一轮。</div>';
    h += '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn primary" id="dKOAuto">按规则生成（交叉对阵）</button>' +
      '<button class="btn" id="dKORand">随机抽签生成</button></div>';
    var koFix = ev.fixtures.filter(function (f) { return f.stage === 'ko' && f.round === 1; })
      .sort(function (a, b) { return a.seq - b.seq; });
    if (koFix.length) {
      h += '<div style="margin-top:12px"><div class="hint" style="margin-bottom:6px">首轮对阵</div>';
      koFix.forEach(function (f) {
        var H = MOCK.teamName(ev, f.homeTeamId), A = MOCK.teamName(ev, f.awayTeamId);
        h += '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px dashed var(--line);font-size:13px">' +
          '<span style="flex:1">' + esc(H.name) + '</span><span class="hint">vs</span><span style="flex:1;text-align:right">' + esc(A.name) + '</span></div>';
      });
      h += '</div>';
    }
    h += '</div>';

    app.innerHTML = h;
    bindDrawSimple();
    bindDrawActions2(ev, g, cnt);
  }

  function bindDrawSimple() {
    var sel = $('#dEv');
    if (sel) sel.onchange = function () { state.drawEvId = sel.value; renderDraw(); };
    Array.prototype.forEach.call(app.querySelectorAll('[data-dg]'), function (el) {
      el.onclick = function () { state.drawGid = el.dataset.dg; state.drawManual = false; renderDraw(); };
    });
  }

  function bindDrawActions2(ev, g, cnt) {
    var copyBtn = document.getElementById('dCopy');
    if (copyBtn) copyBtn.onclick = function () {
      var i = document.getElementById('dUrl');
      i.select(); i.setSelectionRange(0, 99999);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      if (!ok && navigator.clipboard) { navigator.clipboard.writeText(i.value); ok = true; }
      toast(ok ? '链接已复制' : '复制失败，长按手动复制');
    };
    var adv = document.getElementById('dAdv');
    if (adv) adv.onchange = function () {
      g.advance = Math.max(1, Math.min(8, +adv.value || 2));
      API.updateGroup(ev.id, g.id, { advance: g.advance });
      toast('每组前 ' + g.advance + ' 名出线');
    };
    var r = document.getElementById('dRand');
    if (r) r.onclick = function () { doRandomDraw(ev, g, cnt); };
    var m = document.getElementById('dManual');
    if (m) m.onclick = function () { state.drawManual = true; renderDraw(); };
    var ms = document.getElementById('dManualSave');
    if (ms) ms.onclick = function () {
      var slots = {};
      Array.prototype.forEach.call(app.querySelectorAll('.d-sel'), function (el) {
        if (el.value) slots[el.dataset.tid] = el.value;
      });
      API.draw(ev.id, slots).then(function () { toast('分组已保存'); loadEvents().then(renderDraw); });
    };
    var f = document.getElementById('dFill');
    if (f) f.onclick = function () {
      f.disabled = true;
      API.fillDraw(ev.id, g.id).then(function (j) {
        f.disabled = false;
        toast(j && j.ok ? ('已补齐 ' + j.filled + ' 队') : '补齐失败');
        if (j && j.ok) loadEvents().then(renderDraw);
      });
    };
    var cl = document.getElementById('dClear');
    if (cl) cl.onclick = function () {
      g.teams.forEach(function (t) { t.subGroupId = ''; t.slot = null; });
      g.subGroups = []; g.draw = { locked: false };
      API.updateGroup(ev.id, g.id, { teams: g.teams, subGroups: [], draw: g.draw }).then(function () {
        toast('已清空分组'); loadEvents().then(renderDraw);
      });
    };
    var lk = document.getElementById('dLock');
    if (lk) lk.onclick = function () {
      var willLock = !(g.draw && g.draw.locked);
      if (!willLock) {
        g.draw = Object.assign({}, g.draw, { locked: false });
        API.updateGroup(ev.id, g.id, { draw: g.draw }).then(function () { toast('已解锁'); loadEvents().then(renderDraw); });
        return;
      }
      lk.disabled = true;
      API.lockDraw(ev.id, g.id).then(function (j) {
        lk.disabled = false;
        if (j && j.ok) {
          var msg = '已锁定并生成 ' + j.created + ' 场小组赛';
          if (j.noSlot) msg += '；还有 ' + j.noSlot + ' 队没分组';
          toast(msg);
          loadEvents().then(renderDraw);
        } else { toast((j && j.error) || '锁定失败'); }
      });
    };
    var ka = document.getElementById('dKOAuto');
    if (ka) ka.onclick = function () {
      if (!window.confirm('按当前各组排名生成淘汰赛？会覆盖之前自动生成的淘汰赛场次。')) return;
      ka.disabled = true;
      API.koAuto(ev.id, g.advance || 2).then(function (j) {
        ka.disabled = false;
        if (j && j.ok) { toast('已生成 ' + j.created + ' 场淘汰赛（' + j.teams + ' 队）'); loadEvents().then(renderDraw); }
        else { toast((j && j.error) || '生成失败'); }
      });
    };
  }

  function bindDrawBase() {
    var sel = $('#dEv');
    if (sel) sel.onchange = function () { state.drawEvId = this.value; state.drawGid = null; state.drawManual = false; renderDraw(); };
    Array.prototype.forEach.call(app.querySelectorAll('[data-dg]'), function (el) {
      el.onclick = function () { state.drawGid = el.dataset.dg; state.drawManual = false; renderDraw(); };
    });
  }

  /* 确定性随机（抽签可复现） */
  function seededRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), 1 | t);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function doRandomDraw(ev, g, cnt) {
    var pool = g.teams.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    var per = {};
    var slots = {};
    pool.forEach(function (tm, idx) {
      var L = String.fromCharCode(65 + (idx % cnt));
      per[L] = (per[L] || 0) + 1;
      slots[tm.id] = L + per[L];
    });
    API.draw(ev.id, slots).then(function (j) {
      if (j && j.ok) { toast('抽签完成：分 ' + cnt + ' 组'); }
      else { toast('抽签失败'); }
      loadEvents().then(renderDraw);
    });
  }

  function bindDrawActions(ev, g, cnt) {
    function refreshSubs() {
      var ids = [];
      g.teams.forEach(function (t) { if (t.subGroupId && ids.indexOf(t.subGroupId) < 0) ids.push(t.subGroupId); });
      ids.sort();
      g.subGroups = ids.map(function (id) { return { id: id, name: id + ' 组' }; });
    }
    var br = $('#dRand'), bm = $('#dManual'), bl = $('#dLock'), bc = $('#dClear');
    if (br) br.onclick = function () {
      var seed = Math.floor(Math.random() * 1000000);
      var pool = shuffle(g.teams.slice(), seededRng(seed));
      // 种子队（seedRank>0）先落位
      var seeded = pool.filter(function (t) { return t.seedRank > 0; }).sort(function (a, b) { return a.seedRank - b.seedRank; });
      var rest = pool.filter(function (t) { return !(t.seedRank > 0); });
      seeded.forEach(function (t, i) { t.subGroupId = String.fromCharCode(65 + (i % cnt)); });
      rest.forEach(function (t, i) { t.subGroupId = String.fromCharCode(65 + ((seeded.length + i) % cnt)); });
      // 字母收敛到 cnt 以内
      g.teams.forEach(function (t) { if (!t.subGroupId || t.subGroupId.charCodeAt(0) - 65 >= cnt) t.subGroupId = 'A'; });
      refreshSubs();
      g.draw = { locked: false, at: new Date().toISOString(), seed: seed };
      toast('抽签完成：' + g.name + ' 分 ' + cnt + ' 组（种子 ' + seed + '）');
      renderDraw();
    };
    if (bm) bm.onclick = function () {
      if (!g.teams.some(function (t) { return t.subGroupId; })) {
        g.teams.forEach(function (t, i) { t.subGroupId = String.fromCharCode(65 + (i % cnt)); });
        refreshSubs();
      }
      state.drawManual = true;
      renderDraw();
      toast('手工分组：改下拉框即可，改完点锁定');
    };
    if (bl) bl.onclick = function () {
      var willLock = !(g.draw && g.draw.locked);
      if (!willLock) {
        g.draw = g.draw || {};
        g.draw.locked = false;
        toast('已解锁，可重新调整分组');
        renderDraw();
        return;
      }
      bl.disabled = true;
      API.lockDraw(ev.id, g.id).then(function (j) {
        bl.disabled = false;
        if (j && j.ok) {
          var msg = '已锁定并生成 ' + j.created + ' 场小组赛';
          if (j.noSlot) msg += '；还有 ' + j.noSlot + ' 队没分组，没排进去';
          toast(msg);
          loadEvents().then(function () { renderDraw(); });
        } else {
          toast((j && j.error) || '锁定失败');
        }
      });
    };
    if (bc) bc.onclick = function () {
      g.teams.forEach(function (t) { t.subGroupId = ''; });
      g.subGroups = [];
      g.draw = { locked: false };
      state.drawManual = false;
      toast('已清空分组');
      renderDraw();
    };
    Array.prototype.forEach.call(app.querySelectorAll('.d-sel'), function (el) {
      el.onchange = function () {
        var t = g.teams.filter(function (x) { return x.id === el.dataset.tid; })[0];
        if (t) t.subGroupId = el.value;
        var ids = [];
        g.teams.forEach(function (x) { if (x.subGroupId && ids.indexOf(x.subGroupId) < 0) ids.push(x.subGroupId); });
        ids.sort();
        g.subGroups = ids.map(function (id) { return { id: id, name: id + ' 组' }; });
        renderDraw();
      };
    });

    /* 领队抽签页链接 */
    var df = document.getElementById('dFill');
    if (df) df.onclick = function () {
      df.disabled = true;
      API.fillDraw(ev.id, g.id).then(function (j) {
        df.disabled = false;
        if (j && j.ok) { toast('已补齐 ' + j.filled + ' 队' + (j.left ? '，还有 ' + j.left + ' 队没位子' : '')); loadEvents().then(function(){ renderDraw(); }); }
        else { toast((j && j.error) || '补齐失败'); }
      });
    };
    var dl = document.getElementById('dLink');
    if (dl) dl.onclick = function () {
      var base = location.href.replace(/admin\.html.*$/, '');
      var gUrl = base + 'draw.html?e=' + encodeURIComponent(ev.id) + '&g=' + encodeURIComponent(g.id);
      var kUrl = base + 'draw.html?e=' + encodeURIComponent(ev.id) + '&ko=1';
      openDlg('<h3>领队抽签页</h3><p>把链接发到领队群，领队自己选队名抽签，结果实时汇总到这里。</p>' +
        '<label class="fld"><span>小组抽签链接</span><input id="lk1" readonly value="' + esc(gUrl) + '"></label>' +
        '<label class="fld"><span>淘汰赛抽签链接</span><input id="lk2" readonly value="' + esc(kUrl) + '"></label>' +
        '<div class="hint">正式版会带赛事口令与防重复抽签校验；原型用本机存储模拟。</div>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn ghost" data-close>关闭</button></div>');
    };

    /* 出线名额 */
    var da = document.getElementById('dAdv');
    if (da) da.onclick = function () {
      var h = '<h3>分组与出线名额</h3><p>每个年龄组单独设：<b>分几个小组</b> + <b>每组前几名出线</b>。<br>' +
        '例：6 队分 3 组取前 1；12 队分 2 组取前 3。小组数留空 = 按每 4 队一组自动算。</p>';
      ev.groups.forEach(function (gg, i) {
        h += '<div class="grid2">' +
          '<label class="fld"><span>' + esc(gg.name) + ' · 小组数</span>' +
          '<input type="number" min="1" max="26" class="sc-in" data-gi="' + i + '" value="' + (gg.slotCount || '') + '" placeholder="自动"></label>' +
          '<label class="fld"><span>每组出线</span>' +
          '<input type="number" min="1" max="16" class="adv-in" data-gi="' + i + '" value="' + (gg.advance || 2) + '"></label>' +
          '</div>';
      });
      h += '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">' +
        '<button class="btn ghost" data-close>取消</button><button class="btn primary" id="advOk">保存</button></div>';
      openDlg(h);
      $('#advOk').onclick = function () {
        var jobs = [];
        Array.prototype.forEach.call(document.querySelectorAll('.adv-in'), function (el) {
          var i = +el.dataset.gi;
          var gg = ev.groups[i];
          var adv = Math.max(1, Math.min(16, +el.value || 2));
          var scEl = document.querySelector('.sc-in[data-gi="' + i + '"]');
          var sc = scEl && scEl.value !== '' ? Math.max(1, Math.min(26, +scEl.value)) : null;
          gg.advance = adv;
          if (sc) { gg.slotCount = sc; } else { delete gg.slotCount; }
          jobs.push(API.updateGroup(ev.id, gg.id, { advance: adv, slotCount: sc || undefined }));
        });
        Promise.all(jobs).then(function () { closeDlg(); toast('已保存分组与出线名额'); renderDraw(); });
      };
    };

    /* 淘汰赛抽签 */
    var dk = document.getElementById('dKO');
    if (dk) dk.onclick = function () {
      var base = location.href.replace(/admin\.html.*$/, '');
      var koMap = ev.koSlots || {};
      var placed = Object.keys(koMap).length;
      var h = '<h3>淘汰赛抽签</h3><p>出线队按 K 位落位：K1 vs K2、K3 vs K4 …；4 强起不再做同组回避。</p>' +
        '<div class="kv"><span class="k">已落位</span><span>' + placed + ' 队</span></div>' +
        '<div class="grid2">' +
        '<label class="fld"><span>淘汰赛形式</span><select id="koMode">' +
        '<option value="direct">直接抽 K 位打淘汰</option>' +
        '<option value="regroup">先重新分组，再按小组出线</option></select></label>' +
        '<label class="fld"><span>重新分组：组数 / 每组出线</span><div style="display:flex;gap:6px">' +
        '<input type="number" id="koGc" min="2" max="8" placeholder="组数"><input type="number" id="koAdv" min="1" max="8" placeholder="前几名"></div></label>' +
        '</div>' +
        '<button class="btn sm ghost" id="koCfgSave" style="margin-bottom:10px">保存淘汰赛设置</button>' +
        '<label class="fld"><span>抽签规则</span><select id="koRule">' +
        '<option value="random">完全随机</option>' +
        '<option value="tier">分层抽签（小组第一先抽左位，第二再抽右位）</option>' +
        '<option value="avoid">随机 + 同组回避（仅首轮）</option></select></label>' +
        '<div class="hint">出线 12 队这类非 2 的幂，建议走「第二轮分组」：重新分 4 组各 3 队，小组前 2 进 8 强</div>' +
        '<div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px;flex-wrap:wrap">' +
        '<button class="btn ghost" id="koLink">生成淘汰赛链接</button>' +
        '<button class="btn ghost" id="s2Link">生成第二轮分组链接</button>' +
        '<span style="flex:1"></span>' +
        '<button class="btn ghost" id="koClear">清空</button>' +
        '<button class="btn primary" id="koApply">应用到赛程</button></div>';
      openDlg(h);
      $('#s2Link').onclick = function () {
        var u = base + 'draw.html?e=' + encodeURIComponent(ev.id) + '&ko=1&rule=random';
        $('#dlgBody').innerHTML += '<label class="fld" style="margin-top:12px"><span>第二轮分组抽签链接</span><input readonly value="' + esc(u) + '"></label>';
      };
      $('#koCfgSave').onclick = function () {
        var cfg = {
          mode: $('#koMode').value,
          groupCount: +$('#koGc').value || 4,
          advance: +$('#koAdv').value || 2
        };
        API.koConfig(ev.id, cfg).then(function (j) {
          if (j && j.ok) { toast('淘汰赛设置已保存'); closeDlg(); renderDraw(); }
          else toast((j && j.error) || '保存失败');
        });
      };
      $('#koLink').onclick = function () {
        var u = base + 'draw.html?e=' + encodeURIComponent(ev.id) + '&ko=1&rule=' + $('#koRule').value;
        $('#dlgBody').innerHTML += '<label class="fld" style="margin-top:12px"><span>淘汰赛抽签链接</span><input readonly value="' + esc(u) + '"></label>';
      };
      $('#koClear').onclick = function () {
        API.koConfig(ev.id, ev.koConfig || { mode: 'direct', groupCount: 4, advance: 2 }).then(function (j) {
          closeDlg(); toast(j && j.ok ? '已清空淘汰赛抽签' : '清空失败'); renderDraw();
        });
      };
      $('#koApply').onclick = function () {
        API.koApply(ev.id).then(function (j) {
          if (j && j.ok) {
            toast('已生成 ' + j.created + ' 场');
            closeDlg();
            loadEvents().then(function () { renderDraw(); });
          } else {
            toast((j && j.error) || '生成失败');
          }
        });
      };
      $('#koClear').onclick = function () {
        toast('清空请用「出线名额」旁边的清空分组'); 
      };
    };
  }
  /* ================= 导入队伍 ================= */
  function openImport(evId) {
    var ev = getEv(evId);
    if (!ev) return;
    var html = '<h3>导入队伍 · ' + esc(ev.name) + '</h3>' +
      '<p>一行一队，用逗号或 Tab 分隔五列：<b>组别, 队名, 领队, 教练, 队员</b><br>' +
      '· 领队 1 个，可空<br>· 教练最多 3 个，多个用「、」或「;」分开<br>' +
      '· 队员可空，格式 <code>10张三;7李四</code>（号码可省）</p>' +
      '<textarea id="impText" rows="6" placeholder="U8 组,雷霆小将,张老师,王教练、李教练,10张伟;7李强&#10;U8 组,蓝鲸,李老师,陈教练,9王浩"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:10px;align-items:center">' +
      '<button class="btn" id="impParse">解析预览</button>' +
      '<span class="hint">也可以直接从 Excel 复制粘贴</span></div>' +
      '<div id="impPreview" style="margin-top:12px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' +
      '<button class="btn ghost" id="impCancel">取消</button>' +
      '<button class="btn primary" id="impOk" disabled>确认导入</button></div>';
    openDlg(html);
    var parsed = [];
    $('#impCancel').onclick = closeDlg;
    $('#impParse').onclick = function () {
      var raw = $('#impText').value || '';
      parsed = parseRosterLines(raw);
      // 重名检查：与本组已有队伍、或批内重复
      parsed.forEach(function (r, i) {
        if (r.err) return;
        var grp = ev.groups.filter(function (x) { return x.name === r.group; })[0];
        var dupInGroup = grp && grp.teams.some(function (t) { return t.name === r.team; });
        var dupInBatch = parsed.some(function (x, j) { return j < i && !x.err && x.group === r.group && x.team === r.team; });
        if (dupInGroup) r.err = '该组已有同名队伍';
        else if (dupInBatch) r.err = '本次导入里重复';
      });
      var ok = parsed.filter(function (r) { return !r.err; });
      var bad = parsed.filter(function (r) { return r.err; });
      var h = '<div class="kv"><span class="k">可导入</span><span>' + ok.length + ' 队</span></div>';
      if (bad.length) {
        h += '<div class="kv"><span class="k" style="color:var(--red)">有问题</span><span style="color:var(--red)">' + bad.length + ' 行</span></div>';
        bad.slice(0, 5).forEach(function (r) {
          h += '<div class="kv"><span class="k">第 ' + r.line + ' 行</span><span style="color:var(--red)">' + esc(r.err) + '</span></div>';
        });
      }
      ok.slice(0, 8).forEach(function (r) {
        h += '<div class="kv"><span class="k">' + esc(r.group) + ' · ' + esc(r.team) + '</span>' +
          '<span class="hint">领队 ' + esc(r.manager || '—') + ' · 教练 ' + (r.coaches.length || 0) +
          ' · 队员 ' + r.players.length + '</span></div>';
      });
      if (ok.length > 8) h += '<div class="hint">… 还有 ' + (ok.length - 8) + ' 队</div>';
      if (bad.length) h += '<div class="hint" style="color:var(--red);margin-top:6px">有问题的行要先改掉，整批才会写入（不做半截导入）</div>';
      $('#impPreview').innerHTML = h;
      $('#impOk').disabled = (bad.length > 0) || !ok.length;
    };
    $('#impOk').onclick = function () {
      if (parsed.some(function (r) { return r.err; })) { toast('还有有问题的行，先修正'); return; }
      if (!parsed.length) { toast('先点解析预览'); return; }
      var ok = parsed.filter(function (r) { return !r.err; });
      var added = 0;
      ok.forEach(function (r) {
        var g = ev.groups.filter(function (x) { return x.name === r.group; })[0];
        if (!g) { g = { id: 'g-' + Date.now() + '-' + ev.groups.length, name: r.group, order: ev.groups.length + 1, subGroups: [], teams: [], draw: {} }; ev.groups.push(g); }
        if (g.teams.some(function (t) { return t.name === r.team; })) return;
        g.teams.push({
          id: 't-' + g.id + '-' + g.teams.length, name: r.team, short: r.team.slice(0, 2),
          subGroupId: '', seedRank: 0, order: g.teams.length + 1,
          color: ['#22d3ee', '#3b82f6', '#f59e0b', '#22c55e', '#a78bfa', '#f472b6'][g.teams.length % 6],
          manager: r.manager || '', coaches: r.coaches.map(function (c) { return { name: c }; }), players: r.players
        });
        added++;
      });
      ev.audit = ev.audit || [];
      ev.audit.unshift({ at: new Date().toISOString(), action: 'import', target: '队伍导入', before: '-', after: added + ' 队' });
      closeDlg();
      toast('已导入 ' + added + ' 支队伍');
      renderEvents();
    };
  }

  function parseRosterLines(raw) {
    var rows = [];
    String(raw).split(/\r?\n/).forEach(function (ln, i) {
      var line = ln.trim();
      if (!line) return;
      var p = line.split(/[,\t，]/).map(function (s) { return s.trim(); });
      var r = { line: i + 1, group: p[0] || '', team: p[1] || '', manager: p[2] || '', coaches: [], players: [] };
      if (!r.group || !r.team) { r.err = '缺组别或队名'; rows.push(r); return; }
      if (p[3]) r.coaches = p[3].split(/[、;；\/]+/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 3);
      if (p[4]) r.players = parseRoster(p[4]).slice(0, 30);
      rows.push(r);
    });
    return rows;
  }


  /* ================= 速录台 ================= */
  function renderQuick() {
    var ev = getEv(state.evId) || EVENTS[0];
    if (!ev) { app.innerHTML = '<div class="empty">还没有赛事</div>'; return; }
    if (!ev.groups.length) {
      $('#subLine').textContent = '速录中 · ' + ev.name;
      app.innerHTML = '<div class="panel"><div class="empty" style="padding:36px 0">该赛事还没有年龄组，先去「赛事 → 导入队伍」</div></div>';
      return;
    }
    if (!state.gid) state.gid = ev.groups[0].id;
    var g = ev.groups.filter(function (x) { return x.id === state.gid; })[0] || ev.groups[0];
    $('#subLine').textContent = '速录中 · ' + ev.name;

    var h = '<div class="ev-title-bar">当前赛事 <b>' + esc(ev.name) + '</b>' +
      (ev.status === 'draft'
        ? '<span class="badge wait">草稿 · 老师看不到</span>'
        : '<span class="badge live">已发布</span>') +
      '<span class="hint">' + esc(ev.startDate) + ' ~ ' + esc(ev.endDate) + ' · ' + esc(ev.venue) + '</span></div>';

    h += '<div class="chips">';
    ev.groups.forEach(function (gg) {
      h += '<div class="chip' + (gg.id === g.id ? ' on' : '') + '" data-qg="' + gg.id + '">' + esc(gg.name) + '</div>';
    });
    h += '</div>';

    function quickRowHtml(ev, f) {
      var H = MOCK.teamName(ev, f.homeTeamId), A = MOCK.teamName(ev, f.awayTeamId);
      var stg = (ev.config.stages || []).filter(function (s) { return s.id === (f.stage || 'group'); })[0] || {};
      var cfg = ev.config || {};
      var canExtra = (cfg.extraTime && cfg.extraTime.enabled) || stg.allowExtra;
      var canPen = (cfg.penalty && cfg.penalty.enabled) || stg.allowPen;
      var stTxt = (f.stage && f.stage !== 'group') ? (f.koLabel || stg.name || '淘汰赛') : (esc(f.subGroupId) + ' 组 · 第' + f.round + '轮');
      var koTime = f.kickoff ? String(f.kickoff).slice(0, 16) : '';
      var pitchOpts = '<option value="">场地待定</option>' + (ev.pitches || []).map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (f.pitchId === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('');
      return '<div class="quick-row" data-fid="' + f.id + '">' +
        '<div class="t"><span class="dot" style="background:' + H.color + '"></span> ' + esc(H.name) + '</div>' +
        '<input type="number" min="0" max="99" class="hs" value="' + (f.homeScore == null ? '' : f.homeScore) + '">' +
        '<div style="text-align:center;color:var(--dim2)">:</div>' +
        '<input type="number" min="0" max="99" class="as" value="' + (f.awayScore == null ? '' : f.awayScore) + '">' +
        '<div class="t r">' + esc(A.name) + ' <span class="dot" style="background:' + A.color + '"></span></div>' +
        '<div class="m"><span>' + stTxt + '</span>' +
        '<select class="st-sel" style="width:auto;padding:2px 6px;font-size:11.5px">' +
        ['scheduled:未开始', 'live:进行中', 'finished:完赛', 'cancelled:取消', 'postponed:延期'].map(function (o) {
          var v = o.split(':');
          return '<option value="' + v[0] + '"' + (f.status === v[0] ? ' selected' : '') + '>' + v[1] + '</option>';
        }).join('') + '</select>' +
        '<select class="ab-sel" style="width:auto;padding:2px 6px;font-size:11.5px">' +
        '<option value="">无弃权</option>' +
        '<option value="home"' + (f.abandoned === 'home' ? ' selected' : '') + '>主队弃权(0:3)</option>' +
        '<option value="away"' + (f.abandoned === 'away' ? ' selected' : '') + '>客队弃权(3:0)</option>' +
        '</select>' +
        '<button class="btn sm ghost goBtn" style="margin-left:auto;padding:2px 8px;font-size:11.5px">' +
        '进球' + ((f.goals && f.goals.length) ? ' ' + f.goals.length : '') + '</button></div>' +
        '<div class="row-sched"><input type="datetime-local" class="kt" value="' + koTime + '">' +
        '<select class="pt-sel">' + pitchOpts + '</select></div>' +
        '<div class="row-x">' +
        '加时 <input type="number" class="eh" min="0" max="99"' + (canExtra ? '' : ' disabled') + ' value="' + (f.extraHome == null ? '' : f.extraHome) + '"> : ' +
        '<input type="number" class="ea" min="0" max="99"' + (canExtra ? '' : ' disabled') + ' value="' + (f.extraAway == null ? '' : f.extraAway) + '">' +
        ' · 点球 <input type="number" class="ph" min="0" max="99"' + (canPen ? '' : ' disabled') + ' value="' + (f.penHome == null ? '' : f.penHome) + '"> : ' +
        '<input type="number" class="pa" min="0" max="99"' + (canPen ? '' : ' disabled') + ' value="' + (f.penAway == null ? '' : f.penAway) + '">' +
        '<span class="hint">' + ((canExtra || canPen) ? '可留空' : '未启用加时/点球（可在自定义中心开）') + '</span></div></div>';
    }

    function section(title, rowsHtml, done, count, forceClosed) {
      var open = !forceClosed && !done && count > 0;
      return '<div class="sec' + (open ? ' open' : '') + '"><div class="sec-h" data-sec>' +
        '<span class="sec-t">' + title + '</span>' +
        '<span class="hint">' + count + ' 场' + (done ? ' · 已完成' : '') + '</span>' +
        '<span class="sec-arrow">▾</span></div><div class="sec-b">' + rowsHtml + '</div></div>';
    }

    var h = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<button class="btn sm ghost" id="expSch">导出赛程</button>' +
      '<button class="btn sm ghost" id="impSch">导入赛程</button>' +
      '<button class="btn sm primary" id="saveAll">保存全部</button></div>';
    var fs = ev.fixtures.filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var byGroupView = !!(ev.config && ev.config.view && ev.config.view.groupStageBy === 'group');
    if (byGroupView) {
      var subs = (g.subGroups && g.subGroups.length) ? g.subGroups.map(function (s) { return s.id; }) : [''];
      subs.forEach(function (sg) {
        var items = fs.filter(function (f) { return (f.subGroupId || '') === sg; })
          .sort(function (a, b) { return (a.round - b.round) || (a.seq - b.seq); });
        if (!items.length) return;
        var done = items.every(function (f) { return f.status === 'finished'; });
        var body = items.map(function (f) { return quickRowHtml(ev, f); }).join('');
        h += section((g.name + ' · ' + (sg ? sg + ' 组' : '全部')), body, done, items.length);
      });
    } else {
      var rounds2 = [];
      fs.forEach(function (f) { if (rounds2.indexOf(f.round) < 0) rounds2.push(f.round); });
      rounds2.sort(function (a, b) { return a - b; });
      rounds2.forEach(function (rd) {
        var items = fs.filter(function (f) { return f.round === rd; })
          .sort(function (a, b) { return (a.seq - b.seq); });
        var done = items.every(function (f) { return f.status === 'finished'; });
        var body = items.map(function (f) { return quickRowHtml(ev, f); }).join('');
        var pfx = (ev.config.labels && ev.config.labels.roundPrefix) || '第';
        var sfx = (ev.config.labels && ev.config.labels.roundSuffix) || '轮';
        h += section(g.name + ' · ' + pfx + rd + sfx, body, done, items.length);
      });
    }

    var kos = ev.fixtures.filter(function (f) { return f.stage === 'ko'; })
      .sort(function (a, b) { return (a.round - b.round) || (a.seq - b.seq); });
    if (kos.length) {
      var totalRounds = kos.reduce(function (m, f) { return Math.max(m, f.round); }, 1);
      var rounds = [];
      kos.forEach(function (f) { if (rounds.indexOf(f.round) < 0) rounds.push(f.round); });
      rounds.sort(function (a, b) { return a - b; });
      var firstOpen = null;
      rounds.forEach(function (r) {
        var items = kos.filter(function (f) { return f.round === r; });
        var done = items.every(function (f) { return f.status === 'finished'; });
        if (firstOpen === null && !done) firstOpen = r;
        var left = totalRounds - r;
        var showLbl = !(ev.config && ev.config.showKoLabels === false);
        var label = showLbl ? (left === 0 ? '决赛' : left === 1 ? '半决赛' : left === 2 ? '8 强赛' : left === 3 ? '16 强赛' : ('第 ' + r + ' 轮')) : ('第 ' + r + ' 轮');
        h += section('淘汰赛 · ' + label, items.map(function (f) { return quickRowHtml(ev, f); }).join(''),
          done, items.length, r !== firstOpen);
      });
    }
    app.innerHTML = h;
    app.querySelectorAll('[data-sec]').forEach(function (el) {
      el.onclick = function () {
        var box = el.parentNode;
        box.classList.toggle('open');
      };
    });
    var max = (ev.config && ev.config.maxScore) || 99;

    app.querySelectorAll('[data-qg]').forEach(function (el) {
      el.onclick = function () {
        var r = applyRows();
        if (r.errors.length) { toast('第 ' + r.errors[0].row + ' 场比分不合法，未切换'); return; }
        state.gid = el.dataset.qg; renderQuick();
      };
    });
    app.querySelectorAll('.goBtn').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var row = b.closest('.quick-row');
        var f = ev.fixtures.filter(function (x) { return x.id === row.dataset.fid; })[0];
        if (f) openGoals(ev, f);
      };
    });
    function numOrNull(v, max) {
      if (v === '' || v == null) return { ok: true, val: null };
      var n = Number(v);
      if (!isFinite(n) || Math.floor(n) !== n || n < 0 || n > max) return { ok: false };
      return { ok: true, val: n };
    }
    function applyRows() {
      var n = 0, errors = [];
      var rows = app.querySelectorAll('.quick-row');
      for (var ri = 0; ri < rows.length; ri++) {
        var row = rows[ri];
        var f = ev.fixtures.filter(function (x) { return x.id === row.dataset.fid; })[0];
        if (!f) continue;
        var raw = {
          hs: row.querySelector('.hs').value, as: row.querySelector('.as').value,
          eh: row.querySelector('.eh').value, ea: row.querySelector('.ea').value,
          ph: row.querySelector('.ph').value, pa: row.querySelector('.pa').value
        };
        var parsed = {}, bad = false;
        Object.keys(raw).forEach(function (k) {
          var r = numOrNull(raw[k], max);
          if (!r.ok) { bad = true; } else { parsed[k] = r.val; }
        });
        if (bad) { errors.push({ row: ri + 1, fid: f.id }); continue; }
        var st = row.querySelector('.st-sel').value;
        var ktEl = row.querySelector('.kt');
        var ptEl = row.querySelector('.pt-sel');
        var kt = ktEl ? ktEl.value : '';
        var pt = ptEl ? ptEl.value : '';
        var ab = row.querySelector('.ab-sel').value;
        var sg = row.querySelector('.stage-sel').value;
        if (st === 'finished' && (parsed.hs == null || parsed.as == null)) { st = 'scheduled'; }
        if (es(parsed.hs) !== es(f.homeScore) || es(parsed.as) !== es(f.awayScore) || st !== f.status || ab !== (f.abandoned || '')
          || sg !== (f.stage || 'group')
          || es(parsed.eh) !== es(f.extraHome) || es(parsed.ea) !== es(f.extraAway)
          || es(parsed.ph) !== es(f.penHome) || es(parsed.pa) !== es(f.penAway)) n++;
        f.homeScore = parsed.hs; f.awayScore = parsed.as;
        f.extraHome = parsed.eh; f.extraAway = parsed.ea;
        f.penHome = parsed.ph; f.penAway = parsed.pa;
        f.stage = sg;
        f.kickoff = kt ? (kt.length === 16 ? kt + ':00+08:00' : kt) : null;
        f.pitchId = pt || '';
        f.status = st; f.abandoned = ab || null; f.updatedAt = new Date().toISOString();
      }
      return { n: n, errors: errors };
    }
    app.querySelectorAll('.stage-sel').forEach(function (el) {
      el.onchange = function () { applyRows(); renderQuick(); };
    });
    var expBtn = document.getElementById('expSch');
    if (expBtn) expBtn.onclick = function () { window.open(API.exportUrl(ev.id), '_blank'); };
    var impBtn = document.getElementById('impSch');
    if (impBtn) impBtn.onclick = function () {
      openDlg('<h3>导入赛程</h3><p>把导出的表格改好时间/场地后复制粘贴进来。列：<b>组别, 轮次, 阶段, 主队, 客队, 日期时间, 场地</b>（阶段列可省）。</p>' +
        '<textarea id="impSchText" rows="8" placeholder="一年级,1,group,一1班,一2班,2026-12-05 09:00,1号场"></textarea>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">' +
        '<button class="btn ghost" data-close>取消</button>' +
        '<button class="btn primary" id="impSchGo">开始导入</button></div>');
      document.getElementById('impSchGo').onclick = function () {
        var self = this;
        var raw = (document.getElementById('impSchText').value || '').replace(/^\uFEFF/, '');
        var ls = raw.split(/\r?\n/).filter(function (l) { return l.trim(); });
        var STAGES = ['group', 'r2', 'qf', 'sf', 'final', '小组赛', '第二轮', '8强', '八强', '半决赛', '决赛'];
        var rows = [], bad = 0;
        ls.forEach(function (ln) {
          var cells = ln.split(/\t|,/).map(function (s) {
            return s.replace(/^"|"$/g, '').replace(/^\uFEFF/, '').trim();
          });
          if (!cells.length) return;
          if (/^(组别|年龄组|组)$/.test(cells[0])) return;
          if (cells.length < 4) { bad++; return; }
          var hasStage = STAGES.indexOf(cells[2]) >= 0;
          var home = hasStage ? cells[3] : cells[2];
          var away = hasStage ? cells[4] : cells[3];
          var time = hasStage ? cells[5] : cells[4];
          var pitch = hasStage ? cells[6] : cells[5];
          if (!home || !away) { bad++; return; }
          rows.push({ group: cells[0], round: cells[1], home: home, away: away, time: time || '', pitch: pitch || '' });
        });
        if (!rows.length) { toast('没解析到有效行，检查一下格式'); return; }
        self.disabled = true;
        API.importFixtures(ev.id, rows).then(function (j) {
          self.disabled = false;
          if (j && j.ok) {
            var msg = '已导入 ' + j.matched + ' 场';
            if (j.missed && j.missed.length) msg += '，未匹配 ' + j.missed.length + ' 场';
            toast(msg);
            closeDlg();
            loadEvents().then(function () { renderQuick(); });
          } else { toast((j && j.error) || '导入失败'); }
        });
      };
    };
    $('#saveAll').onclick = function () {
      var r = applyRows(), n = r.n;
      if (r.errors.length) {
        toast('第 ' + r.errors.map(function (e) { return e.row; }).join('、') + ' 场比分不合法（0–' + max + ' 的整数）');
        return;
      }
      if (n) {
        ev.audit = ev.audit || [];
        ev.audit.unshift({ at: new Date().toISOString(), action: 'score', target: g.name, before: '-', after: n + ' 场变更' });
      }
      toast(n ? ('已保存 ' + n + ' 场修改') : '没有改动');
    };
  }

  /* 进球名单 */
  function openGoals(ev, f) {
    var H = MOCK.teamName(ev, f.homeTeamId), A = MOCK.teamName(ev, f.awayTeamId);
    function draw() {
      var gs = (f.goals || []).slice().sort(function (x, y) { return x.min - y.min; });
      var h = '<h3>' + esc(H.name) + ' ' + (f.homeScore == null ? '-' : f.homeScore) + ' : ' +
        (f.awayScore == null ? '-' : f.awayScore) + ' ' + esc(A.name) + '</h3>' +
        '<p>进球队员可记可不记；记了就会出现在比赛详情里（观众端可开关显示）。</p>';
      if (!gs.length) h += '<div class="empty" style="padding:10px">还没有进球记录</div>';
      gs.forEach(function (g, i) {
        h += '<div class="kv"><span class="k">' + (g.side === 'home' ? '🟦 ' + esc(H.name) : '🟨 ' + esc(A.name)) +
          ' · ' + (g.no ? '#' + esc(g.no) + ' ' : '') + esc(g.player) + (g.extra ? '（加时）' : '') + '</span>' +
          '<span>' + g.min + '′ <button class="btn sm danger" data-delg2="' + i + '" style="margin-left:8px;padding:1px 7px">删</button></span></div>';
      });
      h += '<div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap;align-items:center">' +
        '<select id="gSide" style="width:auto"><option value="home">' + esc(H.name) + '</option>' +
        '<option value="away">' + esc(A.name) + '</option></select>' +
        '<select id="gPlayer" style="width:auto;min-width:110px"><option value="">选球员 / 手填</option></select>' +
        '<input id="gNo" placeholder="号码" style="width:62px">' +
        '<input id="gName" placeholder="姓名" style="flex:1;min-width:90px">' +
        '<input id="gMin" type="number" min="1" max="120" placeholder="分钟" style="width:68px">' +
        '<label style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" id="gExtra" style="width:auto">加时</label>' +
        '<button class="btn sm primary" id="gAdd">添加</button></div>' +
        '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn ghost" id="gClose">关闭</button></div>';
      $('#dlgBody').innerHTML = h;
      $('#dlgMask').classList.add('on');
      $('#gClose').onclick = closeDlg;

      function fillPlayers() {
        var t = MOCK.teamName(ev, $('#gSide').value === 'home' ? f.homeTeamId : f.awayTeamId);
        var sel = $('#gPlayer');
        var opts = '<option value="">选球员 / 手填</option>';
        (t.players || []).forEach(function (p, i) {
          opts += '<option value="' + i + '">' + (p.no ? '#' + esc(p.no) + ' ' : '') + esc(p.name) + '</option>';
        });
        sel.innerHTML = opts;
      }
      fillPlayers();
      $('#gSide').onchange = fillPlayers;
      $('#gPlayer').onchange = function () {
        var t = MOCK.teamName(ev, $('#gSide').value === 'home' ? f.homeTeamId : f.awayTeamId);
        var p = (t.players || [])[+this.value];
        if (p) { $('#gNo').value = p.no || ''; $('#gName').value = p.name || ''; }
      };
      $('#gAdd').onclick = function () {
        var nm = $('#gName').value.trim();
        if (!nm) { toast('写个名字'); return; }
        f.goals = f.goals || [];
        f.goals.push({
          side: $('#gSide').value, player: nm, no: $('#gNo').value.trim(),
          min: +$('#gMin').value || 0, extra: $('#gExtra').checked
        });
        toast('已添加进球'); draw();
      };
      Array.prototype.forEach.call($('#dlgBody').querySelectorAll('[data-delg2]'), function (b) {
        b.onclick = function () {
          var i = +b.dataset.delg2;
          var sorted = (f.goals || []).slice().sort(function (x, y) { return x.min - y.min; });
          var target = sorted[i];
          var idx = f.goals.indexOf(target);
          if (idx >= 0) f.goals.splice(idx, 1);
          draw();
        };
      });
    }
    draw();
  }
  function es(v) { return v == null ? '' : String(v); }

  /* ================= 自定义中心 ================= */
  function renderConfig() {
    var ev = getEv(state.evId) || EVENTS[0];
    if (!ev) { app.innerHTML = '<div class="empty">还没有赛事，先新建一个</div>'; return; }
    var c = ev.config || {};
    ev.config = c;
    var colKeys = [['played', '场次'], ['win', '胜'], ['draw', '平'], ['loss', '负'], ['gf', '进球'], ['ga', '失球'], ['gd', '净胜球'], ['points', '积分']];
    var h = '<div class="panel"><div class="panel-h"><h2>' + esc(ev.name) + ' · 配置</h2></div>';

    h += '<div class="grid2">';
    h += '<label class="fld"><span>胜 / 平 / 负 积分</span><div style="display:flex;gap:6px">' +
      '<input type="number" id="c-w" value="' + (c.points ? c.points.win : 3) + '">' +
      '<input type="number" id="c-d" value="' + (c.points ? c.points.draw : 1) + '">' +
      '<input type="number" id="c-l" value="' + (c.points ? c.points.loss : 0) + '"></div></label>';
    h += '<label class="fld"><span>弃权判负比分（胜方进球）</span><input type="number" id="c-ab" value="' + (c.abandonScore ? c.abandonScore.winner : 3) + '"></label>';
    h += '<label class="fld"><span>单场比分上限</span><input type="number" id="c-max" value="' + (c.maxScore || 99) + '"></label>';
    h += '<label class="fld"><span>访问口令（留空=关闭）</span><input id="c-code" value="' + esc(ev.accessCode || '') + '"></label>';
    h += '</div>';

    h += '<div class="grid2">';
    h += '<label class="fld"><span>加时赛</span><div style="display:flex;gap:8px;align-items:center">' +
      '<label style="display:flex;gap:5px;align-items:center;font-size:12.5px"><input type="checkbox" id="c-extra"' + (c.extraTime && c.extraTime.enabled ? ' checked' : '') + '> 启用</label>' +
      '<input type="number" id="c-extraMin" value="' + ((c.extraTime && c.extraTime.minutes) || 10) + '" style="width:74px"> 分钟</div></label>';
    h += '<label class="fld"><span>加时进球计入积分榜</span><label style="display:flex;gap:5px;align-items:center;font-size:12.5px;padding-top:8px">' +
      '<input type="checkbox" id="c-extraCount"' + (c.extraTime && c.extraTime.countInStandings ? ' checked' : '') + '> 计入净胜球</label></label>';
    h += '<label class="fld"><span>点球大战</span><label style="display:flex;gap:5px;align-items:center;font-size:12.5px;padding-top:6px">' +
      '<input type="checkbox" id="c-pen"' + (c.penalty && c.penalty.enabled ? ' checked' : '') + '> 启用（可填点球比分）</label></label>';
    h += '<label class="fld"><span>点球胜负计入积分榜</span><label style="display:flex;gap:5px;align-items:center;font-size:12.5px;padding-top:8px">' +
      '<input type="checkbox" id="c-penCount"' + (c.penalty && c.penalty.countInStandings !== false ? ' checked' : '') + '> 点球胜方记胜</label></label>';
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:14px 0 8px">同分排名顺序（点箭头调）</div><div style="display:flex;flex-wrap:wrap;gap:6px">';
    var TBNAME = { headToHead: '相互战绩', goalDiff: '净胜球', goalsFor: '进球数', fewerAgainst: '失球少', wins: '胜场多' };
    (c.tieBreakers || []).forEach(function (k, i) {
      h += '<span class="tag" style="padding:4px 8px;font-size:12px">' + (i + 1) + '. ' + (TBNAME[k] || k) +
        ' <a data-tbup="' + i + '" style="cursor:pointer;margin-left:4px">↑</a>' +
        '<a data-tbdn="' + i + '" style="cursor:pointer;margin-left:2px">↓</a></span>';
    });
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:16px 0 8px">赛程展示与淘汰赛规则</div><div class="grid2">';
    h += '<label class="fld"><span>小组赛赛程按什么展示</span><select id="c-view">' +
      [['round', '按轮次'], ['group', '按分组']].map(function (o) {
        return '<option value="' + o[0] + '"' + ((c.view && c.view.groupStageBy === o[0]) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>';
    h += '<label class="fld"><span>淘汰赛轮次名称</span><label style="display:flex;gap:6px;align-items:center;font-size:12.5px;padding-top:8px">' +
      '<input type="checkbox" id="c-kolabel"' + (c.showKoLabels !== false ? ' checked' : '') + '> 显示「16强 / 8强 / 半决赛 / 决赛」</label></label>';
    h += '<label class="fld"><span>淘汰赛怎么生成</span><select id="c-komode">' +
      [['rank', '按排名直接分（交叉对阵）'], ['draw', '重新抽签落位']].map(function (o) {
        return '<option value="' + o[0] + '"' + ((c.koRules && c.koRules.mode === o[0]) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>';
    h += '<label class="fld"><span>抽签时同组回避</span><label style="display:flex;gap:6px;align-items:center;font-size:12.5px;padding-top:8px">' +
      '<input type="checkbox" id="c-koavoid"' + (c.koRules && c.koRules.avoidSameGroup ? ' checked' : '') + '> 第一轮避开同组</label></label>';
    h += '<label class="fld"><span>抽签顺序</span><select id="c-koseed">' +
      [['firsts', '先抽各组第一，再抽其余'], ['all', '所有出线队一起抽']].map(function (o) {
        return '<option value="' + o[0] + '"' + ((c.koRules && c.koRules.seedOrder === o[0]) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>';
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:16px 0 8px">显示项</div><div style="display:flex;gap:14px;flex-wrap:wrap">';
    [['pitch', '场地'], ['kickoff', '开球时间'], ['roundName', '轮次名'], ['coach', '教练/领队'], ['liveBadge', 'LIVE 角标'], ['goals', '进球队员'], ['tieRank', '并列名次']].forEach(function (k) {
      h += '<label style="display:flex;gap:6px;align-items:center;font-size:13px">' +
        '<input type="checkbox" data-show="' + k[0] + '"' + (c.show && c.show[k[0]] ? ' checked' : '') + ' style="width:auto"> ' + k[1] + '</label>';
    });
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:16px 0 8px">积分榜显示列</div><div style="display:flex;gap:14px;flex-wrap:wrap">';
    colKeys.forEach(function (k) {
      h += '<label style="display:flex;gap:6px;align-items:center;font-size:13px">' +
        '<input type="checkbox" data-col="' + k[0] + '"' + (c.columns && c.columns[k[0]] ? ' checked' : '') + ' style="width:auto"> ' + k[1] + '</label>';
    });
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:16px 0 8px">文案</div><div class="grid2">';
    h += '<label class="fld"><span>页脚署名</span><input id="c-footer" value="' + esc((c.labels && c.labels.footer) || '') + '"></label>';
    h += '<label class="fld"><span>截图水印</span><input id="c-water" value="' + esc((c.labels && c.labels.watermark) || '') + '"></label>';
    h += '<label class="fld"><span>轮次前缀 / 后缀</span><div style="display:flex;gap:6px">' +
      '<input id="c-rpre" value="' + esc((c.labels && c.labels.roundPrefix) || '第') + '">' +
      '<input id="c-rsuf" value="' + esc((c.labels && c.labels.roundSuffix) || '轮') + '"></div></label>';
    h += '<label class="fld"><span>自动刷新</span><select id="c-refresh">' +
      [[15, '15 秒'], [30, '30 秒'], [60, '60 秒'], [0, '关闭']].map(function (o) {
        return '<option value="' + o[0] + '"' + (c.refreshSec === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>';
    h += '</div>';

    h += '<div style="font-size:12px;color:var(--cyan);letter-spacing:.06em;margin:16px 0 8px">场地列表（速录台可选）</div>';
    h += '<div id="pitchBox">';
    (ev.pitches || []).forEach(function (p, i) {
      h += '<div style="display:flex;gap:6px;margin-bottom:6px">' +
        '<input class="pitch-name" data-pi="' + i + '" value="' + esc(p.name) + '">' +
        '<button class="btn sm danger" data-delpitch="' + i + '">删</button></div>';
    });
    h += '</div>';
    h += '<button class="btn sm" id="addPitchBtn">＋ 增加场地</button>';

    h += '<label class="fld" style="margin-top:14px"><span>赛事规则说明（观众端点「规则」可见）</span>' +
      '<textarea id="c-rules" rows="4">' + esc(c.rulesText || '') + '</textarea></label>';
    h += '<div style="display:flex;gap:8px;margin-top:12px"><button class="btn primary" id="cfgSave">保存配置</button></div></div>';
    app.innerHTML = h;

    Array.prototype.forEach.call(app.querySelectorAll('[data-col]'), function (el) {
      el.onchange = function () { c.columns[el.dataset.col] = el.checked ? 1 : 0; };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-show]'), function (el) {
      el.onchange = function () { c.show[el.dataset.show] = el.checked ? 1 : 0; };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-tbup]'), function (el) {
      el.onclick = function () {
        var i = +el.dataset.tbup; if (i <= 0) return;
        var a = c.tieBreakers; var t = a[i - 1]; a[i - 1] = a[i]; a[i] = t; renderConfig();
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-tbdn]'), function (el) {
      el.onclick = function () {
        var i = +el.dataset.tbdn; if (i >= c.tieBreakers.length - 1) return;
        var a = c.tieBreakers; var t = a[i + 1]; a[i + 1] = a[i]; a[i] = t; renderConfig();
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('.pitch-name'), function (el) {
      el.oninput = function () { ev.pitches[+el.dataset.pi].name = el.value; };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-delpitch]'), function (b2) {
      b2.onclick = function () { ev.pitches.splice(+b2.dataset.delpitch, 1); renderConfig(); };
    });
    var addP = document.getElementById('addPitchBtn');
    if (addP) addP.onclick = function () {
      ev.pitches = ev.pitches || [];
      ev.pitches.push({ id: 'p' + Date.now().toString(36), name: '新场地', order: ev.pitches.length + 1 });
      renderConfig();
    };
    $('#cfgSave').onclick = function () {
      c.points = { win: +$('#c-w').value, draw: +$('#c-d').value, loss: +$('#c-l').value };
      c.abandonScore = { winner: +$('#c-ab').value, loser: 0 };
      c.maxScore = +$('#c-max').value || 99;
      c.extraTime = { enabled: $('#c-extra').checked, minutes: +$('#c-extraMin').value || 10, countInStandings: $('#c-extraCount').checked };
      c.penalty = { enabled: $('#c-pen').checked, countInStandings: $('#c-penCount').checked };
      c.labels = c.labels || {};
      c.labels.footer = $('#c-footer').value;
      c.labels.watermark = $('#c-water').value;
      c.labels.roundPrefix = $('#c-rpre').value;
      c.labels.roundSuffix = $('#c-rsuf').value;
      c.refreshSec = +$('#c-refresh').value;
      c.rulesText = $('#c-rules').value;
      c.view = { groupStageBy: $('#c-view').value };
      c.showKoLabels = $('#c-kolabel').checked;
      c.koRules = { mode: $('#c-komode').value, avoidSameGroup: $('#c-koavoid').checked, seedOrder: $('#c-koseed').value };
      ev.accessCode = $('#c-code').value.trim();
      toast('配置已保存');
    };
  }
  function showToastTip(k) {
    var m = { pitch: '场地显示已切换', kickoff: '开球时间显示已切换', goals: '进球队员显示已切换', tieRank: '并列名次已切换' };
    if (m[k]) toast(m[k]);
  }

  var THEMES = { cyan: '#22d3ee', blue: '#3b82f6', orange: '#fb923c', green: '#22c55e' };
  function applyTheme(k) {
    document.documentElement.style.setProperty('--cyan', THEMES[k] || THEMES.cyan);
  }

  /* ================= 操作记录 ================= */
  function renderAudit() {
    var ev = getEv(state.evId) || EVENTS[0];
    if (!ev.audit || !ev.audit.length) {
      ev.audit = [
        { at: '2026-11-27T08:30:00+08:00', action: 'score', target: 'U8 组', before: '1:0', after: '2:1' },
        { at: '2026-11-27T08:12:00+08:00', action: 'fixture', target: '第2轮', before: '-', after: '新增 2 场' },
        { at: '2026-11-26T19:40:00+08:00', action: 'import', target: 'U10 组', before: '-', after: '导入 8 队' }
      ];
    }
    var actName = { score: '改比分', fixture: '改赛程', team: '改队伍', import: '导入', draw: '抽签', config: '改配置' };
    var h = '<div class="panel"><div class="panel-h"><h2>操作记录</h2><div class="sp"></div>' +
      '<span class="hint">最近 ' + ev.audit.length + ' 条</span></div>' +
      '<div class="hint" style="margin-bottom:10px">每次改动都留痕：谁、什么时候、从什么改成什么。录错了能查出来。</div>';
    ev.audit.forEach(function (a) {
      h += '<div class="kv"><span class="k">' + (actName[a.action] || a.action) + ' · ' + esc(a.target) + '</span>' +
        '<span>' + esc(a.before) + ' → <b style="color:var(--cyan)">' + esc(a.after) + '</b> ' +
        '<span class="hint">' + esc(String(a.at).slice(5, 16).replace('T', ' ')) + '</span></span></div>';
    });
    h += '<div style="margin-top:14px"><button class="btn sm ghost" id="undoBtn">撤销最后一次改动</button></div></div>';
    app.innerHTML = h;
    $('#undoBtn').onclick = function () {
      toast('原型演示：正式版会回滚上一场比分并写入记录');
    };
  }

  /* ================= 备份 ================= */
  function renderBackup() {
    var h = '<div class="panel"><div class="panel-h"><h2>数据备份</h2><div class="sp"></div>' +
      '<button class="btn sm" id="bkNew">立即备份</button></div>' +
      '<div class="hint" style="margin-bottom:10px">每次保存前自动备份一份，保留最近 30 份。回滚前会再备份一次当前状态。</div>';
    var list = [
      { t: '2026-11-27 08:31', s: '418 KB', r: '自动（保存前）' },
      { t: '2026-11-27 07:58', s: '417 KB', r: '自动（保存前）' },
      { t: '2026-11-26 19:41', s: '412 KB', r: '手动' }
    ];
    list.forEach(function (b) {
      h += '<div class="kv"><span class="k">' + b.t + ' · ' + b.s + ' <span class="tag">' + b.r + '</span></span>' +
        '<span><button class="btn sm ghost" data-bk="' + b.t + '">回滚到这版</button></span></div>';
    });
    h += '</div>';
    app.innerHTML = h;
    $('#bkNew').onclick = function () { toast('已备份'); };
    app.querySelectorAll('[data-bk]').forEach(function (b) {
      b.onclick = function () {
        openDlg('<h3>确认回滚？</h3><p>将把赛事数据恢复到 ' + b.dataset.bk + ' 的状态。当前状态会先自动备份一份。</p>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end">' +
          '<button class="btn ghost" data-close>取消</button>' +
          '<button class="btn danger" id="bkyes">确认回滚</button></div>');
        $('#bkyes').onclick = function () { closeDlg(); toast('已回滚（原型演示）'); };
      };
    });
  }

  /* ================= 自动保存：脏检查 + 串行 + 冲突保护 ================= */
  var SNAP = {};
  var saveTimer = null;
  var RETRY = 0;
  var RETRY_TIMER = null;
  var saveChain = Promise.resolve();
  var CONFLICT = false;

  function pickPayload(ev) {
    return {
      name: ev.name, startDate: ev.startDate, endDate: ev.endDate, venue: ev.venue,
      status: ev.status, accessCode: ev.accessCode || '',
      config: ev.config, pitches: ev.pitches, groups: ev.groups, fixtures: ev.fixtures
    };
  }
  function snapshotOf(ev) { return JSON.stringify(pickPayload(ev)); }
  function markSaved(ev) { SNAP[ev.id] = snapshotOf(ev); }
  function isDirty(ev) {
    if (!ev || ev.__locked) return false;
    if (String(ev.id).indexOf('e-new') === 0) return true;
    return SNAP[ev.id] !== snapshotOf(ev);
  }
  function setSaveState(txt, cls) {
    var el = document.getElementById('saveState');
    if (!el) return;
    el.textContent = txt;
    el.className = 'save-state' + (cls ? ' ' + cls : '');
  }

  function saveOne(ev) {
    if (ev.__saving) return ev.__saving;
    var payload = pickPayload(ev);
    setSaveState('保存中…', 'saving');
    var p;
    if (String(ev.id).indexOf('e-new') === 0) {
      p = API.createEvent(payload).then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || '新建失败');
        ev.id = j.event.id;
        return API.saveEvent(Object.assign({ id: ev.id, rev: 0 }, payload));
      }).then(function (j) {
        if (!j || !j.ok) { var e = new Error('save'); e.conflict = j && j.__status === 409; throw e; }
        ev.rev = j.rev; markSaved(ev); setSaveState('已保存', 'ok');
      });
    } else {
      p = API.saveEvent(Object.assign({ id: ev.id, rev: ev.rev }, payload)).then(function (j) {
        if (j && j.__status === 409) { var e = new Error('conflict'); e.conflict = true; throw e; }
        if (!j || !j.ok) throw new Error((j && j.error) || '保存失败');
        ev.rev = j.rev; markSaved(ev); setSaveState('已保存', 'ok');
      });
    }
    ev.__saving = p.then(function (v) { ev.__saving = null; return v; },
                         function (e) { ev.__saving = null; throw e; });
    return ev.__saving;
  }

  function flushSaves() {
    if (!state.logged || CONFLICT) return saveChain;
    var dirty = EVENTS.filter(isDirty);
    if (!dirty.length) { setSaveState('已保存', 'ok'); RETRY = 0; return saveChain; }
    dirty.forEach(function (ev) {
      saveChain = saveChain.then(function () { return saveOne(ev); }).then(function () {
        RETRY = 0;
      }).catch(function (e) {
        if (e && e.conflict) {
          CONFLICT = true;
          setSaveState('有冲突，请刷新', 'err');
          toast('另一处已修改该赛事，已停止自动保存，请刷新页面');
          return;
        }
        RETRY++;
        if (RETRY <= 3) {
          setSaveState('保存失败，' + (8 * RETRY) + ' 秒后重试', 'err');
          clearTimeout(RETRY_TIMER);
          RETRY_TIMER = setTimeout(flushSaves, 8000 * RETRY);
        } else {
          setSaveState('保存失败，请检查网络后刷新', 'err');
          toast('保存多次失败，改动还在页面上，别关页面');
        }
      });
    });
    return saveChain;
  }

  /* 有未保存改动时，关页面前提醒 */
  window.addEventListener('beforeunload', function (e) {
    if (state.logged && EVENTS.some(isDirty)) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
  });

  function scheduleSave() {
    if (!state.logged || CONFLICT) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSaves, 800);
  }
  document.addEventListener('click', scheduleSave, true);
  document.addEventListener('change', scheduleSave, true);
  document.addEventListener('blur', scheduleSave, true);
  /* 初始化 */
  applyTheme('cyan');
  render();
})();





