/* 现场录分 live.js —— 手机速录：列表 → 大按钮比分盘 → 保存并下一场 */
(function () {
  'use strict';
  var ev = null;            /* 当前赛事（管理员完整视图） */
  var pick = null;          /* 当前正在录的 fixture */
  var hs = 0, as = 0;       /* 比分盘上的数 */
  var goals = [];           /* 本次新增进球 [{side,no,player,og}]（no=序号，后端生成） */
  var orig = null;          /* 打开时的原始状态快照 */
  var gi = -1;              /* 组过滤，-1 = 全部组 */

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  var toastT = null;
  function toast(m) {
    var t = $('toast'); t.textContent = m; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }
  function teamName(id) {
    var out = { name: '—', gid: '' };
    (ev.groups || []).forEach(function (g) {
      (g.teams || []).forEach(function (t) { if (t.id === id) { out.name = t.name; out.gid = g.id; } });
    });
    return out;
  }
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  function stageTxt(f) {
    if (f.stage === 'ko') return '淘汰赛';
    if (f.stage === 'swiss') return '瑞士轮';
    return '小组赛' + (f.subGroupId ? ' ' + f.subGroupId : '') + ' 第' + (f.round || 1) + '轮';
  }
  function fieldInfo(name) {
    var n = name || '';
    if (/新场地\s*1|场地①|1号场/.test(n)) return { t: '场地①', loc: /靠水池|水池/.test(n) ? '靠水池' : '', cls: 'f1' };
    if (/新场地\s*2|场地②|2号场/.test(n)) return { t: '场地②', loc: /靠马路|马路/.test(n) ? '靠马路' : '', cls: 'f2' };
    return { t: n || '场地待定', loc: '', cls: '' };
  }
  function fmtDate(kick) {
    var s = String(kick || '');
    if (s.length < 10) return '待定';
    var p = s.slice(0, 10).split('-');
    var dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return (+p[1]) + '月' + (+p[2]) + '日 周' + WD[dt.getDay()];
  }

  /* ---------- 登录 ---------- */
  $('loginForm').onsubmit = function (e) {
    e.preventDefault();
    API.login($('pwd').value).then(function (j) {
      if (!j.ok) { toast('密码不对'); return; }
      $('loginMask').classList.remove('on');
      load();
    });
  };

  /* ---------- 数据 ---------- */
  function load() {
    API.adminList().then(function (j) {
      var list = (j && j.events) || [];
      if (!list.length) { $('list').innerHTML = '<div class="empty">还没有赛事，先到工作台创建</div>'; return; }
      /* 优先「进行中且场次多」的赛事，逐个试到找到有已排时间场次的为止 */
      var cands = list.filter(function (e) { return e.status !== 'draft'; });
      if (!cands.length) cands = list;
      cands.sort(function (a, b) {
        return ((b.status === 'ongoing' ? 10000 : 0) + (b.fixtures || 0)) - ((a.status === 'ongoing' ? 10000 : 0) + (a.fixtures || 0));
      });
      var idx = 0;
      (function tryNext() {
        if (idx >= cands.length) { $('list').innerHTML = '<div class="empty">所有赛事都没有已排时间的比赛<br><span style="font-size:12px">先到工作台「一键排时间」</span></div>'; return; }
        var c0 = cands[idx++];
        API.adminEvent(c0.id).then(function (e2) {
          ev = e2;
          if (!allFx().length) { tryNext(); return; }
          renderList();
        });
      })();
    });
  }

  /* ---------- 列表 ---------- */
  function allFx() {
    var out = (ev.fixtures || []).filter(function (f) { return f.kickoff; });
    if (gi >= 0 && ev.groups[gi]) {
      var g = ev.groups[gi];
      out = out.filter(function (f) { return f.groupId === g.id; });
    }
    out.sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
    return out;
  }
  function renderList() {
    var fx = allFx();
    $('bGrp').textContent = gi < 0 ? '全部组' : (ev.groups[gi] || {}).name || '全部组';
    if (!fx.length) { $('list').innerHTML = '<div class="empty">这个组没有已排时间的比赛</div>'; return; }
    var h = '';
    fx.forEach(function (f) {
      var hn = teamName(f.homeTeamId).name, an = teamName(f.awayTeamId).name;
      var done = f.status === 'finished';
      var sc = (f.homeScore == null && f.awayScore == null) ? '—' : (f.homeScore + (f.extraHome || 0)) + ':' + (f.awayScore + (f.extraAway || 0));
      var pn = '';
      (ev.pitches || []).forEach(function (p) { if (p.id === f.pitchId) pn = p.name; });
      var fi = fieldInfo(pn);
      var stTag = done ? '<span class="ltag st-done">完赛</span>'
        : (f.status === 'postponed' ? '<span class="ltag st-pp">延期</span>' : '');
      var meta = '<div class="mrow">' +
        '<span class="ltag dt">' + esc(fmtDate(f.kickoff)) + ' ' + esc(String(f.kickoff).slice(11, 16)) + '</span>' +
        '<span class="ltag">' + esc(stageTxt(f)) + '</span>' +
        (pn ? '<span class="ltag ' + fi.cls + '">' + esc(fi.t) + (fi.loc ? '·' + fi.loc : '') + '</span>' : '') +
        stTag + '</div>';
      h += '<div class="fx' + (done ? ' done' : '') + '" data-id="' + esc(f.id) + '">' +
        '<div class="who"><div class="t">' + esc(hn) + ' vs ' + esc(an) + '</div>' +
        meta + '</div>' +
        '<div class="sc">' + sc + '</div>' +
        (f.stage !== 'ko' && f.stage !== 'swiss'
          ? '<button class="go' + (done ? ' fin' : '') + '" data-open="' + esc(f.id) + '">' + (done ? '✓ 已录' : '录分') + '</button>'
          : '<a class="go" href="admin3.html" target="_blank" title="淘汰赛要录加时/点球，去工作台详录">详录↗</a>') + '</div>';
    });
    $('list').innerHTML = h;
    Array.prototype.forEach.call($('list').querySelectorAll('[data-open]'), function (btn) {
      btn.onclick = function () { openBoard(btn.getAttribute('data-open')); };
    });
  }

  /* ---------- 比分盘 ---------- */
  function openBoard(fid) {
    pick = null;
    (ev.fixtures || []).forEach(function (f) { if (f.id === fid) pick = f; });
    if (!pick) return;
    orig = { status: pick.status, homeScore: pick.homeScore, awayScore: pick.awayScore, goals: JSON.parse(JSON.stringify(pick.goals || [])) };
    hs = pick.homeScore == null ? 0 : pick.homeScore;
    as = pick.awayScore == null ? 0 : pick.awayScore;
    goals = [];
    $('bH').textContent = teamName(pick.homeTeamId).name;
    $('bA').textContent = teamName(pick.awayTeamId).name;
    $('vH').textContent = hs; $('vA').textContent = as;
    $('bSt').value = pick.status === 'postponed' ? 'postponed' : (pick.status === 'finished' ? 'finished' : 'scheduled');
    $('gList').innerHTML = '';
    $('gName').value = '';
    $('board').classList.add('on');
  }
  function closeBoard() { $('board').classList.remove('on'); pick = null; }
  function showV() { $('vH').textContent = hs; $('vA').textContent = as; }
  function addGoal(side) {
    hs += side === 'h' ? 1 : 0; as += side === 'a' ? 1 : 0;
    showV();
    goals.push({ side: side, player: $('gName').value.trim(), og: false });
    var nm = $('gName').value.trim();
    $('gList').insertAdjacentHTML('beforeend',
      '<div class="gitem">' + (side === 'h' ? '🔵 主队' : '🟠 客队') + ' ' + (nm ? esc(nm) : '') +
      '<button class="del" data-g="' + (goals.length - 1) + '">删除</button></div>');
    $('gName').value = '';
    Array.prototype.forEach.call($('gList').querySelectorAll('[data-g]'), function (b2) {
      b2.onclick = function () {
        var i = +b2.getAttribute('data-g');
        var g = goals[i];
        if (g) { if (g.side === 'h') hs = Math.max(0, hs - 1); else as = Math.max(0, as - 1); showV(); }
        goals.splice(i, 1);
        b2.parentNode.remove();
      };
    });
  }
  $('bH1').onclick = function () { hs++; showV(); };
  $('bA1').onclick = function () { as++; showV(); };
  $('bHU').onclick = function () { hs = Math.max(0, hs - 1); showV(); };
  $('bAU').onclick = function () { as = Math.max(0, as - 1); showV(); };
  $('gAddH').onclick = function () { addGoal('h'); };
  $('gAddA').onclick = function () { addGoal('a'); };
  $('bBack').onclick = closeBoard;
  $('bSkip').onclick = closeBoard;

  /* ---------- 保存并下一场 ---------- */
  $('bSave').onclick = function () {
    if (!pick) return;
    var st = $('bSt').value;
    var payload = { status: st, homeScore: hs, awayScore: as, noScore: false, goals: (pick.goals || []).concat(goals) };
    if (st !== 'finished') { payload.homeScore = null; payload.awayScore = null; payload.goals = orig ? orig.goals : (pick.goals || []); }
    API.score(ev.id, pick.id, payload).then(function (j) {
      if (!j.ok) { toast((j && j.error) || '保存失败'); return; }
      toast('已保存');
      var savedId = pick.id;
      return API.adminEvent(ev.id).then(function (e2) { ev = e2; return savedId; });
    }).then(function (savedId) {
      closeBoard();
      renderList();
      /* 自动跳到下一条未完赛（排除刚录完的这场） */
      var next = allFx().filter(function (f) { return f.status !== 'finished' && f.id !== savedId; })[0];
      if (next) openBoard(next.id);
    });
  };

  /* ---------- 组过滤 + 退出 ---------- */
  $('bGrp').onclick = function () {
    if (!ev || !(ev.groups || []).length) return;
    gi = gi + 1 >= ev.groups.length ? -1 : gi + 1;
    renderList();
  };
  $('bOut').onclick = function () { location.href = 'admin3.html'; };

  /* 未登录时 load() 由登录成功后调用；已登录（返回赛事列表成功）则直接进 */
  API.adminList().then(function (j) {
    if (j && j.events) { $('loginMask').classList.remove('on'); load(); }
  });
})();
