/* 赛事工作台 · 新布局 v2（全模块） */
(function () {
  var BASE = '/league/api';
  var S = { events: [], ev: null, tab: 'sched', gi: 0, sel: null, view: 'day', setSec: 'base', pick: null, dragFid: null };

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(t) {
    var b = el('toast'); b.textContent = t; b.classList.add('on');
    clearTimeout(b._t); b._t = setTimeout(function () { b.classList.remove('on'); }, 1800);
  }
  function apiCall(p, opt) {
    return fetch(BASE + p, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, opt || {}))
      .then(function (r) { return r.json().catch(function () { return {}; }); });
  }
  function num(id) { var v = el(id).value; return v === '' ? null : +v; }

  /* ---------- 对话框 ---------- */
  function dlgOpen(html) {
    var m = el('dlgMask'); m.innerHTML = '<div class="dlg">' + html + '</div>'; m.classList.add('on');
    return m.firstChild;
  }
  function dlgClose() { var m = el('dlgMask'); m.classList.remove('on'); m.innerHTML = ''; }
  function askText(title, label, def, danger) {
    return new Promise(function (ok) {
      var box = dlgOpen('<h3>' + esc(title) + '</h3>' +
        '<div class="field"><span>' + esc(label || '') + '</span><input class="in wide" id="dIn" value="' + esc(def || '') + '"></div>' +
        '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
        '<button class="btn ' + (danger ? 'danger' : 'primary') + '" id="dOk">确定</button></div>');
      box.querySelector('#dCancel').onclick = function () { dlgClose(); ok(null); };
      function done(v) { dlgClose(); ok(v); }
      box.querySelector('#dOk').onclick = function () { done(box.querySelector('#dIn').value.trim()); };
      box.querySelector('#dIn').addEventListener('keydown', function (e) { if (e.key === 'Enter') done(box.querySelector('#dIn').value.trim()); });
      box.querySelector('#dIn').focus();
    });
  }
  function askTextarea(title, label) {
    return new Promise(function (ok) {
      var box = dlgOpen('<h3>' + esc(title) + '</h3>' +
        '<div class="hint" style="margin-bottom:8px">' + esc(label || '') + '</div>' +
        '<textarea id="dTa" style="width:100%;height:180px;border-radius:8px;border:1px solid var(--line);background:var(--card2);color:var(--txt);padding:10px;font:13px var(--sans)"></textarea>' +
        '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
        '<button class="btn primary" id="dOk">导入</button></div>');
      box.querySelector('#dCancel').onclick = function () { dlgClose(); ok(null); };
      box.querySelector('#dOk').onclick = function () { dlgClose(); ok(box.querySelector('#dTa').value); };
    });
  }
  function askConfirm(title, html, danger) {
    return new Promise(function (ok) {
      var box = dlgOpen('<h3>' + esc(title) + '</h3><div style="font-size:13px;line-height:1.7">' + html + '</div>' +
        '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
        '<button class="btn ' + (danger ? 'danger' : 'primary') + '" id="dOk">确定</button></div>');
      box.querySelector('#dCancel').onclick = function () { dlgClose(); ok(false); };
      box.querySelector('#dOk').onclick = function () { dlgClose(); ok(true); };
    });
  }

  /* ---------- 登录与加载 ---------- */
  function boot() {
    apiCall('/admin/events').then(function (j) {
      if (j && j.ok) start(); else el('mask').classList.add('on');
    }).catch(function () { el('mask').classList.add('on'); });
    el('btnLogin').onclick = function () {
      apiCall('/login', { method: 'POST', body: JSON.stringify({ password: el('pwd').value }) }).then(function (j) {
        if (j && j.ok) { el('mask').classList.remove('on'); start(); }
        else el('tip').textContent = (j && j.error) || '密码不对';
      });
    };
  }

  function start() {
    apiCall('/admin/events').then(function (j) {
      S.events = (j && j.events) || [];
      if (!S.events.length) { el('main').innerHTML = '<div class="empty"><div class="ico"></div><div>还没有赛事</div></div>'; return; }
      renderEvMenu();
      loadEvent(S.events[0].id);
    });
  }

  function loadEvent(id) {
    return apiCall('/admin/events/' + id).then(function (raw) {
      S.ev = norm(raw.event || raw); S.sel = null; S.pick = null;
      el('evCur').textContent = S.ev.name;
      el('evCurTag').textContent = S.ev.status === 'ongoing' ? '进行中' : S.ev.status === 'finished' ? '已结束' : '草稿';
      el('evCurTag').style.color = S.ev.status === 'ongoing' ? 'var(--green)' : S.ev.status === 'finished' ? 'var(--dim)' : 'var(--amber)';
      renderEvMenu();
      var stTxt = S.ev.status === 'ongoing' ? '已上线' : (S.ev.status === 'finished' ? '已结束' : '草稿');
      var dirtyNote = S.ev.dirty && S.ev.status !== 'draft';
      el('evState').textContent = stTxt + (dirtyNote ? ' · 有改动未发布' : '');
      el('evState').className = 'tag ' + ((S.ev.status === 'ongoing' || S.ev.status === 'finished') && !dirtyNote ? (S.ev.status === 'ongoing' ? 'green' : '') : 'amber');
      var evdot = document.querySelector('#evPick .evdot');
      if (evdot) evdot.className = 'evdot' + (S.ev.status === 'finished' ? ' dim' : (S.ev.status === 'draft' || dirtyNote ? ' amber' : ''));
      renderRail(); render();
    });
  }

  function norm(ev) {
    ev.config = ev.config || {};
    ev.config.sched = ev.config.sched || {};
    ev.groups = ev.groups || [];
    ev.fixtures = ev.fixtures || [];
    ev.pitches = ev.pitches || [];
    return ev;
  }
  function gi() { return Math.min(S.gi, (S.ev.groups || []).length - 1); }
  function group() { return S.ev.groups[gi()]; }
  function teamName(id) {
    if (!id) return '待定';
    for (var i = 0; i < S.ev.groups.length; i++) {
      var ts = S.ev.groups[i].teams || [];
      for (var j = 0; j < ts.length; j++) if (ts[j].id === id) return ts[j].name;
    }
    return '待定';
  }
  function groupNameOf(gid) {
    for (var i = 0; i < (S.ev.groups || []).length; i++) if (S.ev.groups[i].id === gid) return S.ev.groups[i].name;
    return '';
  }

  function mutateEvent(fn, okMsg) {
    return apiCall('/admin/events/' + S.ev.id).then(function (raw) {
      var cur = norm(raw.event || raw);
      fn(cur);
      return API.saveEvent(cur).then(function (j) {
        if (!(j && j.ok)) { toast((j && j.error) || '保存失败'); return; }
        if (okMsg) toast(okMsg);
        return loadEvent(S.ev.id);
      });
    });
  }

  /* ---------- 组别与导入（空态/队伍页共用） ---------- */
  function deleteEventFlow() {
    if (!S.ev) return;
    askText('删除赛事', '将永久删除「' + S.ev.name + '」。输入「删除」二字以确认', '', true).then(function (v) {
      if (v === null || v === undefined) return;
      if (v.trim() !== '删除') { toast('请输入「删除」二字以确认'); return; }
      apiCall('/admin/events/' + S.ev.id, { method: 'DELETE' }).then(function (j) {
        if (j && j.ok) {
          toast('已删除');
          S.ev = null;
          S.sel = null;
          start();
        } else if (j && j.error && (j.error.indexOf('登录') >= 0 || j.error.indexOf('auth') >= 0)) {
          toast('登录已过期——请刷新页面重新登录后再删');
        } else {
          toast('删除失败' + (j && j.error ? '：' + j.error : '') + '，如反复失败请刷新页面后重试');
        }
      }).catch(function () {
        toast('网络错误，删除未执行——请刷新页面重试');
      });
    });
  }

  function downloadTemplate() {
    var rows = ['组别,队名'];
    var g0 = (S.ev.groups || [])[0];
    var gn = g0 ? g0.name : '一年级';
    rows.push(gn + ',一1班', gn + ',一2班', gn + ',一3班', gn + ',一4班');
    rows.push('二年级,二1班', '二年级,二2班');
    var csv = '\ufeff' + rows.join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a2 = document.createElement('a');
    a2.href = URL.createObjectURL(blob);
    a2.download = '队伍导入模板.csv';
    document.body.appendChild(a2);
    a2.click();
    document.body.removeChild(a2);
    setTimeout(function () { URL.revokeObjectURL(a2.href); }, 1500);
    toast('模板已下载（组别,队名）');
  }

  function addGroupDialog() {
    askText('添加组别', '组别名称（如：一年级）', '').then(function (v) {
      if (!v) return;
      mutateEvent(function (cur) {
        cur.groups = cur.groups || [];
        cur.groups.push({ id: 'g' + Date.now(), name: v, teams: [] });
        S.gi = cur.groups.length - 1;
      }, '组别已添加');
    });
  }
  function importDialog() {
    askTextarea('批量导入队伍', '一行一个：组别,队名（组别不存在会自动创建）；只写队名则导入当前组').then(function (v) {
      if (v == null) return;
      var rows = v.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) {
        var pr = l.split(/[,，\t]/).map(function (x) { return x.trim(); });
        if (pr.length === 1) return { group: (S.ev.groups || [])[gi()] ? S.ev.groups[gi()].name : '未分组', team: pr[0] };
        return { group: pr[0], team: pr[1] };
      });
      apiCall('/admin/import', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, rows: rows }) }).then(function (j) {
        toast(j && j.ok ? '已导入' : '导入失败');
        loadEvent(S.ev.id);
      });
    });
  }

  /* ---------- 新建赛事 ---------- */
  function renderEvMenu() {
    var box = el('evMenu');
    if (!box) return;
    box.innerHTML = S.events.map(function (e) {
      var cur = S.ev && S.ev.id === e.id;
      var tag = e.status === 'ongoing' ? '进行中' : e.status === 'finished' ? '已结束' : '草稿';
      return '<div class="evitem' + (cur ? ' cur' : '') + '" data-ev="' + e.id + '">' +
        '<span class="nm">' + esc(e.name) + '</span><span class="tg">' + tag + '</span></div>';
    }).join('') +
      '<div class="evitem newm" data-ev="__new">＋ 新建赛事…</div>';
    box.querySelectorAll('[data-ev]').forEach(function (it) {
      it.onclick = function () {
        el('evMenu').classList.remove('on');
        el('evPick').classList.remove('on');
        var v = it.getAttribute('data-ev');
        if (v === '__new') { showCreate(); return; }
        loadEvent(v);
      };
    });
  }

  function showCreate() {
    var prev = S.ev ? S.ev.id : (S.events[0] || {}).id;
    var box = dlgOpen('<h3>新建赛事</h3>' +
      '<div class="field"><span>赛事名</span><input class="in wide" id="cN" placeholder="如：2026 校内足球赛"></div>' +
      '<div class="field"><span>开始日期</span><input class="in wide" id="cS" type="date"></div>' +
      '<div class="field"><span>结束日期</span><input class="in wide" id="cE" type="date"></div>' +
      '<div class="field"><span>地点</span><input class="in wide" id="cV"></div>' +
      '<div class="field"><span>口令</span><input class="in wide" id="cC" placeholder="留空 = 不设口令"></div>' +
      '<div class="field"><span>赛制编排</span><select class="in wide" id="cFmtN">' +
      '<option value="group" selected>分组循环 + 淘汰赛</option>' +
      '<option value="double">主客双循环</option>' +
      '<option value="swiss">瑞士轮</option></select></div>' +
      '<div class="field"><span>淘汰赛落位</span><select class="in wide" id="cKoN">' +
      '<option value="rank" selected>按排名交叉（小组赛打完手动生成）</option>' +
      '<option value="draw">领队抽签落位</option>' +
      '<option value="double">双败淘汰（输一场进败者组）</option></select></div>' +
      '<label class="kv" style="border:0;gap:8px;margin-top:10px"><input type="checkbox" id="cAuto" checked> 创建后自动上线并发布（观众端立即可见）</label>' +
      '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
      '<button class="btn primary" id="dGo">创建赛事</button></div>');
    box.querySelector('#dCancel').onclick = function () {
      dlgClose();
      if (prev) el('evSel').value = prev;
    };
    box.querySelector('#dGo').onclick = function () {
      var name = box.querySelector('#cN').value.trim();
      if (!name) { toast('先给赛事起个名字'); return; }
      var btn = box.querySelector('#dGo'); btn.disabled = true; btn.textContent = '创建中…';
      apiCall('/admin/events', { method: 'POST', body: JSON.stringify({
        name: name,
        startDate: box.querySelector('#cS').value,
        endDate: box.querySelector('#cE').value,
        venue: box.querySelector('#cV').value.trim(),
        accessCode: box.querySelector('#cC').value.trim()
      }) }).then(function (j) {
        if (!(j && j.ok)) { btn.disabled = false; btn.textContent = '创建赛事'; toast((j && j.error) || '创建失败'); return; }
        var newId = j.event.id;
        var go = function () { dlgClose(); toast('赛事已创建'); start(); loadEvent(newId); };
        var applyCfg = function () {
          return apiCall('/admin/events/' + newId).then(function (raw) {
            var cur = norm(raw.event || raw);
            cur.config.format = box.querySelector('#cFmtN').value;
            cur.config.koRules = Object.assign({}, cur.config.koRules || {}, { mode: box.querySelector('#cKoN').value });
            return API.saveEvent(cur);
          });
        };
        if (box.querySelector('#cAuto').checked) {
          applyCfg().then(function () { return apiCall('/admin/events/' + newId + '/publish', { method: 'POST', body: '{}' }); }).then(go, go);
        } else { applyCfg().then(go, go); }
      });
    };
  }

  /* ---------- 左栏 ---------- */
  function renderRail() {
    var box = el('groupList');
    box.innerHTML = (S.ev.groups || []).map(function (g, i) {
      return '<a data-gi="' + i + '" class="' + (i === gi() ? 'on' : '') + '">' + esc(g.name) +
        '<span class="n">' + (g.teams || []).length + ' 队</span></a>';
    }).join('');
    box.querySelectorAll('[data-gi]').forEach(function (a) {
      a.onclick = function () { S.gi = +a.getAttribute('data-gi'); S.sel = null; S.pick = null; renderRail(); render(); };
    });
    var mg = el('mGroup');
    if (mg) {
      mg.innerHTML = (S.ev.groups || []).map(function (g, i) {
        return '<option value="' + i + '"' + (i === gi() ? ' selected' : '') + '>' + esc(g.name) + '</option>';
      }).join('');
      mg.onchange = function () { S.gi = +mg.value; S.sel = null; renderRail(); render(); };
    }
    syncTabs();
  }
  function syncTabs() {
    document.querySelectorAll('#rail a[data-tab], #mTabs [data-tab]').forEach(function (x) {
      x.classList.toggle('on', x.getAttribute('data-tab') === S.tab);
    });
  }

  /* ---------- 分发 ---------- */
  function render() {
    if (!S.ev) return;
    var mn = el('main'), st = mn ? mn.scrollTop : 0;
    if (!(S.ev.groups || []).length) {
      el('main').innerHTML = '<div class="empty"><div class="ico"></div><div>该赛事还没有年龄组</div>' +
        '<div class="btnrow" style="justify-content:center;margin-top:8px">' +
        '<button class="btn primary" id="eAddG">＋ 添加组别</button>' +
        '<button class="btn" id="eImp">批量导入队伍（可同时建组）</button>' +
        '<button class="btn" id="eTpl">下载导入模板</button></div>' +
        '<div class="hint" style="margin-top:10px">批量导入格式：组别,队名（一行一个）</div>' +
        '<div style="margin-top:26px"><button class="btn danger" id="eDel">删除这个赛事</button></div></div>';
      el('side').innerHTML = '';
      el('eAddG').onclick = function () { addGroupDialog(); };
      el('eImp').onclick = function () { importDialog(); };
      el('eTpl').onclick = downloadTemplate;
      el('eDel').onclick = deleteEventFlow;
      return;
    }
    if (S.tab === 'sched') renderSched();
    else if (S.tab === 'home') renderHome();
    else if (S.tab === 'all') renderAll();
    else if (S.tab === 'teams') renderTeams();
    else if (S.tab === 'draw') renderDraw();
    else if (S.tab === 'conf') renderConf();
    document.body.classList.toggle('picking', !!S.pick);
    if (mn) mn.scrollTop = st;
  }

  /* ---------- 概览 ---------- */
  function renderHome() {
    var g = group();
    var fx = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var done = fx.filter(function (f) { return f.status === 'finished'; }).length;
    var noTime = fx.filter(function (f) { return !f.kickoff; }).length;
    el('main').innerHTML = '<div class="stats">' +
      '<div class="stat"><b>' + (g.teams || []).length + '</b><span>队伍</span></div>' +
      '<div class="stat"><b>' + fx.length + '</b><span>场次</span></div>' +
      '<div class="stat ok"><b>' + done + '</b><span>完赛</span></div>' +
      '<div class="stat warn"><b>' + noTime + '</b><span>未排时间</span></div></div>' +
      '<div class="panel"><div class="p-h">接下来做什么</div><div class="p-b" id="todoBox"></div></div>' +
      '<div class="panel"><div class="p-h">积分榜 <span class="hint">' + esc(g.name) + '</span></div><div class="p-b" id="rankBox"><div class="hint">加载中…</div></div></div>';

    var todos = [];
    if (!(g.draw && g.draw.locked)) todos.push(['去抽签页抽签并锁定分组', 'draw']);
    if (noTime) todos.push(['有 ' + noTime + ' 场没排时间场地', 'sched']);
    if (fx.length && done < fx.length) todos.push(['小组赛还剩 ' + (fx.length - done) + ' 场没打完', 'sched']);
    el('todoBox').innerHTML = todos.length
      ? todos.map(function (t) { return '<div class="todo" data-go="' + t[1] + '"><span class="dot"></span>' + esc(t[0]) + '</div>'; }).join('')
      : '<div class="hint">暂无待办</div>';
    el('todoBox').querySelectorAll('[data-go]').forEach(function (x) {
      x.onclick = function () { S.tab = x.getAttribute('data-go'); syncTabs(); render(); };
    });
    fillRank();
  }

  function fillRank() {
    var box = el('rankBox');
    if (!box) return;
    apiCall('/admin/standings?event=' + encodeURIComponent(S.ev.id)).then(function (j) {
      if (!j || !j.ok) { box.innerHTML = '<div class="hint">读取失败</div>'; return; }
      var g = group();
      if (!g) { box.innerHTML = '<div class="hint">还没有年龄组</div>'; return; }
      var data = (j.standings || {})[g.id];
      if (!data) { box.innerHTML = '<div class="hint">该组暂无数据</div>'; return; }
      var html = '';
      data.groups.forEach(function (sec) {
        if (!sec.rows.length) return;
        html += '<div class="rank-sec">' + (sec.key ? sec.key + ' 组' : '全部') + '</div>';
        html += '<div class="rk h"><span>队伍</span><span>赛</span><span>净</span><span>进</span><span>分</span></div>';
        sec.rows.forEach(function (r) {
          html += '<div class="rk"><span>' + esc(r.team.name) + '</span><span>' + r.p + '</span><span>' + r.gd + '</span><span>' + r.gf + '</span><span class="pt">' + r.pts + '</span></div>';
        });
      });
      box.innerHTML = html || '<div class="hint">还没有比赛数据</div>';
    });
  }

  /* ---------- 队伍 ---------- */
  function renderTeams() {
    var g = group();
    var html = '<div class="main-h"><div><h1>' + esc(g.name) + ' · 队伍</h1><div class="sub">' +
      (g.teams || []).length + ' 支队伍' + (g.pots ? ' · 分档已开启' : '') + '</div></div><div class="sp" style="flex:1"></div>' +
      '<button class="btn" id="tAddG">＋ 加组别</button>' +
      '<button class="btn" id="tTpl">下载模板</button>' +
      '<button class="btn" id="tPot">' + (g.pots ? '关闭分档' : '开启分档') + '</button>' +
      '<button class="btn" id="tImp">批量导入</button>' +
      '<button class="btn" id="tDelGroup">删除该组</button>' +
      '<button class="btn primary" id="tAdd">＋ 加队伍</button></div>';

    html += '<div class="table">';
    (g.teams || []).forEach(function (t) {
      html += '<div class="tr" data-tid="' + t.id + '">' +
        '<span class="slotc">' + (t.slot ? '<b class="on">' + esc(t.slot) + '</b>' : '<span class="dim">—</span>') + '</span>' +
        '<span class="tname">' + esc(t.name) + '</span>' +
        (g.pots ? '<select class="in" data-pot="' + t.id + '" style="width:88px">' +
          [['', '未分档'], ['A', 'A 档'], ['B', 'B 档']].map(function (o) {
            return '<option value="' + o[0] + '"' + ((t.pot || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select>' : '<span></span>') +
        '<span class="ops"><button class="btn sm" data-ren="' + t.id + '">改名</button>' +
        '<button class="btn sm danger" data-del="' + t.id + '">删除</button></span></div>';
    });
    if (!(g.teams || []).length) html += '<div class="empty"><div class="ico"></div><div>还没有队伍，点右上「＋ 加队伍」或「批量导入」</div></div>';
    html += '</div>';
    el('main').innerHTML = html;

    el('tAddG').onclick = function () { addGroupDialog(); };
    el('tTpl').onclick = downloadTemplate;
    el('tAdd').onclick = function () {
      askText('加队伍', '队伍名称', '').then(function (v) {
        if (!v) return;
        mutateEvent(function (cur) {
          var gg = cur.groups[gi()];
          gg.teams = gg.teams || [];
          gg.teams.push({ id: 't' + Date.now() + Math.floor(Math.random() * 99), name: v });
        }, '已添加');
      });
    };
    el('tImp').onclick = function () {
      askTextarea('批量导入队伍', '一行一个：队名　或　组别,队名（可一次导入多个年龄组）').then(function (v) {
        if (v == null) return;
        var rows = v.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) {
          var p = l.split(/[,，\t]/).map(function (x) { return x.trim(); });
          if (p.length === 1) return { group: group().name, team: p[0] };
          return { group: p[0], team: p[1] };
        });
        apiCall('/admin/import', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, rows: rows }) }).then(function (j) {
          toast(j && j.ok ? '已导入' : '导入失败');
          loadEvent(S.ev.id);
        });
      });
    };
    el('tPot').onclick = function () {
      mutateEvent(function (cur) { cur.groups[gi()].pots = !cur.groups[gi()].pots; }, group().pots ? '已关闭分档' : '已开启分档');
    };
    el('tDelGroup').onclick = function () {
      askConfirm('删除该组', '将删除 <b>' + esc(group().name) + '</b> 及其全部队伍和场次，删除前自动备份。', true).then(function (y) {
        if (!y) return;
        mutateEvent(function (cur) { cur.groups.splice(gi(), 1); S.gi = 0; }, '已删除');
      });
    };
    el('main').querySelectorAll('[data-ren]').forEach(function (b) {
      b.onclick = function () {
        var tid = b.getAttribute('data-ren');
        var t = group().teams.filter(function (x) { return x.id === tid; })[0];
        askText('改队名', '队伍名称', t.name).then(function (v) {
          if (!v || v === t.name) return;
          mutateEvent(function (cur) {
            var t2 = cur.groups[gi()].teams.filter(function (x) { return x.id === tid; })[0];
            t2.name = v;
          }, '已改名');
        });
      };
    });
    el('main').querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var tid = b.getAttribute('data-del');
        askConfirm('删除队伍', '删除后该队从所有场次中移除，确定？', true).then(function (y) {
          if (!y) return;
          mutateEvent(function (cur) {
            var gg = cur.groups[gi()];
            gg.teams = gg.teams.filter(function (x) { return x.id !== tid; });
          }, '已删除');
        });
      };
    });
    el('main').querySelectorAll('[data-pot]').forEach(function (sel) {
      sel.onchange = function () {
        var tid = sel.getAttribute('data-pot');
        mutateEvent(function (cur) {
          var t2 = cur.groups[gi()].teams.filter(function (x) { return x.id === tid; })[0];
          t2.pot = sel.value || null;
        }, '分档已保存');
      };
    });
  }

  /* ---------- 抽签 ---------- */
  function renderDraw() {
    var g = group();
    var koM = (g.koMode != null ? g.koMode : (((S.ev.config.koRules || {}).mode) || 'rank'));
    var placed = (g.teams || []).filter(function (t) { return !!t.slot; }).length;
    var locked = !!(g.draw && g.draw.locked);
    var koR = S.ev.config.koRules || {};
    var mode = koR.mode || 'rank';
    var html = '<div class="main-h"><div><h1>' + esc(g.name) + ' · 抽签</h1><div class="sub">' +
      (g.teams || []).length + ' 队 · 已落位 ' + placed + (locked ? ' · 已锁定' : ' · 未锁定') + '</div></div></div>';

    html += '<div class="panel"><div class="p-h">小组抽签</div><div class="p-b">' +
      '<div class="btnrow" style="margin-bottom:8px">' +
      '<button class="btn primary" id="dRand"' + (locked ? ' disabled' : '') + '>随机抽签</button>' +
      (g.pots ? '<button class="btn" id="dPot"' + (locked ? ' disabled' : '') + '>按档抽签</button>' : '') +
      '<button class="btn" id="dFill">补齐未抽</button>' +
      '<button class="btn" id="dRefresh">刷新落位</button>' +
      '<button class="btn" id="dClear">清空落位</button>' +
      '<button class="btn ' + (locked ? '' : 'primary') + '" id="dLock">' + (locked ? '解锁分组' : '锁定分组并生成赛程') + '</button>' +
      '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px 26px;align-items:flex-end">' +
      '<div><div class="hint" style="margin-bottom:4px">分成几组</div>' +
      '<input class="in" id="dCount" type="number" min="1" max="99" value="' + (g.groupCount == null ? 1 : g.groupCount) + '" style="width:80px"></div>' +
      '<div><div class="hint" style="margin-bottom:4px">循环方式（仅本组）</div>' +
      '<select class="in" id="dRc" style="width:170px">' +
      '<option value="1"' + (g.rounds === 2 ? '' : ' selected') + '>单循环（各打一场）</option>' +
      '<option value="2"' + (g.rounds === 2 ? ' selected' : '') + '>主客双循环（互打两场）</option></select></div>' +
      '<div><div class="hint" style="margin-bottom:4px">出线名额（每小组各出几支）</div>' +
      '<input class="in" id="dAdv" type="number" min="0" max="8" value="' + (g.advance == null ? 2 : g.advance) + '" style="width:80px">' +
      '<span class="hint" style="margin-left:6px">0 = 不出线（纯循环）</span></div>' +
      '</div>' +
      '<div class="field" style="margin-top:14px;width:100%"><span style="white-space:nowrap">领队链接</span><input class="in wide readonly" readonly id="dUrl" value="' +
      esc(location.origin + '/league/draw.html?e=' + S.ev.id + '&g=' + g.id) + '">' +
      '<button class="btn sm" id="dCopy">复制</button></div>' +
      '<div class="hint" style="margin-top:10px;margin-bottom:8px">分组预览（示意，每次随机都不同，正式以「随机抽签」为准）</div>' +
      '<div id="dPrevBox" style="min-height:240px;max-height:420px;overflow-y:auto"></div>' +
      '</div></div>';

    html += '<div class="panel"><div class="p-h">淘汰赛 <span class="hint">仅限本年龄组</span></div><div class="p-b">' +
      '<div class="field"' + ((g.advance || 0) === 0 ? ' style="display:none"' : '') + '><span>出线后落位（仅本组）</span><select class="in wide" id="kMode">' +
      '<option value="rank"' + (koM === 'rank' ? ' selected' : '') + '>按排名交叉（打完手动生成）</option>' +
      '<option value="draw"' + (koM === 'draw' ? ' selected' : '') + '>领队抽签落位（抽满后手动生成）</option>' +
      '<option value="double"' + (koM === 'double' ? ' selected' : '') + '>双败淘汰（输一场进败者组，输两场淘汰）</option>' +
      '</select></div>' +
      '<div class="field"><span>选项</span>' +
      '<label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" id="kAvoid"' + (((S.ev.config.koRules || {}).avoidSameGroup === false) ? '' : ' checked') + '> 半决赛同组回避</label>' +
      '<label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" id="kThird"' + (((S.ev.config.koRules || {}).hasThird === false) ? '' : ' checked') + '> 打季军赛</label></div>' +
      '<div class="btnrow" id="koBtns"></div>' +
      '<div id="koPrevBox" style="margin-top:12px"></div></div></div>';

    el('main').innerHTML = html;

    function randomSlots(byPot, count) {
      var ts = (g.teams || []).slice();
      var slots = {};
      function letterFor(i) { var t = ''; i++; while (i > 0) { var m = (i - 1) % 26; t = String.fromCharCode(65 + m) + t; i = Math.floor((i - 1) / 26); } return t; }
      var nG = Math.max(2, Math.min(99, count || g.groupCount || 2)); var per = Math.ceil(ts.length / nG);
      if (byPot && g.pots) {
        var pots = {};
        ts.forEach(function (t) { (pots[t.pot || 'C'] = pots[t.pot || 'C'] || []).push(t); });
        Object.keys(pots).sort().forEach(function (k) {
          var arr = pots[k].sort(function () { return Math.random() - 0.5; });
          var li = 0, si = 1;
          arr.forEach(function (t) {
            var L = letterFor(li % nG);
            slots[t.id] = L + si;
            li++; if (li % nG === 0) si++;
          });
        });
      } else {
        for (var i = ts.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var tmp = ts[i]; ts[i] = ts[j]; ts[j] = tmp; }
        ts.forEach(function (t, i) { slots[t.id] = letterFor(Math.floor(i / per)) + (i % per + 1); });
      }
      return slots;
    }
    function doDraw(byPot) {
      apiCall('/admin/draw', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, slots: randomSlots(byPot, +el('dCount').value) }) }).then(function (j) {
        if (j && j.ok) { toast('抽签完成'); loadEvent(S.ev.id); } else toast('抽签失败');
      });
    }
    el('dRand').onclick = function () {
      saveCount().then(function () { doDraw(false); })
        .catch(function (e) { toast(e.message || '保存失败'); });
    };
    if (el('dPot')) el('dPot').onclick = function () {
      saveCount().then(function () { doDraw(true); })
        .catch(function (e) { toast(e.message || '保存失败'); });
    };
    el('dFill').onclick = function () {
      apiCall('/admin/draw/fill', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: g.id }) }).then(function (j) {
        toast(j && j.ok ? '已补齐' : '补齐失败'); loadEvent(S.ev.id);
      });
    };
    el('dClear').onclick = function () {
      askConfirm('清空落位', '清空该组全部落位和 A/B 分组（已生成的赛程保留）。确定？', true).then(function (y) {
        if (!y) return;
        mutateEvent(function (cur) {
          var gg = cur.groups[gi()];
          cur.fixtures = (cur.fixtures || []).filter(function (f) { return !(f.autoKo && f.groupId === gg.id); });
          gg.subGroups = [];
          gg.draw = Object.assign({}, gg.draw, { locked: false });
          (gg.teams || []).forEach(function (t) { delete t.slot; });
        }, '已清空落位及该组淘汰赛');
      });
    };
    el('dLock').onclick = function () {
      var cur = group();
      var willLock = !(cur.draw && cur.draw.locked);
      if (!willLock) {
        mutateEvent(function (c) { c.groups[gi()].draw = Object.assign({}, c.groups[gi()].draw, { locked: false }); }, '已解锁');
        return;
      }
      if (!(cur.teams || []).some(function (t) { return !!t.slot; })) { toast('先抽签落位，再锁定'); return; }
      apiCall('/admin/draw/lock', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: cur.id }) }).then(function (j) {
        if (j && j.ok) { toast('已锁定并生成 ' + j.created + ' 场'); loadEvent(S.ev.id); }
        else toast((j && j.error) || '失败');
      });
    };
    el('dRc').onchange = function () {
      var v2 = +el('dRc').value === 2 ? 2 : 1;
      mutateEvent(function (cur) { cur.groups[gi()].rounds = v2; }, v2 === 2 ? '本组改为主客双循环' : '本组改为单循环');
    };
    el('dAdv').onchange = function () {
      var v = Math.max(0, Math.min(8, +el('dAdv').value || 0));
      mutateEvent(function (cur) { cur.groups[gi()].advance = v; }, '出线名额已保存');
    };
    el('dCopy').onclick = function () {
      var inp = el('dUrl'); inp.select();
      try { document.execCommand('copy'); toast('已复制'); } catch (e2) { toast('请手动复制'); }
    };

    /* 静默保存分组数（串行队列，防并发 409）；抽签前必须先走这个 */
    var saveChain = Promise.resolve();
    function saveCount() {
      saveChain = saveChain.then(function () {
        var v = Math.max(1, Math.min(99, +el('dCount').value || 1));
        el('dCount').value = v;
        return apiCall('/admin/events/' + S.ev.id).then(function (raw) {
        if (!(raw && raw.event)) throw new Error('保存失败');
          var cur = norm(raw.event || raw);
          cur.groups[gi()].groupCount = v;
          return API.saveEvent(cur).then(function (j) {
            if (j && j.ok) { S.ev.groups[gi()].groupCount = v; return v; }
            throw new Error((j && j.error) || '保存失败');
          });
        });
      });
      return saveChain;
    }
    el('dCount').onchange = function () {
      saveCount().then(function (v) { toast('分组数已保存：' + v + ' 组'); drawPreview(); })
        .catch(function (e) { toast(e.message || '保存失败'); });
    };
    function drawPreview() {
      var nG = Math.max(1, Math.min(99, +el('dCount').value || (g.groupCount || 1)));
      var ts = (g.teams || []);
      var bySlot = {};
      ts.forEach(function (t) { if (t.slot) bySlot[t.slot] = t; });
      var placedCount = Object.keys(bySlot).length;
      function letterFor(i) { var t = ''; i++; while (i > 0) { var m = (i - 1) % 26; t = String.fromCharCode(65 + m) + t; i = Math.floor((i - 1) / 26); } return t; }
      var base = Math.floor(ts.length / nG), rem = ts.length % nG;
      var html = '<div class="hint" style="margin-bottom:10px">落位进度：' + placedCount + ' / ' + ts.length + ' 已抽' + (g.draw && g.draw.locked ? ' · 已锁定' : '') + ' <button class="btn sm" id="dRefresh" style="margin-left:8px">刷新</button></div>';
      for (var gi = 0; gi < nG; gi++) {
        var L = letterFor(gi);
        var cnt = base + (gi < rem ? 1 : 0);
        html += '<div style="margin-bottom:12px"><b style="color:var(--cyan)">' + L + ' 组</b>' +
          '<div class="slot-grid2">';
        for (var si = 1; si <= 4; si++) {
          var tag = L + si;
          var t = bySlot[tag];
          if (si <= cnt && t) {
            html += '<div class="slot2 filled"><div class="k">' + esc(tag) + '</div><div class="v">' + esc(t.name) + '</div><div class="t">已抽</div></div>';
          } else if (si <= cnt) {
            html += '<div class="slot2"><div class="k">' + esc(tag) + '</div><div class="v wait">未抽</div><div class="t">待领队抽签</div></div>';
          } else {
            html += '<div class="slot2 ghost"><div class="k">&nbsp;</div><div class="v">&nbsp;</div><div class="t">&nbsp;</div></div>';
          }
        }
        html += '</div></div>';
      }
      var box = el('dPrevBox'); if (!box) return;
      box.innerHTML = html;
      var rf = el('dRefresh');
      if (rf) rf.onclick = function () { loadEvent(S.ev.id); };
    }
    el('kMode').onchange = function () {
      mutateEvent(function (cur) {
        cur.groups[gi()].koMode = el('kMode').value;
      }, '本组落位方式已保存').then(function () { render(); });
    };
    el('kAvoid').onchange = function () {
      mutateEvent(function (cur) { cur.config.koRules = cur.config.koRules || {}; cur.config.koRules.avoidSameGroup = el('kAvoid').checked; }, '同组回避已保存');
    };
    el('kThird').onchange = function () {
      mutateEvent(function (cur) { cur.config.koRules = cur.config.koRules || {}; cur.config.koRules.hasThird = el('kThird').checked; }, el('kThird').checked ? '已开启季军赛' : '已关闭季军赛（重建后生效）');
    };
    renderKoButtons();
    koPreview();
    drawPreview();
  }

  function renderKoButtons() {
    var g = group();
    var mode = (g.koMode != null ? g.koMode : (((S.ev.config.koRules || {}).mode) || 'rank'));
    var box = el('koBtns');
    if (!box) return;
      if (mode === 'double') {
        var gfx3 = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
        var gd3 = !!(g.draw && g.draw.locked) && gfx3.length > 0 && gfx3.every(function (f) { return f.status === 'finished'; });
        box.innerHTML = '<div class="hint" style="align-self:center;margin-right:10px">双败淘汰（输一场进败者组，输两场淘汰）</div>' +
          '<button class="btn primary" id="kGenD"' + (gd3 ? '' : ' disabled') + '>生成双败淘汰赛（按排名）</button>' +
          '<button class="btn" id="kPrev">预览对阵</button>';
        el('kPrev').onclick = koPreview;
        el('kGenD').onclick = function () {
          askConfirm('生成双败淘汰赛', '将清掉该组现有淘汰赛场次（含比分）并按排名重新生成，确定？', true).then(function (y) {
            if (!y) return;
            apiCall('/admin/ko/auto', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: g.id, advance: (g.advance || 0) === 0 ? 2 : (g.advance || 2), mode: 'double' }) }).then(function (j) {
              toast(j && j.ok ? '已生成 ' + j.created + ' 场' : ((j && j.error) || '生成失败'));
              loadEvent(S.ev.id);
            });
          });
        };
        return;
      }
    if (mode === 'rank') {
      var gfx = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
      var groupDone = !!(g.draw && g.draw.locked) && gfx.length > 0 && gfx.every(function (f) { return f.status === 'finished'; });

      if ((g.advance || 0) === 0) {
        box.innerHTML = '<div class="hint" style="align-self:center">纯循环赛制：不出线，全部场次打完按积分定名次</div>';
        return;
      }
      box.innerHTML = '<button class="btn primary" id="kGen"' + (groupDone ? '' : ' disabled') + '>重建淘汰赛（按排名）</button>' +
        '<button class="btn" id="kPrev">预览对阵</button>' +
        '<span class="hint" style="align-self:center">小组赛全部完赛后自动生成</span>';
      el('kPrev').onclick = koPreview;
      el('kGen').onclick = function () {
        askConfirm('重建淘汰赛', '将清掉该组现有淘汰赛场次（含比分）并重新生成，确定？', true).then(function (y) {
          if (!y) return;
          apiCall('/admin/ko/auto', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: g.id, advance: g.advance || 2, avoidSameGroup: (S.ev.config.koRules || {}).avoidSameGroup !== false }) }).then(function (j) {
            toast(j && j.ok ? '已生成 ' + j.created + ' 场' : ((j && j.error) || '生成失败'));
            loadEvent(S.ev.id);
          });
        });
      };
    } else {
      var gfx2 = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
      var groupDone2 = !!(g.draw && g.draw.locked) && gfx2.length > 0 && gfx2.every(function (f) { return f.status === 'finished'; });
      box.innerHTML = '<button class="btn primary" id="kRand"' + (groupDone2 ? '' : ' disabled') + '>随机抽签（生成赛程）</button>' +
        '<button class="btn" id="kLink">复制领队抽签链接</button>' +
        '<button class="btn" id="kPrev">预览对阵</button>' +
        '<span class="hint" id="kProg" style="align-self:center">抽签进度加载中…</span>' +
        '<button class="btn" id="kApply">生成赛程（按抽签结果）</button>';
      el('kPrev').onclick = koPreview;
      el('kRand').onclick = function () {
        askConfirm('随机抽签', '将清掉该组现有淘汰赛，按随机对阵重新生成（相当于领队全部随机落位），确定？', true).then(function (y) {
          if (!y) return;
          apiCall('/admin/ko/auto', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: g.id, advance: g.advance || 2, mode: 'draw', avoidSameGroup: (S.ev.config.koRules || {}).avoidSameGroup !== false }) }).then(function (j) {
            toast(j && j.ok ? '已随机生成 ' + j.created + ' 场' : ((j && j.error) || '生成失败'));
            loadEvent(S.ev.id);
          });
        });
      };
      el('kLink').onclick = function () {
        var url = location.origin + '/league/draw.html?e=' + S.ev.id + '&ko=1&g=' + g.id;
        var inp = document.createElement('input'); inp.value = url; document.body.appendChild(inp);
        inp.select(); try { document.execCommand('copy'); toast('已复制'); } catch (e2) { prompt('复制链接', url); }
        document.body.removeChild(inp);
      };
      apiCall('/draw/ko/board?event=' + encodeURIComponent(S.ev.id) + '&group=' + encodeURIComponent(g.id)).then(function (j) {
        var b = (j && j.board) || {};
        var need = b.size || 0, taken = Object.keys(b.placed || {}).length;
        var p = el('kProg'); if (p) p.textContent = '已抽 ' + taken + '/' + (need || '?') + ((need && taken >= need) ? '（可生成）' : '');
      });
      el('kApply').onclick = function () {
        apiCall('/admin/ko/auto', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, groupId: g.id, mode: 'claims' }) }).then(function (j) {
          toast(j && j.ok ? '已生成 ' + j.created + ' 场' : ((j && j.error) || '生成失败'));
          if (j && j.ok) loadEvent(S.ev.id);
        });
      };
    }
  }

  function koPreview() {
    var g = group();
    apiCall('/admin/ko/preview?event=' + encodeURIComponent(S.ev.id) + '&group=' + encodeURIComponent(g.id) + '&advance=' + (g.advance || 2)).then(function (j) {
      var box = el('koPrevBox');
      if (!box) return;
      if (!j || !j.ok) { box.innerHTML = ''; return; }
      if (j.ready === false) { box.innerHTML = '<div class="hint">' + esc(j.reason || '小组赛打完后才能预览') + '</div>'; return; }
      if (j.roundrobin) { box.innerHTML = '<div class="hint">3 队出线：决赛单循环 3 场，按积分定名次</div>'; return; }
      if (j.generated) {
        box.innerHTML = '<div class="hint" style="margin-bottom:6px">已生成的对阵（点「重建淘汰赛」会按排名重排）：</div>' +
          j.pairs.map(function (p) {
            return '<div class="kv"><span>' + esc(p[0].name) + '</span><b style="color:var(--dim)">vs</b><span>' + esc(p[1].name) + '</span></div>';
          }).join('');
        return;
      }
      if (!j.pairs.length) { box.innerHTML = '<div class="hint">出线队不足，先把小组赛打完</div>'; return; }
      box.innerHTML = '<div class="hint" style="margin-bottom:6px">预览（' + j.teams + ' 支出线' + (j.byes ? '，' + j.byes + ' 队轮空直接进下一轮' : '') + '）：</div>' +
        j.pairs.map(function (p) {
          return '<div class="kv"><span>' + esc(p[0].name) + '</span><b style="color:var(--dim)">vs</b><span>' + esc(p[1].name) + '</span></div>';
        }).join('');
    });
  }

  /* ---------- 赛程 ---------- */
  function stageOf(f) {
    if (f.stage === 'ko') {
      if (f.third) return '季军赛';
      var ko = S.ev.fixtures.filter(function (x) { return x.stage === 'ko' && !x.third && x.groupId === f.groupId; });
      var total = ko.reduce(function (m, x) { return Math.max(m, x.round); }, 1);
      var left = total - f.round;
      return left === 0 ? '决赛' : left === 1 ? '半决赛' : left === 2 ? '8 强赛' : '16 强赛';
    }
    return '小组赛 ' + (f.subGroupId || '') + ' · 第' + f.round + '轮';
  }
  function dayOf(f) { return f.kickoff ? String(f.kickoff).slice(0, 10) : '未排时间'; }
  function timeOf(f) { return f.kickoff ? String(f.kickoff).slice(11, 16) : ''; }

  function renderSched() {
    var g = group();
    var fx = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var kox = (S.ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage === 'ko'; });
    var done = fx.filter(function (f) { return f.status === 'finished'; }).length;
    var head = '<div class="main-h"><div><h1>' + esc(g.name) + ' · 赛程</h1><div class="sub">' +
      '小组赛 ' + fx.length + ' 场（已完成 ' + done + '） · 淘汰赛 ' + kox.length + ' 场</div></div><div class="sp" style="flex:1"></div>' +
      '<div class="seg"><button class="' + (S.view === 'day' ? 'on' : '') + '" data-view="day">按日期×场地</button>' +
      '<button class="' + (S.view === 'list' ? 'on' : '') + '" data-view="list">按轮次</button></div>' +
      '<button class="btn" id="btnAuto">一键排时间</button>' +
      '<button class="btn" id="btnPos">批量顺延</button>' +
      '<button class="btn" id="btnImp">导入排期</button>' +
      '<button class="btn" id="btnChk">冲突检测</button>' +
      '<button class="btn" id="btnExp">导出赛程</button>' +
      '<button class="btn primary" id="btnKo">生成淘汰赛</button></div>';
    var allG = fx.concat(kox);
    var pool = allG.filter(function (f) { return !f.kickoff || !f.pitchId; });
    el('main').innerHTML = head + (S.view === 'day' ? poolHtml(pool) + gridHtml(fx) : listHtml(fx)) + koSectionHtml(kox);
    if (S.pick) {
      var pc = el('main').querySelector('.mcard[data-fid="' + S.pick + '"]');
      if (pc) pc.classList.add('picked');
    }
    el('main').querySelectorAll('#main .mcard').forEach(function (c) { c.setAttribute('draggable', 'true'); });
    el('main').querySelectorAll('[data-view]').forEach(function (b) {
      b.onclick = function () { S.view = b.getAttribute('data-view'); S.pick = null; render(); };
    });
    el('btnAuto').onclick = autoSchedule;
    el('btnPos').onclick = postponeDialog;
    el('btnExp').onclick = function () { window.open(API.exportUrl(S.ev.id), '_blank'); };
    el('btnImp').onclick = importScheduleDialog;
    el('btnChk').onclick = function () {
      apiCall('/admin/schedule/conflicts?event=' + encodeURIComponent(S.ev.id)).then(function (j) {
        var cs = (j && j.conflicts) || [];
        if (!cs.length) { toast('无冲突'); return; }
        var box = dlgOpen('<h3>冲突 ' + cs.length + ' 处</h3>' +
          cs.map(function (c) { return '<div class="kv"><span>' + esc(c.msg) + '</span></div>'; }).join('') +
          '<div class="dlg-foot"><button class="btn primary" id="dOk">知道了</button></div>');
        box.querySelector('#dOk').onclick = dlgClose;
      });
    };
    function importScheduleDialog() {
      var box = dlgOpen('<h3>导入排期</h3>' +
        '<div class="hint" style="margin-bottom:8px">模板 = 当前赛程导出（组别/主队/客队/日期时间/场地等）。下载后改好日期时间与场地，整段粘贴回来即可。</div>' +
        '<button class="btn" id="sTpl" style="margin-bottom:8px">下载排期模板（CSV）</button>' +
        '<textarea class="in wide" id="sTa" rows="8" placeholder="在这里粘贴 CSV 内容（含表头）"></textarea>' +
        '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
        '<button class="btn primary" id="sGo">导入</button></div>');
      box.querySelector('#dCancel').onclick = dlgClose;
      box.querySelector('#sTpl').onclick = function () { window.open(API.exportUrl(S.ev.id), '_blank'); };
      box.querySelector('#sGo').onclick = function () {
        var v = box.querySelector('#sTa').value;
        dlgClose();
        if (v == null || !v.trim()) return;
        var lines = v.split(/\r?\n/).filter(function (l) { return l.trim(); });
        if (lines.length < 2) { toast('内容太少'); return; }
        var pitches = S.ev.pitches || [];
        var done = 0, miss = 0;
        var chain = Promise.resolve();
        lines.slice(1).forEach(function (line) {
          var pr = line.split(',').map(function (x) { return x.replace(/^"|"$/g, '').trim(); });
          if (pr.length < 8) { miss++; return; }
          var hn = pr[3], an = pr[4], dt = pr[5], pn = pr[6];
          var f2 = (S.ev.fixtures || []).filter(function (x) {
            return teamName(x.homeTeamId) === hn && teamName(x.awayTeamId) === an;
          })[0];
          if (!f2) { miss++; return; }
          var kick = dt ? dt.replace(' ', 'T') + ':00+08:00' : null;
          var pit = (pitches.filter(function (pp) { return pp.name === pn; })[0] || {}).id || f2.pitchId || '';
          chain = chain.then(function () {
            return apiCall('/admin/fixtures/' + f2.id + '/score', { method: 'PATCH', body: JSON.stringify({ eventId: S.ev.id, kickoff: kick, pitchId: pit }) });
          }).then(function (j) { if (j && j.ok) done++; else miss++; });
        });
        chain.then(function () { toast('已更新 ' + done + ' 场' + (miss ? '，未匹配 ' + miss + ' 行' : '')); loadEvent(S.ev.id); });
      };
    }
    el('btnKo').onclick = function () { S.tab = 'draw'; syncTabs(); render(); };
    renderSide();
  }

  /* ---------- 全部比赛总览（跨年龄组，按时间） ---------- */
  function renderAll() {
    var fx = (S.ev.fixtures || []).slice();
    var timed = fx.filter(function (f) { return !!f.kickoff; }).sort(function (a, b) {
      var x = String(a.kickoff), y = String(b.kickoff);
      return x < y ? -1 : x > y ? 1 : 0;
    });
    var untimed = fx.filter(function (f) { return !f.kickoff; });
    var done = fx.filter(function (f) { return f.status === 'finished'; }).length;
    var h = '<div class="main-h"><div><h1>' + esc(S.ev.name) + ' · 总览</h1><div class="sub">' +
      '全部 ' + fx.length + ' 场 · 已完赛 ' + done + ' · 未排时间 ' + untimed.length + '（点任意一场录比分）</div></div>' +
      (fx.length ? '<button class="btn primary" id="btnAllAuto">一键排全部时间</button>' : '') + '</div>';
    if (!fx.length) {
      h += '<div class="empty"><div class="ico"></div><div>还没有赛程</div><div style="font-size:12px">先去「抽签」锁定分组生成赛程</div></div>';
      el('main').innerHTML = h;
      renderSide();
      return;
    }
    h += '<div class="panel"><div class="p-b">';
    var curDay = '';
    timed.forEach(function (f) {
      var d = dayOf(f);
      if (d !== curDay) { curDay = d; h += '<div class="all-day">' + d.slice(5) + '</div>'; }
      h += cardHtml(f, false, true);
    });
    if (untimed.length) {
      h += '<div class="all-day untimed">未排时间</div>';
      untimed.forEach(function (f) { h += cardHtml(f, false, true); });
    }
    h += '</div></div>';
    el('main').innerHTML = h;
    var baa = el('btnAllAuto');
    if (baa) baa.onclick = function () { autoSchedule(); };
    renderSide();
  }

  function koSectionHtml(kox) {
    if (!kox.length) return '';
    var order = [];
    kox.forEach(function (f) { var k = stageOf(f); if (order.indexOf(k) < 0) order.push(k); });
    var h = '<div class="panel" style="margin-top:16px"><div class="p-h">淘汰赛</div><div class="p-b">';
    order.forEach(function (k) {
      var list = kox.filter(function (f) { return stageOf(f) === k; });
      h += '<div class="rank-sec">' + esc(k) + ' · ' + list.length + ' 场</div>';
      list.forEach(function (f) { h += cardHtml(f, true); });
    });
    return h + '</div></div>';
  }

  /* ---------- 与观众端一致的表达：时间/节次/场地高亮小标签 ---------- */
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  function fmtDate(iso) {
    if (!iso) return '待定';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '待定';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WD[d.getDay()];
  }
  function fmtClock(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  var PERIOD_CLOCK = { '08:20': 1, '09:30': 2, '10:25': 3, '11:20': 4, '15:00': 5, '15:50': 6, '16:35': 7 };
  function periodTxt(iso) {
    var per = PERIOD_CLOCK[fmtClock(iso)] || null;
    return per ? '第' + per + '节' : '';
  }
  function fieldInfo(name) {
    var n = name || '';
    if (/新场地\s*1|场地①|1号场/.test(n)) return { t: '场地①', loc: /靠水池|水池/.test(n) ? '靠水池' : '', cls: 'f1' };
    if (/新场地\s*2|场地②|2号场/.test(n)) return { t: '场地②', loc: /靠马路|马路/.test(n) ? '靠马路' : '', cls: 'f2' };
    return { t: n, loc: '', cls: 'fx' };
  }
  function statusBadge(f) {
    if (f.status === 'live') return '<span class="badge live">LIVE</span>';
    if (f.status === 'finished') return '<span class="badge done">完赛</span>';
    if (f.status === 'cancelled') return '<span class="badge cancel">取消</span>';
    if (f.status === 'postponed') return '<span class="badge cancel">延期</span>';
    return '<span class="badge wait">未开始</span>';
  }

  function cardHtml(f, showDate, showGroup) {
    var exH = f.extraHome == null ? 0 : f.extraHome, exA = f.extraAway == null ? 0 : f.extraAway;
    var h = f.homeScore == null ? null : f.homeScore + exH;
    var a = f.awayScore == null ? null : f.awayScore + exA;
    var sc = (h == null && a == null) ? '<div class="sc pending">vs</div>'
      : '<div class="sc">' + (h == null ? '-' : h) + ' : ' + (a == null ? '-' : a) + '</div>' +
        ((f.extraHome != null || f.extraAway != null) ? '<div class="sc-tag">加时</div>' : '') +
        ((f.penHome != null && f.penAway != null) ? '<div class="sc-tag pen">点球 ' + f.penHome + ':' + f.penAway + '</div>' : '');
    var when = '';
    if (f.kickoff) {
      when = (showDate ? fmtDate(f.kickoff) + ' ' : '') + (periodTxt(f.kickoff) ? periodTxt(f.kickoff) + ' ' : '') + fmtClock(f.kickoff);
    } else if (showDate) {
      when = '时间待定';
    }
    var pitch = (S.ev.pitches || []).filter(function (p) { return p.id === f.pitchId; })[0];
    var fi = fieldInfo(pitch && pitch.name);
    return '<div class="mcard' + (f.status === 'finished' ? ' done' : '') +
      (f.status === 'postponed' ? ' pp' : '') + (S.sel === f.id ? ' on' : '') + (S.pick === f.id ? ' picked' : '') + '" data-fid="' + f.id + '">' +
      '<div class="line"><span class="t home" title="' + esc(teamName(f.homeTeamId)) + '">' + esc(teamName(f.homeTeamId)) + '</span>' +
      '<div class="mid">' + sc + '</div>' +
      '<span class="t away" title="' + esc(teamName(f.awayTeamId)) + '">' + esc(teamName(f.awayTeamId)) + '</span></div>' +
      '<div class="meta">' + statusBadge(f) +
      (when ? '<span>' + when + '</span>' : '') +
      (pitch && pitch.name ? '<span class="field-tag ' + fi.cls + '">' + esc(fi.t) + (fi.loc ? '·' + fi.loc : '') + '</span>' : '') +
      (showGroup ? '<span>' + esc(groupNameOf(f.groupId)) + '</span>' : '') +
      '<span>' + stageOf(f) + (f.seq ? ' · 第' + f.seq + '场' : '') + '</span>' +
      (f.abandoned ? '<span class="badge ab">弃权</span>' : '') + '</div></div>';
  }

  /* ---------- 排赛程工具：待排池 / 拖拽 / 冲突校验 ---------- */
  function hm2min(hm) { var a = String(hm).split(':'); return (+a[0]) * 60 + (+a[1]); }
  function schedCfg() {
    var c = (S.ev.config && S.ev.config.sched) || {};
    return { slot: +(c.slotMinutes || 40), teamGap: +(c.teamGapMinutes || 60), gap: +(c.gapMinutes || 10),
      ds: c.dayStart || (c.windows ? String(c.windows).split(/[,，]/)[0].split(/[-~]/)[0] : '08:00'),
      de: c.dayEnd || (c.windows ? String(c.windows).split(/[,，]/)[0].split(/[-~]/)[1] || '17:00' : '17:00') };
  }
  function fixtureById(id) { return (S.ev.fixtures || []).filter(function (x) { return x.id === id; })[0]; }
  function conflictOf(fid, day, hm, pitchId) {
    var f = fixtureById(fid);
    if (!f) return '找不到这场比赛';
    var sc = schedCfg(), slot = sc.slot, tg = sc.teamGap;
    var m0 = hm2min(hm);
    if (!isFinite(m0)) return '时间格式不对';
    var e0 = m0 + slot;
    var teams = [f.homeTeamId, f.awayTeamId].filter(Boolean);
    var list = S.ev.fixtures || [];
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.id === fid || !g.kickoff) continue;
      if (String(g.kickoff).slice(0, 10) !== day) continue;
      var gs = hm2min(String(g.kickoff).slice(11, 16)), ge = gs + slot;
      if (pitchId && g.pitchId === pitchId && m0 < ge && gs < e0) return '这个场地这个时间已经有比赛了';
      if (teams.indexOf(g.homeTeamId) >= 0 || teams.indexOf(g.awayTeamId) >= 0) {
        if (m0 < ge + tg && gs < e0 + tg) return '其中一支队伍前后有比赛（间隔不足 ' + tg + ' 分钟）';
      }
    }
    return '';
  }
  function suggestTime(fid, day, pitchId) {
    var sc = schedCfg();
    for (var m = hm2min(sc.ds); m + sc.slot <= hm2min(sc.de); m += sc.slot + sc.gap) {
      var hh = ('0' + Math.floor(m / 60)).slice(-2), mi = ('0' + (m % 60)).slice(-2);
      if (!conflictOf(fid, day, hh + ':' + mi, pitchId)) return hh + ':' + mi;
    }
    return '09:00';
  }
  function clearFixtureTime(fid) {
    var f = fixtureById(fid);
    if (!f) return;
    if (!f.kickoff && !f.pitchId) { S.pick = null; render(); return; }
    apiCall('/admin/fixtures/' + fid + '/score', { method: 'PATCH', body: JSON.stringify({ eventId: S.ev.id, kickoff: null, pitchId: '' }) }).then(function (j) {
      S.pick = null;
      if (j && j.ok) { toast('已移回待排池'); loadEvent(S.ev.id); }
      else toast((j && j.error) || '操作失败');
    });
  }
  function openPlace(fid, day, pitchId) {
    var f = fixtureById(fid);
    if (!f) return;
    if (day === 'untimed') { clearFixtureTime(fid); return; }
    var pitches = S.ev.pitches || [];
    var defPitch = pitchId || (pitches[0] && pitches[0].id) || '';
    var defTime = suggestTime(fid, day, defPitch);
    var box = dlgOpen('<h3>排时间</h3>' +
      '<div class="kv"><span>比赛</span><b>' + esc(teamName(f.homeTeamId)) + ' vs ' + esc(teamName(f.awayTeamId)) + '</b></div>' +
      '<div class="field"><span>日期</span><b>' + esc(day) + '</b></div>' +
      '<div class="field"><span>时间</span><input class="in" id="pTime" type="time" value="' + defTime + '">' +
      '<span class="hint" style="width:auto;flex:1">默认是这块场地当天最早的空闲时间</span></div>' +
      '<div class="field"><span>场地</span><select class="in wide" id="pPitch">' +
      pitches.map(function (p) { return '<option value="' + p.id + '"' + (p.id === defPitch ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="hint" id="pMsg" style="margin-top:8px">保存前会自动校验场地冲突和同队间隔</div>' +
      '<div class="dlg-foot"><button class="btn" id="pCancel">取消</button>' +
      '<button class="btn primary" id="pOk">确定安排</button></div>');
    box.querySelector('#pCancel').onclick = dlgClose;
    box.querySelector('#pOk').onclick = function () {
      var hm = box.querySelector('#pTime').value;
      if (!hm) { toast('先填时间'); return; }
      var pid = box.querySelector('#pPitch').value || '';
      var msg = conflictOf(fid, day, hm, pid);
      var msgEl = box.querySelector('#pMsg');
      if (msg) { msgEl.textContent = msg; msgEl.style.color = 'var(--red)'; return; }
      apiCall('/admin/fixtures/' + fid + '/score', { method: 'PATCH', body: JSON.stringify({ eventId: S.ev.id, kickoff: day + 'T' + hm, pitchId: pid }) }).then(function (j) {
        if (j && j.ok) {
          dlgClose(); S.pick = null;
          toast('已排：' + day.slice(5) + ' ' + hm);
          loadEvent(S.ev.id);
        } else toast((j && j.error) || '保存失败');
      });
    };
  }
  function poolHtml(pool) {
    var h = '<div class="panel pool" id="pool"><div class="p-h">待排池 <span class="hint" style="font-weight:400">' +
      pool.length + ' 场 · 把比赛拖到下面「日期 × 场地」格子；或点「排时间」再点格子。拖回这里 = 取消时间</span></div><div class="p-b">';
    if (!pool.length) h += '<div class="hint">这个年龄组的比赛都排好时间和场地了 ✓</div>';
    pool.forEach(function (f) {
      h += '<div class="pool-item">' + cardHtml(f, true, true) +
        '<button class="btn sm pickbtn" data-pick="' + f.id + '" type="button">排时间</button></div>';
    });
    return h + '</div></div>';
  }

  function gridHtml(fx) {
    if (!fx.length) {
      return '<div class="empty"><div class="ico"></div><div>这个组还没有赛程</div><div style="font-size:12px">去抽签页锁定分组后会生成</div></div>';
    }
    var pitches = (S.ev.pitches || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    if (!pitches.length) pitches = [{ id: '', name: '未设场地' }];
    var days = [];
    fx.forEach(function (f) { var d = dayOf(f); if (days.indexOf(d) < 0) days.push(d); });
    days.sort(function (a, b) { if (a === '未排时间') return 1; if (b === '未排时间') return -1; return a < b ? -1 : 1; });
    var cols = 'grid-template-columns:96px repeat(' + pitches.length + ',minmax(150px,1fr))';
    var h = '<div class="grid"><div class="grow ghead" style="' + cols + '"><div>日期</div>' +
      pitches.map(function (p) { return '<div>' + esc(p.name) + '</div>'; }).join('') + '</div>';
    days.forEach(function (d) {
      var dlabel = (d === '未排时间') ? '<span style="color:var(--amber)">未排时间</span>' : d.slice(5);
      h += '<div class="grow" style="' + cols + '"><div class="dcell">' + dlabel + '</div>';
      pitches.forEach(function (p, pi) {
        var list;
        if (d === '未排时间') {
          list = pi === 0 ? fx.filter(function (f) { return dayOf(f) === '未排时间'; }) : [];
        } else {
          list = fx.filter(function (f) { return dayOf(f) === d && (f.pitchId || '') === (p.id || ''); })
            .sort(function (a, b) { return (a.kickoff || '') < (b.kickoff || '') ? -1 : 1; });
        }
        h += '<div class="cell" data-day="' + (d === '未排时间' ? 'untimed' : d) + '" data-pitch="' + esc(p.id || '') + '">' + list.map(function (f) { return cardHtml(f); }).join('') + '</div>';
      });
      h += '</div>';
    });
    return h + '</div>';
  }

  function listHtml(fx) {
    var keys = [];
    fx.forEach(function (f) { var k = f.stage + '|' + f.round; if (keys.indexOf(k) < 0) keys.push(k); });
    var h = '<div class="grid" style="padding:8px">';
    keys.forEach(function (k) {
      var list = fx.filter(function (f) { return (f.stage + '|' + f.round) === k; });
      h += '<div style="padding:8px 12px;color:var(--dim);font-size:12px">' + esc(stageOf(list[0])) + ' · ' + list.length + ' 场</div>';
      list.forEach(function (f) { h += '<div style="padding:4px 8px">' + cardHtml(f, true) + '</div>'; });
    });
    return h + '</div>';
  }

  function renderSide() {
    var side = el('side');
    if (S.tab !== 'sched' && S.tab !== 'all') return;
    var closeBtn = '<button class="btn sm side-x" id="sideX" type="button">✕ 关闭</button>';
    var f = (S.ev.fixtures || []).filter(function (x) { return x.id === S.sel; })[0];
    if (!f) {
      side.innerHTML = closeBtn + '<h3>比赛详情</h3><div class="empty"><div class="ico"></div><div>点左边任意一场比赛</div>' +
        '<div style="font-size:12px">在这里改比分、场地、时间</div></div>';
      el('sideX').onclick = function () { side.classList.remove('on'); };
      return;
    }
    var pitches = S.ev.pitches || [];
    side.innerHTML = closeBtn + '<h3>' + esc(teamName(f.homeTeamId)) + ' vs ' + esc(teamName(f.awayTeamId)) + '</h3>' +
      '<div class="kv"><span>阶段</span><b>' + stageOf(f) + '</b></div>' +
      '<div class="kv"><span>总比分（正赛+加时）</span><b style="color:var(--cyan)">' +
      (f.homeScore == null ? '未录' : ((f.homeScore + (f.extraHome || 0)) + ' : ' + (f.awayScore + (f.extraAway || 0)))) + '</b></div>' +
      '<div class="field"><span>比分</span><input class="in" id="sH" type="number" value="' + (f.homeScore == null ? '' : f.homeScore) + '">' +
      '<span style="color:var(--dim)">:</span><input class="in" id="sA" type="number" value="' + (f.awayScore == null ? '' : f.awayScore) + '"></div>' +
      '<div class="field"><span>加时</span><input class="in" id="sEH" type="number" value="' + (f.extraHome == null ? '' : f.extraHome) + '">' +
      '<span style="color:var(--dim)">:</span><input class="in" id="sEA" type="number" value="' + (f.extraAway == null ? '' : f.extraAway) + '"></div>' +
      '<div class="field"><span>点球</span><input class="in" id="sPH" type="number" value="' + (f.penHome == null ? '' : f.penHome) + '">' +
      '<span style="color:var(--dim)">:</span><input class="in" id="sPA" type="number" value="' + (f.penAway == null ? '' : f.penAway) + '"></div>' +
      '<div class="field"><span>弃权</span><select class="in wide" id="sAb"><option value="">无</option>' +
      '<option value="home"' + (f.abandoned === 'home' ? ' selected' : '') + '>主队弃权</option>' +
      '<option value="away"' + (f.abandoned === 'away' ? ' selected' : '') + '>客队弃权</option></select></div>' +
      '<div class="field"><span>时间</span><input class="in" id="sK" type="datetime-local" style="flex:1;min-width:0" value="' + (f.kickoff ? String(f.kickoff).slice(0, 16) : '') + '">' +
      '<button class="btn sm" id="sKClr" type="button">清空时间</button></div>' +
      '<div class="field"><span>场地</span><select class="in wide" id="sP"><option value="">未定</option>' +
      pitches.map(function (p) { return '<option value="' + p.id + '"' + (f.pitchId === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><span>状态</span><label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" id="sFin"' +
      (f.status === 'finished' ? ' checked' : '') + '> 完赛</label>' +
      '<label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" id="sPp"' +
      (f.status === 'postponed' ? ' checked' : '') + '> 延期</label></div>' +
      '<div class="kv"><span>进球记录</span><b>' + (f.goals || []).length + '</b></div>' +
      '<div id="sGoals">' + (!(f.goals || []).length ? '<div class="hint">还没录入进球</div>' :
        f.goals.map(function (gl, gi2) {
          return '<div class="kv"><span>' + (gl.side === 'away' ? '客' : '主') + ' ' + esc(gl.no || '') + ' ' + esc(gl.player || '') + (gl.og ? ' <span style="color:#fbbf24">(乌龙)</span>' : '') + '</span><b>' + (gl.min == null ? '' : gl.min + "'") + ' <button class="btn sm" data-gdel="' + gi2 + '">删</button></b></div>';
        }).join('')) + '</div>' +
      '<div class="field"><span>加进球</span><select class="in" id="gSide" style="width:74px">' +
      '<option value="home">主队</option><option value="away">客队</option></select>' +
      '<input class="in" id="gNo" placeholder="号码" style="width:58px">' +
      '<input class="in" id="gPl" placeholder="姓名" style="flex:1;min-width:80px"></div>' +
      '<div class="field"><span>分钟</span><input class="in" id="gMin" type="number" style="width:70px">' +
      '<label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--dim);white-space:nowrap"><input type="checkbox" id="gOg">乌龙</label>' +
      '<span class="sp"></span><button class="btn sm" id="gAdd">添加进球</button></div>' +
      '<div class="hint" style="padding:0 0 6px">记乌龙球：选「得分一方」+ 填对方球员姓名 + 勾「乌龙」。加进球比分只增不减（可手动改），删进球会把对应一方的比分减 1；增删都会连同比分一起保存。</div>' +
      '<div class="kv"><span>红黄牌</span><b>' + (f.cards || []).length + '</b></div>' +
      '<div id="sCards">' + (!(f.cards || []).length ? '<div class="hint">没有红黄牌记录</div>' :
        f.cards.map(function (cd, ci2) {
          return '<div class="kv"><span>' + (cd.side === 'away' ? '客 ' : '主 ') + esc(cd.no || '') + ' ' + esc(cd.player || '') + '</span><b>' + (cd.type === 'red' ? '红牌' : '黄牌') + ' <button class="btn sm" data-cdel="' + ci2 + '">删</button></b></div>';
        }).join('')) + '</div>' +
      '<div class="field"><span>加牌</span><select class="in" id="cdSide" style="width:74px">' +
      '<option value="home">主队</option><option value="away">客队</option></select>' +
      '<select class="in" id="cdType" style="width:70px"><option value="yellow">黄牌</option><option value="red">红牌</option></select></div>' +
      '<div class="field"><span>队员</span><input class="in" id="cdNo" placeholder="号码" style="width:58px">' +
      '<input class="in" id="cdPl" placeholder="姓名" style="flex:1;min-width:80px">' +
      '<button class="btn sm" id="cdAdd">添加</button></div>' +
      '<button class="btn primary" id="sSave" style="width:100%;margin-top:16px">保存这场</button>';
    el('sSave').onclick = function () { saveFixture(f); };
    el('sideX').onclick = function () { side.classList.remove('on'); };
    var sKClr = el('sKClr');
    if (sKClr) sKClr.onclick = function () {
      sKClr.disabled = true;
      apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify({ eventId: S.ev.id, kickoff: null }) }).then(function (j) {
        sKClr.disabled = false;
        if (j && j.ok) {
          if (j.fixture) { Object.keys(j.fixture).forEach(function (k) { f[k] = j.fixture[k]; }); }
          toast('时间已清空'); render();
        } else toast((j && j.error) || '清空失败');
      });
    };
    var cdAdd = el('cdAdd');
    if (cdAdd) cdAdd.onclick = function () {
      var pl = el('cdPl').value.trim();
      if (!pl) { toast('填队员姓名'); return; }
      f.cards = f.cards || [];
      f.cards.push({ side: el('cdSide').value, no: el('cdNo').value.trim(), player: pl, type: el('cdType').value });
      var body = scoreBody(); body.cards = f.cards;
      f.homeScore = body.homeScore; f.awayScore = body.awayScore;
      f.extraHome = body.extraHome; f.extraAway = body.extraAway;
      f.penHome = body.penHome; f.penAway = body.penAway;
      apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify(body) }).then(function (j) {
        if (j && j.ok) {
          if (j.fixture) { Object.keys(j.fixture).forEach(function (k) { f[k] = j.fixture[k]; }); }
          toast('红黄牌已记录'); render();
        } else toast((j && j.error) || '失败');
      });
    };
    var sCards = el('sCards');
    if (sCards) sCards.querySelectorAll('[data-cdel]').forEach(function (b2) {
      b2.onclick = function () {
        var i2 = +b2.getAttribute('data-cdel');
        f.cards = (f.cards || []).filter(function (x, xi) { return xi !== i2; });
        var body = scoreBody(); body.cards = f.cards;
        f.homeScore = body.homeScore; f.awayScore = body.awayScore;
        f.extraHome = body.extraHome; f.extraAway = body.extraAway;
        f.penHome = body.penHome; f.penAway = body.penAway;
        apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify(body) }).then(function (j) {
          if (j && j.ok) {
            if (j.fixture) { Object.keys(j.fixture).forEach(function (k) { f[k] = j.fixture[k]; }); }
            render();
          } else toast('删除失败');
        });
      };
    });
    /* 进球增删时，把当前填的比分一并保存（修复：只传 goals 会把手输比分冲掉）。
       加球只往上补（只增不减）；删球时对应一方比分减 1（最低 0） */
    function scoreBody() {
      return {
        eventId: S.ev.id,
        homeScore: num('sH'), awayScore: num('sA'),
        extraHome: num('sEH'), extraAway: num('sEA'),
        penHome: num('sPH'), penAway: num('sPA')
      };
    }
    function goalTally() {
      var h = 0, a = 0;
      (f.goals || []).forEach(function (gl) {
        if (gl.side === 'home') h++; else a++;
      });
      return { h: h, a: a };
    }
    function syncScoreFromGoals() {
      var t = goalTally();
      ['sH', 'sA'].forEach(function (id, ix) {
        var inp = el(id);
        if (!inp) return;
        var cur = inp.value === '' ? 0 : (+inp.value || 0);
        var want = ix === 0 ? t.h : t.a;
        if (want > cur) inp.value = want;
      });
    }
    var gAdd = el('gAdd');
    if (gAdd) gAdd.onclick = function () {
      var pl = el('gPl').value.trim();
      if (!pl) { toast('填球员姓名'); return; }
      var og = el('gOg') && el('gOg').checked ? 1 : null;
      f.goals = f.goals || [];
      f.goals.push({ side: el('gSide').value, no: el('gNo').value.trim(), player: pl, min: el('gMin').value === '' ? null : +el('gMin').value, og: og });
      syncScoreFromGoals();
      var body = scoreBody(); body.goals = f.goals;
      /* 内存里的 f 同步比分，避免渲染时被旧值覆盖 */
      f.homeScore = body.homeScore; f.awayScore = body.awayScore;
      f.extraHome = body.extraHome; f.extraAway = body.extraAway;
      f.penHome = body.penHome; f.penAway = body.penAway;
      apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify(body) }).then(function (j) {
        if (j && j.ok) {
          if (j.fixture) { Object.keys(j.fixture).forEach(function (k) { f[k] = j.fixture[k]; }); }
          toast(og ? '乌龙球已记录' : '进球已记录'); render();
        } else toast((j && j.error) || '失败');
      });
    };
    (el('sGoals') || {}).querySelectorAll && el('sGoals').querySelectorAll('[data-gdel]').forEach(function (b2) {
      b2.onclick = function () {
        var i2 = +b2.getAttribute('data-gdel');
        var rm = (f.goals || [])[i2];
        f.goals = (f.goals || []).filter(function (x, xi) { return xi !== i2; });
        if (rm) {
          var inp2 = el(rm.side === 'away' ? 'sA' : 'sH');
          if (inp2) inp2.value = Math.max(0, (inp2.value === '' ? 0 : (+inp2.value || 0)) - 1);
        }
        var body = scoreBody(); body.goals = f.goals;
        f.homeScore = body.homeScore; f.awayScore = body.awayScore;
        f.extraHome = body.extraHome; f.extraAway = body.extraAway;
        f.penHome = body.penHome; f.penAway = body.penAway;
        apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify(body) }).then(function (j) {
          if (j && j.ok) {
            if (j.fixture) { Object.keys(j.fixture).forEach(function (k) { f[k] = j.fixture[k]; }); }
            toast('进球已删除'); render();
          } else toast((j && j.error) || '失败');
        });
      };
    });
  }

  function saveFixture(f) {
    var fin = el('sFin').checked, pp = el('sPp').checked;
    var body = {
      eventId: S.ev.id,
      homeScore: num('sH'), awayScore: num('sA'),
      extraHome: num('sEH'), extraAway: num('sEA'),
      penHome: num('sPH'), penAway: num('sPA'),
      abandoned: el('sAb').value || null,
      kickoff: el('sK').value || null,
      pitchId: el('sP').value || '',
      status: fin ? 'finished' : (pp ? 'postponed' : 'scheduled')
    };
    var b = el('sSave'); b.disabled = true; b.textContent = '保存中…';
    apiCall('/admin/fixtures/' + f.id + '/score', { method: 'PATCH', body: JSON.stringify(body) }).then(function (j) {
      b.disabled = false; b.textContent = '保存这场';
      if (j && j.ok) {
        toast('已保存');
        if (window.innerWidth <= 1100) el('side').classList.remove('on');
        loadEvent(S.ev.id);
      }
      else toast((j && j.error) || '保存失败');
    });
  }

  /* ---------- 批量顺延（雨天用）：某天未完赛场次整体 +N 天 ---------- */
  function postponeDialog() {
    var days = {};
    (S.ev.fixtures || []).forEach(function (f) {
      if (f.kickoff && f.status !== 'finished' && f.status !== 'postponed') {
        var d = String(f.kickoff).slice(0, 10);
        days[d] = (days[d] || 0) + 1;
      }
    });
    var opts = Object.keys(days).sort().map(function (d) {
      return '<option value="' + d + '">' + d.slice(5) + '（' + days[d] + ' 场）</option>';
    }).join('');
    if (!opts) { toast('没有可顺延的比赛（要已排时间且未完赛未延期）'); return; }
    var box = dlgOpen('<h3>批量顺延（雨天备用）</h3>' +
      '<div class="field"><span>哪一天</span><select class="in wide" id="pDate">' + opts + '</select></div>' +
      '<div class="field"><span>顺延</span><input class="in" id="pDays" type="number" value="1" min="1" max="60"> <span class="hint">天</span></div>' +
      '<div class="hint" style="line-height:1.8">只移动「未完赛、未延期」的场次；目标日期撞车会自动找当天下一个空闲时段/场地；<b>已完赛、已延期、没排时间的场次一律不动</b>。移动后草稿立即更新，要点「发布」观众端才可见。</div>' +
      '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
      '<button class="btn primary" id="pGo">顺延</button></div>');
    box.querySelector('#dCancel').onclick = dlgClose;
    box.querySelector('#pGo').onclick = function () {
      var date = box.querySelector('#pDate').value;
      var n = +box.querySelector('#pDays').value || 1;
      if (!(n >= 1 && n <= 60)) { toast('天数要在 1-60 之间'); return; }
      dlgClose();
      apiCall('/admin/schedule/postpone', { method: 'POST', body: JSON.stringify({ eventId: S.ev.id, date: date, days: n }) }).then(function (j) {
        if (j && j.ok) {
          toast('已顺延 ' + j.moved + ' 场' + (j.skipped ? '（' + j.skipped + ' 场目标日排不下，没动）' : ''));
        } else {
          toast((j && j.error) || '顺延失败');
        }
        loadEvent(S.ev.id);
      });
    };
  }

  function autoSchedule() {
    if (!(S.ev.pitches || []).length) { toast('先到「设置 → 场地」添加场地，才能排时间'); return; }
    var cfg = (S.ev.config && S.ev.config.sched) || {};
    var winDef = cfg.windows || ((cfg.dayStart || '08:00') + '-' + (cfg.dayEnd || '17:00'));
    var datesDef = Array.isArray(cfg.dates) ? cfg.dates.join(',') : '';
    var box = dlgOpen('<h3>一键排时间 / 重排</h3>' +
      '<div class="field"><span>比赛日期</span><input class="in wide" id="aDates" placeholder="2026-12-10，多天用逗号分隔" value="' + esc(datesDef) + '"></div>' +
      '<div class="field"><span>每天时段</span><input class="in wide" id="aWin" value="' + esc(winDef) + '" placeholder="08:00-11:30, 15:00-18:00"></div>' +
      '<div class="hint" style="padding:0 0 6px">一天可分多段（逗号隔开），每段内按「单场时长 + 场间间隔」铺满所有场地</div>' +
      '<div class="field"><span>单场时长</span><input class="in" id="aSlot" type="number" value="' + (cfg.slotMinutes || 40) + '"> <span class="hint">分钟</span></div>' +
      '<div class="field"><span>场间间隔</span><input class="in" id="aGap" type="number" value="' + (cfg.gapMinutes != null ? cfg.gapMinutes : 10) + '"> <span class="hint">分钟（同一场地两场之间）</span></div>' +
      '<div class="field"><span>队伍间隔</span><input class="in" id="aTeamGap" type="number" value="' + (cfg.teamGapMinutes != null ? cfg.teamGapMinutes : 60) + '"> <span class="hint">分钟（同一队两场之间）</span></div>' +
      '<div class="field"><span>每队每日</span><input class="in" id="aMax" type="number" value="' + (cfg.maxPerTeamPerDay || 2) + '"> <span class="hint">上限（场）</span></div>' +
      '<label class="field" style="cursor:pointer"><input type="checkbox" id="aOnly" checked> <span style="width:auto;flex:1;color:var(--txt)">只排未排时间/场地的比赛（保留已排好的）</span></label>' +
      '<div class="hint">取消勾选 = 全部重排：清掉未完赛、未延期比赛的时间后按上面的规则重新铺。已完赛、已延期的场次一律不动；淘汰赛排在小组赛之后。</div>' +
      '<div class="dlg-foot"><button class="btn" id="dCancel">取消</button>' +
      '<button class="btn primary" id="aGo">开始排程</button></div>');
    box.querySelector('#dCancel').onclick = dlgClose;
    box.querySelector('#aGo').onclick = function () {
      var dates = box.querySelector('#aDates').value.split(/[,，\s]+/).filter(Boolean);
      var win = box.querySelector('#aWin').value.trim();
      if (!dates.length) { toast('先填比赛日期'); return; }
      if (!win) { toast('先填每天时段'); return; }
      dlgClose();
      apiCall('/admin/schedule/auto', { method: 'POST', body: JSON.stringify({
        eventId: S.ev.id, dates: dates, windows: win,
        slotMinutes: +box.querySelector('#aSlot').value || 40,
        gapMinutes: +box.querySelector('#aGap').value || 0,
        teamGapMinutes: +box.querySelector('#aTeamGap').value || 0,
        maxPerTeamPerDay: +box.querySelector('#aMax').value || 1,
        onlyFree: box.querySelector('#aOnly').checked
      }) }).then(function (j) {
        toast(j && j.ok ? ('已排 ' + j.assigned + ' 场' + (j.cleared ? '（清掉旧时间 ' + j.cleared + ' 场）' : '') + (j.failed ? '，' + j.failed + ' 场没排上' : '')) : ((j && j.error) || '排程失败'));
        loadEvent(S.ev.id);
      });
    };
  }

  /* ---------- 设置 ---------- */
  var SETS = [['base', '基本信息'], ['rules', '比赛规则'], ['format', '赛制与编排'], ['show', '显示与文案'], ['pitch', '场地'], ['access', '访问口令'], ['stats', '访问统计'], ['backup', '备份与恢复'], ['danger', '危险操作']];

  function renderConf() {
    var c = S.ev.config, e = S.ev;
    var nav = '<div class="setnav">' + SETS.map(function (x) {
      return '<a data-sec="' + x[0] + '" class="' + (S.setSec === x[0] ? 'on' : '') + '">' + x[1] + '</a>';
    }).join('') + '</div>';
    var b = '';
    if (S.setSec === 'base') {
      b = '<div class="field"><span>状态</span><select class="in wide" id="cSt">' +
        [['draft', '草稿（观众不可见）'], ['ongoing', '进行中'], ['finished', '已结束（归档）']].map(function (o) {
        return '<option value="' + o[0] + '"' + (e.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><span>赛事名</span><input class="in wide" id="cName" value="' + esc(e.name) + '"></div>' +
        '<div class="field"><span>开始日期</span><input class="in wide" id="cSd" type="date" value="' + esc(e.startDate || '') + '"></div>' +
        '<div class="field"><span>结束日期</span><input class="in wide" id="cEd" type="date" value="' + esc(e.endDate || '') + '"></div>' +
        '<div class="field"><span>地点</span><input class="in wide" id="cVe" value="' + esc(e.venue || '') + '"></div>';
    } else if (S.setSec === 'rules') {
      var pt = c.points || {};
      b = '<div class="field"><span>积分</span><input class="in" id="cW" type="number" value="' + (pt.win == null ? 3 : pt.win) + '">' +
        '<input class="in" id="cD" type="number" value="' + (pt.draw == null ? 1 : pt.draw) + '">' +
        '<input class="in" id="cL" type="number" value="' + (pt.loss == null ? 0 : pt.loss) + '">' +
        '<span class="hint">胜 / 平 / 负</span></div>' +
        '<div class="field"><span>平局</span><label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" id="cDraw"' +
        (c.groupDrawAllowed === false ? '' : ' checked') + '> 小组赛允许平局</label></div>' +
        '<div class="field"><span>比分上限</span><input class="in" id="cMax" type="number" value="' + (c.maxScore || 99) + '"></div>' +
        '<div class="field"><span>累计黄牌</span><input class="in" id="cYel" type="number" value="' + ((c.discipline || {}).yellowToSuspend == null ? 3 : c.discipline.yellowToSuspend) + '"> <span class="hint">张停赛 1 场（0 = 不启用）</span></div>' +
        '<div class="field"><span>红牌</span><input class="in" id="cRed" type="number" value="' + ((c.discipline || {}).redSuspendGames == null ? 1 : c.discipline.redSuspendGames) + '"> <span class="hint">张直接停赛 N 场</span></div>' +
        '<div class="hint">停赛展示：观众端比赛详情里，触停赛球员会标「🚫 停赛」。只展示提示，不自动锁录入。</div>';
    } else if (S.setSec === 'format') {
      var fmt = c.format || 'group';
      b = '<div class="field"><span>赛制</span><select class="in wide" id="cFmt">' +
        [['group', '分组循环'], ['double', '主客双循环'], ['swiss', '瑞士轮']].map(function (o) {
          return '<option value="' + o[0] + '"' + (fmt === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field" id="cSwissRow" style="display:' + (fmt === 'swiss' ? 'flex' : 'none') + '"><span>瑞士轮轮次</span>' +
        '<input class="in" id="cSwiss" type="number" value="' + (c.sched.swissRounds || 4) + '"></div>' +
        '<div class="field"><span>每队每日</span><input class="in" id="cMaxday" type="number" value="' + (c.sched.maxPerTeamPerDay || 2) + '"> <span class="hint">最多比赛场次</span></div>';
    } else if (S.setSec === 'show') {
      var lb = (typeof c.showKoLabels === 'object' && c.showKoLabels) || {};
      b = '<div class="field"><span>赛事公告</span><input class="in wide" id="cNotice" maxlength="60" value="' + esc(c.notice || '') + '" placeholder="留空 = 不显示；例：周四下午改到操场东场地"></div>' +
        '<div class="hint">保存并发布后，观众端顶部会显示这条公告（60 字以内）。</div>' +
        [['round16', '显示「16 强赛」'], ['round8', '显示「8 强赛」'], ['semi', '显示「半决赛」'], ['final', '显示「决赛」']].map(function (x) {
        var on = !(lb[x[0]] === false);
        return '<div class="field"><span></span><label class="kv" style="border:0;gap:6px;margin:0"><input type="checkbox" data-lbl="' + x[0] + '"' + (on ? ' checked' : '') + '> ' + x[1] + '</label></div>';
      }).join('');
    } else if (S.setSec === 'pitch') {
      b = (e.pitches || []).map(function (p, i) {
        return '<div class="field"><span>场地' + (i + 1) + '</span><input class="in wide pn" data-pi="' + i + '" value="' + esc(p.name) + '">' +
          '<button class="btn sm danger" data-pdel="' + i + '">删</button></div>';
      }).join('') + '<button class="btn" id="cAddP" style="margin-top:10px">＋ 加场地</button>';
    } else if (S.setSec === 'access') {
      b = '<div class="field"><span>口令</span><input class="in wide" id="cCode" value="' + esc(e.accessCode || '') + '" placeholder="留空 = 不设口令"></div>' +
        '<div class="hint">保存后观众端会要求输入口令。</div>';
    } else if (S.setSec === 'stats') {
      b = '<div class="field" style="align-items:center;gap:10px"><span>范围</span>' +
        '<select class="in" id="stDays"><option value="7">最近 7 天</option><option value="14">最近 14 天</option><option value="30">最近 30 天</option></select>' +
        '<button class="btn sm" id="stGo">刷新</button></div>' +
        '<div id="stBody" class="hint">加载中…</div>';
    } else if (S.setSec === 'backup') {
      b = '<div id="bkList" class="hint">加载中…</div>';
    } else if (S.setSec === 'danger') {
      b = '<div class="hint" style="line-height:1.8">复制赛事：队伍、场次、设置整体复制为一个新的草稿赛事。</div>' +
        '<button class="btn" id="cCopy" style="margin-top:10px">复制本赛事</button><div style="margin-top:18px"></div>' +
        '<div class="hint" style="line-height:1.8">删除赛事会连队伍和场次一起删，删除前自动备份。</div>' +
        '<button class="btn danger" id="cDel" style="margin-top:12px">删除整个赛事</button>';
    }
    var needsSave = ['base', 'rules', 'format', 'show', 'access'].indexOf(S.setSec) >= 0;
    var foot = needsSave ? '<button class="btn primary" id="cSave" style="margin-top:16px">保存本页</button>' : '';
    el('main').innerHTML = '<div class="main-h"><div><h1>设置</h1></div></div>' +
      '<div class="confwrap">' + nav + '<div class="confbody">' + b + foot + '</div></div>';

    el('main').querySelectorAll('[data-sec]').forEach(function (a) {
      a.onclick = function () { S.setSec = a.getAttribute('data-sec'); render(); };
    });
    var sv = el('cSave');
    if (sv) sv.onclick = saveConf;
    if (S.setSec === 'format') {
      el('cFmt').onchange = function () {
        el('cSwissRow').style.display = el('cFmt').value === 'swiss' ? 'flex' : 'none';
      };
    }
    if (S.setSec === 'pitch') {
      el('cAddP').onclick = function () {
        mutateEvent(function (cur) {
          var n = (cur.pitches || []).length + 1;
          cur.pitches = cur.pitches || [];
          cur.pitches.push({ id: 'p' + Date.now(), name: '新场地' + n, order: n });
        }, '已加场地');
      };
      el('main').querySelectorAll('[data-pdel]').forEach(function (btn) {
        btn.onclick = function () {
          var i = +btn.getAttribute('data-pdel');
          mutateEvent(function (cur) { cur.pitches.splice(i, 1); }, '已删除场地');
        };
      });
    }
    if (S.setSec === 'stats') {
      var stLoad = function () {
        el('stBody').innerHTML = '加载中…';
        apiCall('/stats?days=' + (+el('stDays').value || 7)).then(function (j) {
          if (!j || !j.ok || !j.data) { el('stBody').innerHTML = '读取失败'; return; }
          var s = j.data.sum || {}, ds = j.data.days || [];
          var rows = ds.map(function (d) {
            return '<tr><td>' + esc(d.day) + '</td><td>' + (d.pv || 0) + '</td><td>' + (d.uv || 0) + '</td><td>' + (d.api || 0) + '</td><td>' + (d.hits - d.ok) + '</td></tr>';
          }).join('');
          var tops = ((ds[0] && ds[0].topPages) || []).map(function (t) {
            return '<tr><td style="text-align:left">' + esc(t.path) + '</td><td>' + t.pv + '</td></tr>';
          }).join('');
          el('stBody').innerHTML = '<table class="sttab"><tr><th>日期</th><th>页面PV</th><th>UV</th><th>API</th><th>失败</th></tr>' +
            '<tr class="sumrow"><td>合计（' + esc(String(s.days || 0)) + ' 天）</td><td>' + (s.pv || 0) + '</td><td>—</td><td>' + (s.api || 0) + '</td><td>' + (s.hits - s.ok) + '</td></tr>' +
            rows + '</table>' +
            (tops ? '<div style="margin-top:14px;color:var(--dim);font-size:12px">最新一天热门页面</div><table class="sttab"><tr><th style="text-align:left">路径</th><th>PV</th></tr>' + tops + '</table>' : '');
        }).catch(function () { el('stBody').innerHTML = '读取失败'; });
      };
      el('stGo').onclick = stLoad;
      stLoad();
    }
    if (S.setSec === 'backup') {
      apiCall('/admin/backups').then(function (j) {
        var list = (j && j.backups) || [];
        el('bkList').innerHTML = list.length ? list.slice(0, 12).map(function (f) {
          return '<div class="kv"><span>' + esc(f.name) + '</span><button class="btn sm" data-bk="' + esc(f.name) + '">恢复</button></div>';
        }).join('') : '暂无备份';
        el('bkList').querySelectorAll('[data-bk]').forEach(function (btn) {
          btn.onclick = function () {
            askConfirm('恢复备份', '用 <b>' + esc(btn.getAttribute('data-bk')) + '</b> 覆盖当前数据？', true).then(function (y) {
              if (!y) return;
              apiCall('/admin/restore', { method: 'POST', body: JSON.stringify({ name: btn.getAttribute('data-bk') }) }).then(function (r) {
                toast(r && r.ok ? '已恢复' : '恢复失败');
                if (r && r.ok) loadEvent(S.ev.id);
              });
            });
          };
        });
      });
    }
    if (S.setSec === 'danger') {
      el('cCopy').onclick = function () {
        askText('复制赛事', '新赛事名称', S.ev.name + '（副本）').then(function (v) {
          if (!v) return;
          apiCall('/admin/events', { method: 'POST', body: JSON.stringify({ name: v }) }).then(function (j) {
            if (!(j && j.ok)) { toast('创建失败'); return; }
            var nid = j.event.id;
            apiCall('/admin/events/' + nid).then(function (raw) {
              var cur = norm(raw.event || raw);
              cur.name = v; cur.status = 'draft';
              cur.startDate = S.ev.startDate; cur.endDate = S.ev.endDate; cur.venue = S.ev.venue;
              cur.config = S.ev.config; cur.pitches = S.ev.pitches; cur.groups = S.ev.groups; cur.fixtures = S.ev.fixtures;
              API.saveEvent(cur).then(function (r2) {
                toast(r2 && r2.ok ? '已复制为草稿赛事' : '复制失败');
                if (r2 && r2.ok) start();
              });
            });
          });
        });
      };
      el('cDel').onclick = deleteEventFlow;
    }
  }

  function saveConf() {
    mutateEvent(function (cur) {
      var c = cur.config;
      if (S.setSec === 'base') {
          cur.status = el('cSt').value;
        cur.name = el('cName').value.trim() || cur.name;
        cur.startDate = el('cSd').value; cur.endDate = el('cEd').value; cur.venue = el('cVe').value;
      } else if (S.setSec === 'rules') {
        c.points = { win: num('cW') || 0, draw: num('cD') || 0, loss: num('cL') || 0 };
        c.groupDrawAllowed = el('cDraw').checked;
        c.maxScore = num('cMax') || 99;
        c.discipline = {
          yellowToSuspend: Math.max(0, num('cYel') || 0),
          redSuspendGames: Math.max(0, num('cRed') == null ? 1 : num('cRed'))
        };
      } else if (S.setSec === 'format') {
        c.format = el('cFmt').value;
        if (c.format === 'swiss') c.sched.swissRounds = num('cSwiss') || 4;
        c.sched.maxPerTeamPerDay = num('cMaxday') || 2;
      } else if (S.setSec === 'show') {
        c.notice = el('cNotice').value.trim();
        if (!c.showKoLabels || typeof c.showKoLabels !== 'object') c.showKoLabels = {};
        el('main').querySelectorAll('[data-lbl]').forEach(function (cb) {
          c.showKoLabels[cb.getAttribute('data-lbl')] = cb.checked;
        });
      } else if (S.setSec === 'access') {
        cur.accessCode = el('cCode').value.trim();
      }
    }, '已保存');
  }

  /* ---------- 顶栏与全局事件 ---------- */
  el('evPick').onclick = function (e) {
    e.stopPropagation();
    var on = el('evMenu').classList.toggle('on');
    el('evPick').classList.toggle('on', on);
  };
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#evMenu')) return;
    if (e.target.closest && e.target.closest('#evPick')) return;
    el('evMenu').classList.remove('on');
    el('evPick').classList.remove('on');
  });

  el('btnPub').onclick = function () {
    if (!S.ev) return;
    var btn = el('btnPub'); btn.disabled = true;
    apiCall('/admin/events/' + S.ev.id + '/publish', { method: 'POST', body: '{}' }).then(function (j) {
      btn.disabled = false;
      if (!(j && j.ok)) { toast((j && j.error) || '发布失败'); return; }
      toast('已发布，观众端已同步');
      return loadEvent(S.ev.id); /* 重新拉一次，状态标签和指示灯才会变成「已上线」 */
    }).catch(function () { btn.disabled = false; toast('发布失败'); });
  };
  el('btnViewer').onclick = function () { window.open('index.html', '_blank'); };
  el('btnLive').onclick = function () { window.open('live.html', '_blank'); };
  function bindTabBar(node) {
    if (!node) return;
    node.addEventListener('click', function (e) {
      var a = e.target.closest('[data-tab]');
      if (!a) return;
      S.tab = a.getAttribute('data-tab');
      S.pick = null;
      syncTabs(); render();
      el('main').scrollTop = 0;
    });
  }
  bindTabBar(el('rail'));
  bindTabBar(el('mNav'));
  document.addEventListener('click', function (e) {
    /* 「排时间」按钮：拿起一场比赛，下一步点格子放下 */
    var pk = e.target.closest && e.target.closest('[data-pick]');
    if (pk) {
      e.stopPropagation();
      S.pick = pk.getAttribute('data-pick');
      S.sel = null;
      render();
      toast('点一下下面的「日期 × 场地」格子放进去（再点一次按钮取消）');
      return;
    }
    var cel = e.target.closest && e.target.closest('.cell');
    if (cel && S.pick && S.tab === 'sched') {
      if (cel.getAttribute('data-day') === 'untimed') clearFixtureTime(S.pick);
      else openPlace(S.pick, cel.getAttribute('data-day'), cel.getAttribute('data-pitch'));
      return;
    }
    var c = e.target.closest('.mcard');
    if (c && (S.tab === 'sched' || S.tab === 'all')) {
      if (S.pick === c.getAttribute('data-fid')) { S.pick = null; render(); return; } /* 再点一次取消拿起 */
      S.pick = null;
      S.sel = c.getAttribute('data-fid');
      render();
      if (window.innerWidth <= 1100) el('side').classList.add('on');
      return;
    }
    if (e.target === el('dlgMask')) dlgClose();
    if (window.innerWidth <= 1100 && !(e.target.closest && e.target.closest('#side'))) el('side').classList.remove('on');
  });
  /* ---------- 拖拽排赛程 ---------- */
  document.addEventListener('dragstart', function (e) {
    var c = e.target.closest && e.target.closest('.mcard');
    if (!c || (S.tab !== 'sched' && S.tab !== 'all')) return;
    S.dragFid = c.getAttribute('data-fid');
    try { e.dataTransfer.setData('text/plain', S.dragFid); e.dataTransfer.effectAllowed = 'move'; } catch (x) { }
  });
  document.addEventListener('dragover', function (e) {
    if (!S.dragFid) return;
    var t = e.target.closest && (e.target.closest('.cell') || e.target.closest('#pool'));
    if (!t) return;
    e.preventDefault();
    t.classList.add('dragover');
  });
  document.addEventListener('dragleave', function (e) {
    var t = e.target.closest && (e.target.closest('.cell') || e.target.closest('#pool'));
    if (t) t.classList.remove('dragover');
  });
  document.addEventListener('drop', function (e) {
    if (!S.dragFid) return;
    var cell = e.target.closest && e.target.closest('.cell');
    var poolEl = e.target.closest && e.target.closest('#pool');
    if (!cell && !poolEl) return;
    e.preventDefault();
    var fid = S.dragFid;
    S.dragFid = null;
    document.querySelectorAll('.dragover').forEach(function (x) { x.classList.remove('dragover'); });
    if (poolEl || (cell && cell.getAttribute('data-day') === 'untimed')) { clearFixtureTime(fid); return; }
    openPlace(fid, cell.getAttribute('data-day'), cell.getAttribute('data-pitch'));
  });
  document.addEventListener('dragend', function () {
    S.dragFid = null;
    document.querySelectorAll('.dragover').forEach(function (x) { x.classList.remove('dragover'); });
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.id === 'sFin' && t.checked) { var p = el('sPp'); if (p) p.checked = false; }
    if (t && t.id === 'sPp' && t.checked) { var f2 = el('sFin'); if (f2) f2.checked = false; toast('已标延期：这场不计积分'); }
  });

  boot();
})();
