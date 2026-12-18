/* 管理台 v2：新信息架构（概览/队伍/抽签/赛程/设置） */
(function () {
  var EVENTS = [], CUR = null;
  var state = { tab: 'home', gi: 0, setSec: 'rules', filter: 'all', pots: false, dirty: {} };
  var app = document.getElementById('app');
  function getCur() { return CUR; }
  var ADMIN = window.ADMIN || {};
  function esc(s) { return ADMIN.esc(s); }
  function stageLabel(ev, f) { return ADMIN.stageLabel(ev, f); }
  var $ = function (s) { return document.querySelector(s); };
  var tt;
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('on'); }, 2200); }
  function dlg(html) { $('#dlgBody').innerHTML = html; $('#dlgMask').classList.add('on'); }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(function () { toast('已复制'); }, function () { legacyCopy(t); });
      return;
    }
    legacyCopy(t);
  }
  function legacyCopy(t) {
    var ta = document.createElement('textarea');
    ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    toast(ok ? '已复制' : '复制失败，请手动选择');
  }
  function closeDlg() { $('#dlgMask').classList.remove('on'); }
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('[data-close]');
    if (c) closeDlg();

  });

  /* ---------- 数据 ---------- */
  function refresh() {
    if (!CUR) return Promise.resolve();
    return API.adminEvent(CUR.id).then(function (ev) {
      CUR = norm(ev);
      renderEvSel();
      render();
    });
  }
  function loadAll() {
    return API.adminList().then(function (j) {
      if (!j || !j.ok) return;
      return Promise.all(j.events.map(function (e) { return API.adminEvent(e.id); })).then(function (list) {
        EVENTS = list.filter(Boolean);
        if (!CUR || !EVENTS.some(function (e) { return e.id === CUR.id; })) CUR = EVENTS[0] || null;
        renderEvSel();
        render();
      });
    });
  }
  function mutate(fn, label) {
    if (!CUR) return Promise.resolve();
    var r;
    try { r = fn ? fn(CUR) : null; } catch (e) { toast(e.message); return Promise.resolve(); }
    return Promise.resolve(r).then(function () {
      return save();
    }).then(function () {
      return refresh();
    }).then(function () {
      if (label) toast(label);
    }).catch(function (e) { toast(e.message || '操作失败'); });
  }
  function save() {
    if (!CUR) return Promise.reject(new Error('无赛事'));
    return API.saveEvent(CUR).then(function (j) {
      if (!j || !j.ok) {
        if (j && j.error && j.error.indexOf('修改') >= 0) {
          toast('数据已在别处更新，已自动刷新，请再试一次');
          loadAll();
        }
        throw new Error((j && j.error) || '保存失败');
      }
      if (j.rev != null) CUR.rev = j.rev;
      toast('已保存');
    });
  }

  function norm(ev) {
    if (!ev) return null;
    ev.groups = ev.groups || [];
    ev.pitches = ev.pitches || [];
    ev.fixtures = ev.fixtures || [];
    ev.config = ev.config || {};
    ev.config.tieBreakers = ev.config.tieBreakers || ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'];
    ev.groups.forEach(function (g) { g.teams = g.teams || []; });
    return ev;
  }
  function ask(title, label, value, cb, secondLabel, secondValue) {
    dlg('<h3>' + title + '</h3>' +
      '<label class="fld"><span>' + label + '</span><input id="ask1" value="' + esc(value || '') + '"></label>' +
      (secondLabel ? '<label class="fld"><span>' + secondLabel + '</span><input id="ask2" type="number" value="' + (secondValue || 2) + '"></label>' : '') +
      '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>取消</button>' +
      '<button class="btn primary" id="askOk">确定</button></div>');
    $('#ask1').focus();
    $('#askOk').onclick = function () {
      var v = $('#ask1').value.trim();
      if (!v) { toast('请输入名称'); return; }
      var v2 = $('#ask2') ? +$('#ask2').value : null;
      closeDlg(); cb(v, v2);
    };
  }
  function renderEvSel() {
    var sel = $('#evSel');
    sel.innerHTML = (EVENTS.map(function (e) {
      return '<option value="' + e.id + '"' + (CUR && e.id === CUR.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('') || '<option value="">暂无赛事</option>') + '<option value="__new">＋ 新建赛事…</option>';
  }
  function switchEvent(id) {
    return API.adminEvent(id).then(function (ev) { CUR = norm(ev); state.gi = 0; renderEvSel(); render(); });
  }
  $('#evSel').onchange = function () {
    if (this.value === '__new') { startWizard(); this.value = CUR ? CUR.id : ''; return; }
    switchEvent(this.value);
  };
  $('#tabs').onclick = function (e) {
    var t = e.target.closest('[data-t]');
    if (!t) return;
    state.tab = t.dataset.t;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === t); });
    render();
  };
  $('#pubBtn').onclick = function () {
    if (!CUR) return;
    save().then(function () { return API.publish(CUR.id); }).then(function (j) {
      if (j && j.ok) { toast('已发布，老师刷新就能看到'); loadAll(); } else toast('发布失败');
    }).catch(function (e) { toast(e.message); });
  };
  $('#moreBtn').onclick = function () {
    dlg('<h3>更多</h3>' +
      '<div class="row" style="flex-direction:column;align-items:stretch;gap:8px">' +
      '<button class="btn" id="mBackup">备份与恢复</button>' +
      '<button class="btn" id="mAudit">操作记录</button>' +
      '<button class="btn ghost" id="mLogout">退出登录</button></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" data-close>关闭</button></div>');
    $('#mLogout').onclick = function () { API.logout().then(function () { location.reload(); }); };
    $('#mBackup').onclick = function () {
      API.backups().then(function (j) {
        var list = (j && j.backups) || [];
        dlg('<h3>备份</h3>' + (list.length ? list.slice(0, 12).map(function (b) {
          return '<div class="lrow"><span>' + esc(b.name) + '</span><div class="sp"></div>' +
            '<button class="btn sm ghost" data-restore="' + esc(b.name) + '">回滚</button></div>';
        }).join('') : '<div class="hint">还没有备份</div>') +
          '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>关闭</button></div>');
      });
      Array.prototype.forEach.call(document.querySelectorAll('[data-restore]'), function (el) {
        el.onclick = function () {
          var nm = el.dataset.restore;
          if (!confirm('回滚到 ' + nm + '？当前数据会先自动备份。')) return;
          API.restore(nm).then(function (r) {
            if (r && r.ok) { closeDlg(); toast('已回滚'); CUR = null; loadAll(); }
            else toast((r && r.error) || '回滚失败');
          });
        };
      });
    };
    $('#mAudit').onclick = function () {
      var a = (CUR && CUR.audit) || [];
      dlg('<h3>操作记录</h3>' + (a.length ? a.slice(0, 30).map(function (x) {
        return '<div class="hint">' + esc((x.at || '').slice(5, 16).replace('T', ' ')) + ' · ' + esc(x.action) + ' · ' + esc(x.target) + '</div>';
      }).join('') : '<div class="hint">还没有记录</div>') +
        '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>关闭</button></div>');
    };
  };

  /* ---------- 概览 ---------- */
  function tabHome() {
    if (!CUR) return '<div class="card"><div class="cb"><div class="hint">还没有赛事，点右上角选「＋ 新建…」</div>' +
      '<div style="margin-top:10px"><button class="btn primary" id="newEv">＋ 新建赛事</button></div></div></div>';
    var fx = CUR.fixtures || [], done = fx.filter(function (f) { return f.status === 'finished'; }).length;
    var noTime = fx.filter(function (f) { return f.status !== 'finished' && (!f.kickoff || !f.pitchId); }).length;
    var h = '<div class="stats">' +
      '<div class="st"><b>' + (CUR.groups || []).reduce(function (s, g) { return s + (g.teams || []).length; }, 0) + '</b><span>队伍</span></div>' +
      '<div class="st"><b>' + fx.length + '</b><span>场次</span></div>' +
      '<div class="st"><b>' + done + '</b><span>完赛</span></div>' +
      '<div class="st"><b style="color:' + (noTime ? '#f5b942' : '#22d3ee') + '">' + noTime + '</b><span>未排时间</span></div></div>';

    var todos = '';
    todos += '<div class="todo' + (noTime ? '' : ' done') + '"><i></i><div>' + (noTime ? noTime + ' 场还没排时间场地' : '所有场次都已排好时间场地') + '</div></div>';
    todos += '<div class="todo' + (CUR.publishedAt ? ' done' : '') + '"><i></i><div>' + (CUR.publishedAt ? '已发布过（' + String(CUR.publishedAt).slice(5, 16).replace('T', ' ') + '）' : '还没发布，老师看不到') + '</div></div>';
    todos += '<div class="todo' + ((CUR.groups || []).some(function (g) { return (g.teams || []).length; }) ? ' done' : '') + '"><i></i><div>队伍：' + (CUR.groups || []).length + ' 个组别</div></div>';
    todos += '<div class="todo' + ((CUR.pitches || []).length ? ' done' : '') + '"><i></i><div>场地：' + ((CUR.pitches || []).length || '未设置') + '</div></div>';
    h += '<div class="card"><div class="ch"><h2>接下来做什么</h2><span class="sub">' +
      (CUR.status === 'draft' ? '草稿' : '已上线') + ' · ' + (CUR.publishedAt ? '已发布' : '未发布') + '</span></div><div class="cb">' + todos +
      '<div class="hint" style="margin-top:8px">改完点右上角「发布」，家长和老师看到的是发布那一刻的数据。</div></div></div>';

    h += '<div class="card"><div class="ch"><h2>快捷</h2></div><div class="cb"><div class="row">' +
      '<button class="btn sm" data-go="teams">导入队伍</button>' +
      '<button class="btn sm" data-go="draw">小组抽签</button>' +
      '<button class="btn sm" data-go="sched">排时间场地</button>' +
      (CUR.status === 'draft' ? '<button class="btn sm primary" id="goLive">上线</button>' : '') +
      '</div></div></div>';

    h += '<div class="card wide"><div class="ch"><h2>积分榜</h2><span class="sub">当前年龄组</span></div><div class="cb" id="rankBox"><div class="hint">加载中…</div></div></div>';
    h += '<div class="card wide"><div class="ch"><h2>危险操作</h2></div><div class="cb"><div class="row">' +
      '<button class="btn sm ghost" id="dupEv">复制赛事</button>' +
      '<button class="btn sm danger" id="delEv">删除赛事</button></div>' +
      '<div class="hint" style="margin-top:8px">删除会连队伍和场次一起删，删前自动备份。</div></div></div>';
    return h;
  }

  /* ---------- 队伍 ---------- */
  function groupIdx() { return Math.min(state.gi, (CUR.groups || []).length - 1); }

  /* ---------- 抽签 ---------- */

  /* ---------- 赛程 ---------- */
  function teamName(id) {
    var n = '待定';
    (CUR.groups || []).forEach(function (g) { (g.teams || []).forEach(function (t) { if (t.id === id) n = t.name; }); });
    return n;
  }
  function rowHtml(f) {
    var pit = (CUR.pitches || []).filter(function (p) { return p.id === f.pitchId; })[0];
    var seqTag = '<span class="tag gray">' + (f.stage === 'ko' ? (f.third ? '季军赛' : stageLabel(CUR, f)) : ('第' + f.round + '轮')) + ' · 第' + (f.seq || 0) + '场</span>';
    var st = { scheduled: '未开始', live: '进行中', finished: '完赛', cancelled: '取消', postponed: '延期' }[f.status] || f.status;
    return '<div class="mt" data-fid="' + f.id + '">' + seqTag +
      '<span class="t">' + esc(teamName(f.homeTeamId)) + '</span>' +
      '<input type="number" class="hs" value="' + (f.homeScore == null ? '' : f.homeScore) + '">' +
      '<span class="sc">:</span>' +
      '<input type="number" class="as" value="' + (f.awayScore == null ? '' : f.awayScore) + '">' +
      '<span class="t" style="text-align:right">' + esc(teamName(f.awayTeamId)) + '</span>' +
      '<div style="flex-basis:100%;display:flex;gap:6px;margin-top:4px;align-items:center">' +
      '<input type="datetime-local" class="kt" value="' + (f.kickoff ? String(f.kickoff).slice(0, 16) : '') + '">' +
      '<select class="pt"><option value="">场地</option>' + (CUR.pitches || []).map(function (p) {
        return '<option value="' + p.id + '"' + (f.pitchId === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('') + '</select>' +
      '<label class="hint row" style="gap:4px"><input type="checkbox" class="cb-fin"' + (f.status === 'finished' ? ' checked' : '') + '> 完赛</label>' +
      '<label class="hint row" style="gap:4px"><input type="checkbox" class="cb-pp"' + (f.status === 'postponed' ? ' checked' : '') + '> 延期</label>' +
      (!f.kickoff ? '<span class="tag warn">未排时间</span>' : '') +
      '</div>' +
      '<div style="flex-basis:100%;display:flex;gap:8px;align-items:center;margin-top:4px;flex-wrap:wrap">' +
      '<span class="hint">加时</span><input type="number" class="eh" style="width:44px" value="' + (f.extraHome == null ? '' : f.extraHome) + '">' +
      '<span class="hint">:</span><input type="number" class="ea" style="width:44px" value="' + (f.extraAway == null ? '' : f.extraAway) + '">' +
      '<span class="hint">点球</span><input type="number" class="ph" style="width:44px" value="' + (f.penHome == null ? '' : f.penHome) + '">' +
      '<span class="hint">:</span><input type="number" class="pa" style="width:44px" value="' + (f.penAway == null ? '' : f.penAway) + '">' +
      '<select class="ab" style="width:auto"><option value="">无弃权</option>' +
      '<option value="home"' + (f.abandoned === 'home' ? ' selected' : '') + '>主队弃权 0:3</option>' +
      '<option value="away"' + (f.abandoned === 'away' ? ' selected' : '') + '>客队弃权 3:0</option></select>' +
      '<button type="button" class="btn sm ghost goBtn">进球' + ((f.goals && f.goals.length) ? ' ' + f.goals.length : '') + '</button>' +
      '</div></div>';
  }

  /* ---------- 设置 ---------- */
  function ctxOf() {
    return {
      get CUR() { return CUR; }, state: state, esc: esc, API: API, toast: toast,
      save: save, loadAll: loadAll, switchEvent: switchEvent, render: render,
      groupIdx: groupIdx, norm: norm, stageLabel: stageLabel, rowHtml: rowHtml,
      openGoals: openGoals, fillRank: fillRank,
      fillKoProgress: fillKoProgress, ask: typeof ask === 'function' ? ask : null,
      dlgClose: typeof dlgClose === 'function' ? dlgClose : null,
      copyText: typeof copyText === 'function' ? copyText : null
    };
  }
  var tabTeams = window.ADMIN.makeTeams(ctxOf());
  var tabDraw = window.ADMIN.makeDraw(ctxOf());
  var tabSched = window.ADMIN.makeSched(ctxOf());
  var tabConf = window.ADMIN.makeSettings({
    get CUR() { return CUR; }, state: state, esc: esc, API: API, toast: toast, save: save, loadAll: loadAll,
    groupIdx: groupIdx, norm: norm, render: render, switchEvent: switchEvent
  });

  /* ---------- 渲染与绑定 ---------- */
  function render() {
    if (!CUR) { app.innerHTML = '<div class="card"><div class="cb"><div class="hint">还没有赛事</div></div></div>'; return; }
    var html = state.tab === 'home' ? tabHome() : state.tab === 'teams' ? tabTeams()
      : state.tab === 'draw' ? tabDraw() : state.tab === 'sched' ? tabSched() : tabConf();
    app.innerHTML = html;
    bind();
    if (state.tab === 'home' && CUR) fillRank();
    if (state.tab === 'draw' && CUR) fillKoProgress();
  }

  function bind() {
    Array.prototype.forEach.call(app.querySelectorAll('[data-sec]'), function (el) {
      el.onclick = function () { el.parentNode.classList.toggle('open'); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-g]'), function (el) {
      el.onclick = function () { state.gi = +el.dataset.g; render(); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-go]'), function (el) {
      el.onclick = function () {
        state.tab = el.dataset.go;
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x.dataset.t === state.tab); });
        render();
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-set]'), function (el) {
      el.onclick = function () { state.setSec = el.dataset.set; render(); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-f]'), function (el) {
      el.onclick = function () { state.filter = el.dataset.f; render(); };
    });

    var g = CUR.groups[groupIdx()];
    /* 队伍 */
    var at = $('#addTeam');
    if (at) at.onclick = function () {
      ask('添加队伍', '队伍名称', '', function (name) {
        g.teams.push({ id: 't-' + Date.now().toString(36), name: name, slot: null, subGroupId: '' });
        save().then(loadAll).catch(function (e) { toast(e.message); });
      });
    };
    var it = $('#impTeams');
    if (it) it.onclick = function () {
      dlg('<h3>批量导入队伍</h3><div class="hint">一行一队；也可以粘「组别,队名,领队,教练,队员」。</div>' +
        '<textarea id="impText" rows="8" style="margin-top:8px"></textarea>' +
        '<div class="hint" id="impPrev" style="margin-top:6px"></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>取消</button>' +
        '<button class="btn primary" id="impGo">导入</button></div>');
      $('#impText').oninput = function () {
        var n = this.value.split(/\r?\n/).filter(function (l) { return l.trim(); }).length;
        $('#impPrev').textContent = n ? ('将导入 ' + n + ' 行') : '';
      };
      $('#impGo').onclick = function () {
        var rows = $('#impText').value.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) {
          var p = l.split(/[,\t]/).map(function (s) { return s.trim(); });
          if (p.length === 1) return { group: (CUR.groups[groupIdx()] || {}).name || '未分组', team: p[0] };
          return { group: p[0], team: p[1], manager: p[2], coaches: p[3], players: p[4] };
        });
        API.importTeams(CUR.id, rows).then(function (j) {
          closeDlg(); toast(j && j.ok ? '已导入' : '导入失败'); loadAll();
        });
      };
    };
    Array.prototype.forEach.call(app.querySelectorAll('[data-ren]'), function (el) {
      el.onclick = function () {
        var t = g.teams[+el.dataset.ren];
        var name = prompt('新队名', t.name); if (!name) return;
        t.name = name; save().then(loadAll);
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-delt]'), function (el) {
      el.onclick = function () {
        if (!confirm('删除这支队伍？')) return;
        g.teams.splice(+el.dataset.delt, 1); save().then(loadAll);
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-pot]'), function (el) {
      el.onchange = function () { g.teams[+el.dataset.pot].pot = el.value; save(); };
    });
    var pt = $('#potToggle');
    if (pt) pt.onclick = function () { state.pots = !state.pots; render(); };
    var ag = $('#addGroup');
    if (ag) ag.onclick = function () {
      ask('增加年龄组', '组别名称（如 一年级）', '', function (name, adv) {
        CUR.groups.push({ id: 'g-' + Date.now().toString(36), name: name, teams: [], advance: adv || 2 });
        save().then(loadAll).catch(function (e) { toast(e.message); });
      }, '每组出线名额', 2);
    };
    var dg = $('#delGroup');
    if (dg) dg.onclick = function () {
      if (!confirm('删除「' + g.name + '」及其队伍？')) return;
      CUR.groups.splice(groupIdx(), 1); save().then(loadAll);
    };

    /* 抽签 */
    var rd = $('#randDraw');
    if (rd) rd.onclick = function () {
      API.adminEvent(CUR.id).then(function (ev) {
        CUR = norm(ev);
        var g2 = CUR.groups[groupIdx()];
        var teams = (g2.teams || []).slice();
        if (teams.length < 2) { toast('队伍太少，先去队伍页加队伍'); return; }
        var cnt = Math.max(1, Math.ceil(teams.length / 4));
        if (state.pots) {
          ['A', 'B', 'C', 'D'].forEach(function (p) {
            var inPot = teams.filter(function (t) { return t.pot === p; });
            for (var i = inPot.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t2 = inPot[i]; inPot[i] = inPot[j]; inPot[j] = t2; }
            inPot.forEach(function (t, i) { t._potSlot = String.fromCharCode(65 + (i % cnt)); });
          });
        }
        for (var i = teams.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t3 = teams[i]; teams[i] = teams[j]; teams[j] = t3; }
        var per = {}, slots = {};
        teams.forEach(function (t, idx) {
          var L = state.pots && t._potSlot ? t._potSlot : String.fromCharCode(65 + (idx % cnt));
          per[L] = (per[L] || 0) + 1;
          slots[t.id] = L + per[L];
        });
        API.draw(CUR.id, slots).then(function () { return refresh(); });
      });
    };
    var fd = $('#fillDraw');
    if (fd) fd.onclick = function () { API.fillDraw(CUR.id, g.id).then(function (j) { toast(j && j.ok ? ('补齐 ' + j.filled + ' 队') : '失败'); loadAll(); }); };
    var cd = $('#clearDraw');
    if (cd) cd.onclick = function () {
      g.teams.forEach(function (t) { t.slot = null; t.subGroupId = ''; });
      g.draw = { locked: false }; g.subGroups = [];
      save().then(loadAll);
    };
    var ld = $('#lockDraw');
    if (ld) ld.onclick = function () {
      el = ld; el.disabled = true;
      API.adminEvent(CUR.id).then(function (ev) {
        CUR = norm(ev);
        var cur = CUR.groups[groupIdx()];
        var willLock = !(cur.draw && cur.draw.locked);
        if (!willLock) {
          cur.draw = Object.assign({}, cur.draw, { locked: false });
          API.updateGroup(CUR.id, cur.id, { draw: cur.draw }).then(function () { el.disabled = false; loadAll(); });
          return;
        }
        if (!(cur.teams || []).some(function (t) { return !!t.slot; })) { el.disabled = false; toast('先抽签落位，再锁定'); return; }
        API.lockDraw(CUR.id, cur.id).then(function (r2) {
          el.disabled = false;
          if (r2 && r2.ok) { toast('已锁定并生成 ' + r2.created + ' 场'); switchEvent(CUR.id).then(function () { loadAll(); }); }
          else toast((r2 && r2.error) || '失败');
        });
      });
    };
    var cu = $('#copyUrl');
    if (cu) cu.onclick = function () {
      var el = $('#drawUrl'); el.select();
      document.execCommand('copy'); toast('链接已复制');
    };
    var ka = $('#koAuto');
    if (ka) ka.onclick = function () {
      var mode = document.getElementById('koMode').value;
      var adv = +document.getElementById('advN').value || 2;
      var avoidEl = document.getElementById('koAvoid');
      var avoid = avoidEl ? avoidEl.checked : true;
      if (!confirm('按当前设置生成淘汰赛？会覆盖旧的淘汰赛场次。')) return;
      API.koAuto(CUR.id, adv, mode, avoid, (CUR.groups[groupIdx()] || {}).id || '').then(function (j) {
        if (j && j.ok) { toast('已生成 ' + j.created + ' 场'); switchEvent(CUR.id).then(function () { loadAll(); }); } else toast((j && j.error) || '失败');
      });
    };
    var kl = $('#koLink');
    if (kl) kl.onclick = function () {
      var url = location.origin + '/league/draw.html?e=' + CUR.id + '&ko=1&rule=' + $('#koMode').value;
      dlg('<h3>淘汰赛抽签链接</h3><div class="row"><input readonly style="flex:1" id="koUrl" value="' + esc(url) + '">' +
        '<button class="btn sm" id="koCopy">复制</button></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>关闭</button></div>');
      $('#koCopy').onclick = function () { $('#koUrl').select(); document.execCommand('copy'); toast('已复制'); };
    };
    var kap = $('#koApply');
    if (kap) kap.onclick = function () {
      API.koBoard(CUR.id).then(function (bd) {
        var b = (bd && bd.board) || {};
        var taken = Object.keys(b.placed || {}).length;
        var need = b.size || 0;
        if (!taken) { toast('还没有队伍抽签'); return; }
        if (need && taken < need) { toast('还差 ' + (need - taken) + ' 队没抽，抽满再应用'); return; }
        if (!confirm('用抽签结果生成 ' + taken + ' 支队的淘汰赛对阵？')) return;
        API.koApply(CUR.id, 'rank').then(function (j) {
          if (j && j.ok) { toast('已生成赛程'); switchEvent(CUR.id).then(function () { loadAll(); }); } else toast((j && j.error) || '失败');
        });
      });
    };

    /* 赛程 */
    /* 收集页面上所有行的比分/时间/场地/状态到 CUR（进球弹窗保存前也调用，防止手输比分被旧数据冲掉） */
    function harvestRows() {
      var rows = app.querySelectorAll('.mt');
      var n = 0;
      Array.prototype.forEach.call(rows, function (row) {
        var f = (CUR.fixtures || []).filter(function (x) { return x.id === row.dataset.fid; })[0];
        if (!f) return;
        var hs = row.querySelector('.hs').value, as = row.querySelector('.as').value;
        var kt = row.querySelector('.kt').value, pt = row.querySelector('.pt').value;
        var finEl = row.querySelector('.cb-fin'), ppEl = row.querySelector('.cb-pp');
        var st = (finEl && finEl.checked) ? 'finished' : ((ppEl && ppEl.checked) ? 'postponed' : 'scheduled');
        f.homeScore = hs === '' ? null : +hs;
        f.awayScore = as === '' ? null : +as;
        f.kickoff = kt ? (kt.length === 16 ? kt + ':00+08:00' : kt) : null;
        f.pitchId = pt;
        f.status = st;
        var eh = row.querySelector('.eh'), ea = row.querySelector('.ea');
        var ph = row.querySelector('.ph'), pa = row.querySelector('.pa'), ab = row.querySelector('.ab');
        f.extraHome = (eh && eh.value !== '') ? +eh.value : null;
        f.extraAway = (ea && ea.value !== '') ? +ea.value : null;
        f.penHome = (ph && ph.value !== '') ? +ph.value : null;
        f.penAway = (pa && pa.value !== '') ? +pa.value : null;
        f.abandoned = (ab && ab.value) ? ab.value : null;
        n++;
      });
      return n;
    }
    var ss = $('#saveSched');
    if (ss) ss.onclick = function () {
      var n = harvestRows();
      save().then(function () { toast('已保存 ' + n + ' 场'); return switchEvent(CUR.id); }).then(function () { loadAll(); });
    };
    var as2 = $('#autoSched');
    if (as2) as2.onclick = function () {
      if (!(CUR.pitches || []).length) { toast('先去「设置 → 场地」加一个场地'); state.setSec = 'pitch'; state.tab = 'conf'; Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x.dataset.t === 'conf'); }); render(); return; }
      var dates = prompt('比赛日期，逗号分隔（如 2026-12-01,2026-12-02）', '2026-12-01');
      if (!dates) return;
      API.scheduleAuto(CUR.id, {
        dates: dates.split(/[,，\s]+/).filter(Boolean),
        dayStart: '09:00', dayEnd: '17:00', slotMinutes: 40, gapMinutes: 10, maxPerTeamPerDay: 2
      }).then(function (j) {
        if (j && j.ok) { toast('已排 ' + j.assigned + ' 场' + (j.failed ? '，' + j.failed + ' 场排不下' : '')); loadAll(); }
        else toast((j && j.error) || '失败');
      });
    };
    var es = $('#expSched');
    if (es) es.onclick = function () { window.open(API.exportUrl(CUR.id), '_blank'); };
    var is = $('#impSched');
    if (is) is.onclick = function () {
      dlg('<h3>导入排期</h3><div class="hint">列：组别, 轮次, 阶段, 主队, 客队, 日期时间, 场地（阶段可省）。</div>' +
        '<textarea id="impSchText" rows="8" style="margin-top:8px"></textarea>' +
        '<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-close>取消</button>' +
        '<button class="btn primary" id="impSchGo">导入</button></div>');
      $('#impSchGo').onclick = function () {
        var rows = $('#impSchText').value.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) {
          var p = l.split(/[,\t]/).map(function (s) { return s.trim(); });
          if (/^(组别|年龄组)$/.test(p[0])) return null;
          var hasStage = ['group', 'r2', 'qf', 'sf', 'final', 'ko'].indexOf(p[2]) >= 0;
          return { group: p[0], round: p[1], home: hasStage ? p[3] : p[2], away: hasStage ? p[4] : p[3], time: hasStage ? p[5] : p[4], pitch: hasStage ? p[6] : p[5] };
        }).filter(Boolean);
        API.importFixtures(CUR.id, rows).then(function (j) {
          closeDlg();
          toast(j && j.ok ? ('导入 ' + j.matched + ' 场' + (j.missed && j.missed.length ? '，' + j.missed.length + ' 场没匹配' : '')) : '失败');
          loadAll();
        });
      };
    };

    /* 设置 */
    var cs = $('#confSave');
    if (cs) cs.onclick = function () {
      var c = CUR.config;
      if ($('#c-w')) {
        c.points = { win: +$('#c-w').value, draw: +$('#c-d').value, loss: +$('#c-l').value };
        c.abandonScore = { winner: +$('#c-ab').value, loser: 0 };
        c.matchTime = { first: +$('#c-h1').value, second: +$('#c-h2').value, break: +$('#c-break').value };
        c.players = { onField: +$('#c-on').value, subs: +$('#c-sub').value };
        c.groupDrawAllowed = $('#c-drawallow').checked;
      }
      if ($('#c-format')) {
        c.format = $('#c-format').value;
        c.sched = c.sched || {};
        if ($('#c-swiss')) c.sched.swissRounds = +$('#c-swiss').value;
        c.sched.maxPerTeamPerDay = +$('#c-maxday').value;
        c.sched.gapMinutes = +$('#c-gap').value;
      }
      if ($('#c-view')) {
        c.view = { groupStageBy: $('#c-view').value };
        if (!c.showKoLabels || typeof c.showKoLabels !== 'object') c.showKoLabels = {};
        Array.prototype.forEach.call(app.querySelectorAll('[data-lbl]'), function (el) {
          c.showKoLabels[el.dataset.lbl] = el.checked;
        });
      }
      if ($('#c-code')) CUR.accessCode = $('#c-code').value.trim();
      save().then(loadAll);
    };
    var fmtSel = document.getElementById('c-format');
    if (fmtSel) fmtSel.onchange = function () {
      CUR.config.format = this.value;
      save().then(function () { render(); }).catch(function (e) { toast(e.message); });
    };    var dla = document.getElementById('c-drawallow');
    if (dla) dla.onchange = function () {
      CUR.config.groupDrawAllowed = this.checked;
      save().catch(function (e) { toast(e.message); });
    };
    Array.prototype.forEach.call(app.querySelectorAll('[data-lbl]'), function (el) {
      el.onchange = function () {
        if (!CUR.config.showKoLabels || typeof CUR.config.showKoLabels !== 'object') CUR.config.showKoLabels = {};
        CUR.config.showKoLabels[el.dataset.lbl] = el.checked;
        save().catch(function (e) { toast(e.message); });
      };
    });
    var kmSel = document.getElementById('koMode');
    if (kmSel) kmSel.onchange = function () {
      CUR.config.koRules = CUR.config.koRules || {};
      CUR.config.koRules.mode = this.value;
      save().then(function () { render(); }).catch(function (e) { toast(e.message); });
    };
    Array.prototype.forEach.call(app.querySelectorAll('[data-tbup]'), function (el) {
      el.onclick = function () {
        var i = +el.dataset.tbup; if (i <= 0) return;
        var a = CUR.config.tieBreakers; var t = a[i - 1]; a[i - 1] = a[i]; a[i] = t; save().then(render);
      };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-tbdn]'), function (el) {
      el.onclick = function () {
        var i = +el.dataset.tbdn; var a = CUR.config.tieBreakers; if (i >= a.length - 1) return;
        var t = a[i + 1]; a[i + 1] = a[i]; a[i] = t; save().then(render);
      };
    });
    var ap2 = $('#addPitch');
    if (ap2) ap2.onclick = function () {
      ask('增加场地', '场地名称', '', function (n) {
        CUR.pitches = CUR.pitches || [];
        CUR.pitches.push({ id: 'p' + Date.now().toString(36), name: n, order: CUR.pitches.length + 1 });
        save().then(loadAll).catch(function (e) { toast(e.message); });
      });
    };
    Array.prototype.forEach.call(app.querySelectorAll('[data-delp]'), function (el) {
      el.onclick = function () { CUR.pitches.splice(+el.dataset.delp, 1); save().then(loadAll); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-renp]'), function (el) {
      el.onclick = function () {
        var p = CUR.pitches[+el.dataset.renp]; var n = prompt('场地名称', p.name); if (!n) return;
        p.name = n; save().then(loadAll);
      };
    });

    /* 概览按钮 */
    var ge = $('#goLive');
    if (ge) ge.onclick = function () { CUR.status = 'ongoing'; save().then(loadAll); };
    var de = document.getElementById('delEv');
    if (de) de.onclick = function () {
      var nm = CUR.name;
      dlg('<h3>删除赛事</h3><div class="hint">会连队伍、场次一起删除，无法恢复。请输入赛事名确认：</div>' +
        '<label class="fld" style="margin-top:10px"><span>输入「' + esc(nm) + '」</span><input id="delConfirm"></label>' +
        '<div class="row" style="justify-content:flex-end;margin-top:10px">' +
        '<button class="btn ghost" data-close>取消</button>' +
        '<button class="btn danger" id="delOk">确认删除</button></div>');
      var okBtn = document.getElementById('delOk');
      okBtn.onclick = function () {
        var typed = document.getElementById('delConfirm').value.trim();
        if (typed !== nm) { toast('名字不一致，没有删除'); return; }
        API.deleteEvent(CUR.id).then(function () { closeDlg(); toast('已删除'); CUR = null; loadAll(); });
      };
    };
    var du = document.getElementById('dupEv');
    if (du) du.onclick = function () {
      delete copy.id; delete copy.published;
      copy.name = CUR.name + ' 副本'; copy.status = 'draft';
      API.createEvent({ name: copy.name, startDate: copy.startDate, endDate: copy.endDate, venue: copy.venue, config: copy.config, pitches: copy.pitches }).then(function (j) {
        if (j && j.ok) { toast('已复制（只复制基本信息与设置）'); loadAll(); }
      });
    };
    var ne = $('#newEv');
    if (ne) ne.onclick = function () { startWizard(); };
  }

  /* ---------- 向导（3 步） ---------- */
  function startWizard() {
    var w = { step: 1, name: '', startDate: '', endDate: '', venue: '', code: '',
      groups: [{ name: '一年级', text: '' }], pitches: [{ name: '1 号场' }] };

    function steps() {
      var names = ['基本信息', '组别与队伍', '场地'];
      return '<div class="wz-steps">' + names.map(function (n, i) {
        var k = i + 1;
        return '<div class="wz-step' + (w.step === k ? ' on' : '') + (w.step > k ? ' done' : '') + '">' +
          '<b>' + k + '</b><span>' + n + '</span></div>';
      }).join('') + '</div>';
    }
    function body() {
      if (w.step === 1) {
        return '<label class="fld"><span>赛事名称</span><input id="w-name" placeholder="如 2026 校内足球赛" value="' + esc(w.name) + '"></label>' +
          '<div class="grid2">' +
          '<label class="fld"><span>开始日期</span><input id="w-s" type="date" value="' + w.startDate + '"></label>' +
          '<label class="fld"><span>结束日期</span><input id="w-e" type="date" value="' + w.endDate + '"></label>' +
          '</div>' +
          '<label class="fld"><span>地点</span><input id="w-venue" placeholder="如 学校操场" value="' + esc(w.venue) + '"></label>' +
          '<label class="fld"><span>访问口令（老师看观众端要输，可留空）</span><input id="w-code" value="' + esc(w.code) + '"></label>';
      }
      if (w.step === 2) {
        return '<div class="hint" style="margin-bottom:10px">先写组名，再在下面一行一个队名。也可以先空着，回头在「队伍」页导入。</div>' +
          w.groups.map(function (g, i) {
            return '<div class="wz-group"><div class="row">' +
              '<input class="wg-name" data-gi="' + i + '" value="' + esc(g.name) + '" style="flex:1">' +
              '<button class="btn sm danger" data-delg="' + i + '">删</button></div>' +
              '<textarea class="wg-text" data-gi="' + i + '" rows="4" placeholder="一1班&#10;一2班&#10;一3班" style="margin-top:6px">' + esc(g.text) + '</textarea></div>';
          }).join('') +
          '<button class="btn sm" id="w-addg">＋ 增加组别</button>';
      }
      return '<div class="hint" style="margin-bottom:10px">有几个场地就加几个；赛程里排时间时按这里选场地。</div>' +
        w.pitches.map(function (p, i) {
          return '<div class="row" style="margin-bottom:8px"><input class="wp" data-pi="' + i + '" value="' + esc(p.name) + '" style="flex:1">' +
            '<button class="btn sm danger" data-delp2="' + i + '">删</button></div>';
        }).join('') + '<button class="btn sm" id="w-addp">＋ 增加场地</button>' +
        '<label class="hint row" style="margin-top:16px;gap:8px"><input type="checkbox" id="w-auto" checked> 创建后自动上线并发布（观众端立即可见）</label>' +
        '<div class="hint" style="margin-top:12px">创建后到「抽签」页点「锁定并生成赛程」，小组赛就出来了。</div>';
    }
    function draw() {
      dlg('<h3>新建赛事</h3>' + steps() +
        '<div class="wz-body">' + body() + '</div>' +
        '<div class="wz-foot">' +
        '<button class="btn ghost" id="w-cancel">取消</button><div class="sp"></div>' +
        (w.step > 1 ? '<button class="btn" id="w-prev">上一步</button>' : '') +
        '<button class="btn primary" id="w-next">' + (w.step < 3 ? '下一步' : '创建赛事') + '</button></div>');
      $('#w-cancel').onclick = closeDlg;
      var pv = $('#w-prev'); if (pv) pv.onclick = function () { collect(); w.step--; draw(); };
      Array.prototype.forEach.call(document.querySelectorAll('.wg-name'), function (el) {
        el.oninput = function () { w.groups[+el.dataset.gi].name = el.value; };
      });
      Array.prototype.forEach.call(document.querySelectorAll('.wg-text'), function (el) {
        el.oninput = function () { w.groups[+el.dataset.gi].text = el.value; };
      });
      Array.prototype.forEach.call(document.querySelectorAll('.wp'), function (el) {
        el.oninput = function () { w.pitches[+el.dataset.pi].name = el.value; };
      });
      Array.prototype.forEach.call(document.querySelectorAll('[data-delg]'), function (el) {
        el.onclick = function () { collect(); w.groups.splice(+el.dataset.delg, 1); if (!w.groups.length) w.groups = [{ name: '一年级', text: '' }]; draw(); };
      });
      Array.prototype.forEach.call(document.querySelectorAll('[data-delp2]'), function (el) {
        el.onclick = function () { collect(); w.pitches.splice(+el.dataset.delp2, 1); if (!w.pitches.length) w.pitches = [{ name: '1 号场' }]; draw(); };
      });
      var ag = $('#w-addg');
      if (ag) ag.onclick = function () { collect(); w.groups.push({ name: '新组别', text: '' }); draw(); };
      var ap = $('#w-addp');
      if (ap) ap.onclick = function () { collect(); w.pitches.push({ name: '新场地' }); draw(); };
      $('#w-next').onclick = function () {
        collect();
        if (w.step === 1 && !w.name.trim()) { toast('先给赛事起个名字'); return; }
        if (w.step < 3) { w.step++; draw(); return; }
        var btn = $('#w-next'); btn.disabled = true; btn.textContent = '创建中…';
        API.createEvent({ name: w.name.trim(), startDate: w.startDate, endDate: w.endDate, venue: w.venue, accessCode: w.code }).then(function (j) {
          if (!j || !j.ok) { toast('创建失败'); btn.disabled = false; btn.textContent = '创建赛事'; return; }
          var eid = j.event.id;
          var rows = [];
          w.groups.forEach(function (g) {
            g.text.split(/\r?\n/).filter(function (l) { return l.trim(); }).forEach(function (l) {
              rows.push({ group: g.name.trim() || '未分组', team: l.trim() });
            });
          });
          var chain = rows.length ? API.importTeams(eid, rows) : Promise.resolve();
          var chain = rows.length ? API.importTeams(eid, rows) : Promise.resolve();
          return chain.then(function () { return API.adminEvent(eid); }).then(function (ev) {
            var cur = norm(ev);
            cur.pitches = w.pitches.filter(function (p) { return p.name.trim(); })
              .map(function (p, i) { return { id: 'p' + (i + 1), name: p.name.trim(), order: i + 1 }; });
            return API.saveEvent(cur);
          }).then(function () {
            var autoEl = document.getElementById('w-auto');
            if (autoEl ? autoEl.checked : true) {
              return API.adminEvent(eid).then(function (ev2) {
                return API.saveEvent(Object.assign({}, norm(ev2), { status: 'ongoing' }))
                  .then(function () { return API.publish(eid); });
              });
            }
          }).then(function () {
            closeDlg(); toast('赛事已创建');
            return switchEvent(eid).then(function () { return loadAll(); });
          });
        });
      };
      function collect() {
        if ($('#w-name')) {
          w.name = $('#w-name').value;
          w.startDate = $('#w-s').value; w.endDate = $('#w-e').value;
          w.venue = $('#w-venue').value; w.code = $('#w-code').value;
        }
      }
    }
    draw();
  }
  /* ---------- 其它 ---------- */
  var ctrl = false;
  $('#pwd').onkeydown = function (e) { if (e.key === 'Enter') doLogin(); };
  $('#loginBtn').onclick = doLogin;
  function doLogin() {
    var pw = $('#pwd').value.trim();
    if (!pw) { $('#loginTip').textContent = '请输入密码'; return; }
    API.login(pw).then(function (j) {
      if (j && j.ok) { $('#loginMask').style.display = 'none'; loadAll(); }
      else $('#loginTip').textContent = '密码不对';
    });
  }
  API.adminList().then(function (j) {
    if (j && j.admin) { $('#loginMask').style.display = 'none'; loadAll(); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.goBtn');
    if (!b) return;
    var row = b.closest('.mt');
    if (row) openGoals(row.dataset.fid);
  });

  function openGoals(fid) {
    var f = (CUR.fixtures || []).filter(function (x) { return x.id === fid; })[0];
    if (!f) return;
    /* 把该行当前填的比分先收进 CUR（修复：进球保存走整包，会把手输比分冲掉） */
    function harvestThisRow() {
      var row = app.querySelector('.mt[data-fid="' + fid + '"]');
      if (!row) return;
      var hs = row.querySelector('.hs'), as = row.querySelector('.as');
      if (!hs || !as) return;
      f.homeScore = hs.value === '' ? null : +hs.value;
      f.awayScore = as.value === '' ? null : +as.value;
      var kt = row.querySelector('.kt'), pt = row.querySelector('.pt');
      f.kickoff = kt && kt.value ? (kt.value.length === 16 ? kt.value + ':00+08:00' : kt.value) : f.kickoff;
      if (pt && pt.value) f.pitchId = pt.value;
      var finEl = row.querySelector('.cb-fin'), ppEl = row.querySelector('.cb-pp');
      f.status = (finEl && finEl.checked) ? 'finished' : ((ppEl && ppEl.checked) ? 'postponed' : (f.status === 'finished' ? 'finished' : f.status || 'scheduled'));
    }
    /* 按进球记录自动识别比分：回填到行输入框，只增不减 */
    function syncRowScore() {
      var row = app.querySelector('.mt[data-fid="' + fid + '"]');
      if (!row) return;
      var th = 0, ta = 0;
      (f.goals || []).forEach(function (g) { if (g.side === 'home') th++; else ta++; });
      var hsEl = row.querySelector('.hs'), asEl = row.querySelector('.as');
      if (!hsEl || !asEl) return;
      var hv = hsEl.value === '' ? 0 : (+hsEl.value || 0);
      var av = asEl.value === '' ? 0 : (+asEl.value || 0);
      if (th > hv) hsEl.value = th;
      if (ta > av) asEl.value = ta;
    }
    function draw() {
      var gs = (f.goals || []).slice().sort(function (a, b) { return (a.min || 0) - (b.min || 0); });
      dlg('<h3>进球记录</h3>' +
        '<div class="hint" style="margin-bottom:8px">' + esc(teamName(f.homeTeamId)) + ' vs ' + esc(teamName(f.awayTeamId)) +
        ' · 选「得分一方」+ 填球员姓名；乌龙球选得分方、填对方球员并勾「乌龙」。比分随进球自动增加（只增不减，可手动改）。</div>' +
        '<div class="row" style="gap:6px">' +
        '<select id="gSide"><option value="home">主队</option><option value="away">客队</option></select>' +
        '<input id="gNo" placeholder="号码" style="width:64px">' +
        '<input id="gName" placeholder="球员姓名" style="flex:1;min-width:110px">' +
        '<input id="gMin" type="number" placeholder="分钟" style="width:72px">' +
        '<label class="hint" style="display:flex;gap:4px;align-items:center;white-space:nowrap"><input type="checkbox" id="gOg">乌龙</label>' +
        '<button class="btn sm primary" id="gAdd">添加</button></div>' +
        '<div style="margin-top:10px">' + (gs.length ? gs.map(function (g, i) {
          return '<div class="lrow"><span class="tag gray">' + (g.side === 'home' ? '主' : '客') + '</span>' +
            '<span>' + esc(g.no || '') + ' ' + esc(g.player || '') + (g.og ? ' <span class="tag warn">乌龙</span>' : '') + '</span><div class="sp"></div>' +
            '<span class="hint">' + (g.min != null ? g.min + "'" : '') + '</span>' +
            '<button class="btn sm danger" data-delgoal="' + i + '">删</button></div>';
        }).join('') : '<div class="hint">还没录入进球</div>') + '</div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:12px">' +
        '<button class="btn ghost" data-close>关闭</button>' +
        '<button class="btn primary" id="gSave">保存</button></div>');
      document.getElementById('gAdd').onclick = function () {
        var nm = document.getElementById('gName').value.trim();
        if (!nm) { toast('填球员姓名'); return; }
        f.goals = f.goals || [];
        var mv = document.getElementById('gMin').value;
        var ogEl = document.getElementById('gOg');
        var og = ogEl && ogEl.checked ? 1 : null;
        f.goals.push({ side: document.getElementById('gSide').value, no: document.getElementById('gNo').value.trim(), player: nm, min: mv === '' ? null : +mv, og: og });
        syncRowScore();
        draw();
      };
      Array.prototype.forEach.call(document.querySelectorAll('[data-delgoal]'), function (el) {
        el.onclick = function () { f.goals.splice(+el.dataset.delgoal, 1); syncRowScore(); draw(); };
      });
      document.getElementById('gSave').onclick = function () {
        harvestThisRow();
        harvestRows();
        save().then(function () { closeDlg(); toast('进球已保存'); loadAll(); }).catch(function (e) { toast(e.message); });
      };
    }
    draw();
  }
  document.addEventListener('click', function (e) {
    var s1 = e.target.closest && e.target.closest('#swStart');
    if (s1) {
      var rd = +(CUR.config.sched && CUR.config.sched.swissRounds) || 4;
      API.swissStart(CUR.id, (CUR.groups[groupIdx()] || {}).id || '', rd).then(function (j) {
        if (j && j.ok) { toast('已生成第1轮 ' + j.created + ' 场'); loadAll(); } else toast((j && j.error) || '失败');
      });
      return;
    }
    var s2 = e.target.closest && e.target.closest('#swNext');
    if (s2) {
      API.swissNext(CUR.id, CUR.groups[groupIdx()].id).then(function (j) {
        if (j && j.ok) { toast('已生成第 ' + j.round + ' 轮 ' + j.created + ' 场'); loadAll(); } else toast((j && j.error) || '失败');
      });
    }
  });  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.classList) return;
    var row = t.closest && t.closest('.mt');
    if (!row) return;
    if (t.classList.contains('cb-fin') && t.checked) { var p1 = row.querySelector('.cb-pp'); if (p1) p1.checked = false; }
    if (t.classList.contains('cb-pp') && t.checked) {
      var p2 = row.querySelector('.cb-fin'); if (p2) p2.checked = false;
      toast('已标延期：这场不计积分，观众端显示「延期」');
    }
  });

  function fillRank() {
    var box = document.getElementById('rankBox');
    if (!box) return;
    API.standings(CUR.id).then(function (j) {
      if (!j || !j.ok) { box.innerHTML = '<div class="hint">积分榜读取失败</div>'; return; }
      var g = CUR.groups[groupIdx()];
      if (!g) { box.innerHTML = '<div class="hint">还没有年龄组</div>'; return; }
      var data = (j.standings || {})[g.id];
      if (!data) { box.innerHTML = '<div class="hint">该组暂无数据</div>'; return; }
      var html = '';
      data.groups.forEach(function (sec) {
        if (!sec.rows.length) return;
        html += '<div class="hint" style="margin:8px 0 4px">' + (sec.key ? sec.key + ' 组' : '全部') + '</div>';
        html += '<div style="display:grid;grid-template-columns:1fr 40px 40px 40px 40px;gap:4px;font-size:12.5px;padding:4px 0;opacity:.7">' +
          '<span>队伍</span><span>场</span><span>净</span><span>进</span><span>分</span></div>';
        sec.rows.forEach(function (r) {
          html += '<div style="display:grid;grid-template-columns:1fr 40px 40px 40px 40px;gap:4px;font-size:13px;padding:5px 0;border-bottom:1px dashed var(--line)">' +
            '<span>' + esc(r.team.name) + '</span><span>' + r.p + '</span><span>' + r.gd + '</span><span>' + r.gf + '</span>' +
            '<span style="color:var(--cyan);font-weight:700">' + r.pts + '</span></div>';
        });
      });
      box.innerHTML = html || '<div class="hint">还没有比赛数据</div>';
    });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('#koPrev');
    if (!el) return;
    var g = CUR.groups[groupIdx()];
    API.koPreview(CUR.id, g.id, g.advance || 2).then(function (j) {
      var box = document.getElementById('koPrevBox');
      if (!box) return;
      if (!j || !j.ok) { box.innerHTML = '<div class="hint">预览失败</div>'; return; }
      if (!j.pairs.length) { box.innerHTML = '<div class="hint">出线队不足，先把小组赛打完</div>'; return; }
      box.innerHTML = '<div class="hint" style="margin:10px 0 4px">预览（共 ' + j.teams + ' 支）：</div>' +
        j.pairs.map(function (p) {
          return '<div class="lrow"><span>' + esc(p[0].name) + '</span><div class="sp"></div>' +
            '<span class="hint">vs</span><div class="sp"></div><span>' + esc(p[1].name) + '</span></div>';
        }).join('');
    });
  });

  document.addEventListener('change', function (e) {
    if (!e.target || e.target.id !== 'koSeed') return;
    CUR.config.koRules = CUR.config.koRules || {};
    CUR.config.koRules.mode = e.target.value;
    save().then(function () { render(); }).catch(function (err) { toast(err.message); });
  });

  function fillKoProgress() {
    var el = document.getElementById('koProg');
    if (!el) return;
    var ko = (CUR.config && CUR.config.koRules) || {};
    if ((ko.mode || 'rank') !== 'draw') return;
    API.koBoard(CUR.id).then(function (j) {
      var b = (j && j.board) || {};
      var taken = Object.keys(b.placed || {}).length;
      var need = b.size || 0;
      el.textContent = '已抽 ' + taken + '/' + (need || '?') + ((need && taken >= need) ? '（可应用）' : '');
    });
  }

})();
