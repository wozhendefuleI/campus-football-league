/* 观众端原型 v3：积分榜 / 赛程 / 射手榜 / 球队 */
(function () {
  var EVENTS = [];

  var state = { evId: null, tab: 'table', gid: null, sgid: '', scope: 'group', schedView: 'time' };
  var WD = ['日', '一', '二', '三', '四', '五', '六'];

  var $ = function (s) { return document.querySelector(s); };
  var app = $('#app');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var tt;
  function toast(m) {
    var t = $('#toast'); t.textContent = m; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('on'); }, 1900);
  }
  function pad(n) { return ('0' + n).slice(-2); }
  function getEv(id) { return EVENTS.filter(function (e) { return e.id === id; })[0]; }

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
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  /* 节次：按学校作息 8:20/9:30/10:25/11:20/15:00/15:50/16:35 */
  var PERIOD_CLOCK = { '08:20': 1, '09:30': 2, '10:25': 3, '11:20': 4, '15:00': 5, '15:50': 6, '16:35': 7 };
  function periodOf(clock) { return PERIOD_CLOCK[clock] || null; }
  function periodTxt(iso) {
    var per = periodOf(fmtClock(iso));
    return per ? '第' + per + '节' : '';
  }
  function fieldInfo(name) {
    var n = name || '';
    if (/新场地\s*1|场地①|1号场/.test(n)) return { t: '场地①', loc: /靠水池|水池/.test(n) ? '靠水池' : '', cls: 'f1' };
    if (/新场地\s*2|场地②|2号场/.test(n)) return { t: '场地②', loc: /靠马路|马路/.test(n) ? '靠马路' : '', cls: 'f2' };
    return { t: n, loc: '', cls: 'fx' };
  }
  function stageName(ev, f) {
    var s = (ev.config.stages || []).filter(function (x) { return x.id === (f.stage || 'group'); })[0];
    return s ? s.name : (f.stage || '小组赛');
  }

  /* ---------------- 路由 ---------------- */
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var p = h.split('/').filter(Boolean);
    if (!p.length) return { view: 'list' };
    if (p[0] === 'e') {
      state.evId = p[1];
      var ev = getEv(state.evId);
      if (!ev) return { view: 'list' };
      if (!state.gid || !ev.groups.some(function (g) { return g.id === state.gid; })) {
        state.gid = ev.groups[0].id; state.sgid = '';
      }
      return { view: 'event' };
    }
    return { view: 'list' };
  }
  function gateOk(ev) {
    if (!ev.accessCode) return true;
    return localStorage.getItem('acc_' + ev.id) === '1';
  }
  function render() {
    var r = parseHash();
    if (r.view === 'list') {
      $('#btnBack').style.display = 'none';
      $('#btnRules').style.display = 'none';
      renderList(); return;
    }
    var ev = getEv(state.evId);
    if (ev && ev.__locked) { showGate(ev); return; }
    if (!gateOk(ev)) { showGate(ev); return; }
    hideGate();
    $('#btnBack').style.display = '';
    $('#btnRules').style.display = ev.config.rulesText ? '' : 'none';
    renderEvent(ev);
  }

  /* ---------------- 列表 ---------------- */
  function renderList() {
    $('#evName').textContent = '赛事中心';
    $('#evMeta').textContent = '选择一届赛事查看积分榜、赛程、射手榜';
    $('#footText').textContent = '';
    var list = EVENTS.filter(function (e) { return e.status !== 'draft'; });
    var html = '<div class="ev-grid">';
    list.forEach(function (ev) {
      var st = ev.status === 'finished' ? '<span class="badge done">已结束</span>' : '<span class="badge live">进行中</span>';
      var n = ev.fixtures.filter(function (f) { return f.status === 'finished'; }).length;
      html += '<div class="ev-card" data-id="' + ev.id + '"><div class="st">' + st + '</div>' +
        '<h3>' + esc(ev.name) + '</h3>' +
        '<div class="m"><span>' + esc(ev.startDate) + ' ~ ' + esc(ev.endDate) + '</span>' +
        '<span>' + esc(ev.venue) + '</span><span>' + ev.groups.length + ' 个组别</span>' +
        '<span>' + ev.fixtures.length + ' 场比赛</span><span>已完赛 ' + n + '</span></div></div>';
    });
    html += '</div>';
    if (!list.length) html = '<div class="empty">暂无对外发布的赛事</div>';
    app.innerHTML = html;
    Array.prototype.forEach.call(app.querySelectorAll('.ev-card'), function (c) {
      c.onclick = function () { location.hash = '#/e/' + c.dataset.id; };
    });
  }

  /* ---------------- 赛事 ---------------- */
  function renderEvent(ev) {
    $('#evName').textContent = ev.name;
    $('#evMeta').textContent = ev.startDate + ' ~ ' + ev.endDate + ' · ' + ev.venue;
    $('#footText').textContent = ev.config.labels.footer || '';
    var nb = document.getElementById('noticeBar');
    if (nb) {
      var txt = (ev.config && ev.config.notice || '').trim();
      nb.textContent = txt ? '📢 ' + txt : '';
      nb.style.display = txt ? '' : 'none';
    }
    $('#updTime').textContent = nowStr();
    applyTheme(ev.config.theme);
    if (ev.config.labels.watermark) $('#shotMark').textContent = ev.config.labels.watermark;
    scheduleRefresh(ev);

    if (!ev.groups.length) {
      app.innerHTML = '<div class="panel"><div class="empty" style="padding:40px 0">该赛事还没有年龄组</div></div>';
      return;
    }
    var g = ev.groups.filter(function (x) { return x.id === state.gid; })[0] || ev.groups[0];
    var html = '<div class="chips no-shot">';
    ev.groups.forEach(function (gg) {
      html += '<div class="chip' + (gg.id === state.gid ? ' on' : '') + '" data-g="' + gg.id + '">' + esc(gg.name) + '</div>';
    });
    html += '</div>';

    var hasKo = (ev.fixtures || []).some(function (f) { return f.stage === 'ko' && (!f.groupId || f.groupId === g.id); });
    var gfxAll = (ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var stageAllDone = gfxAll.length > 0 && gfxAll.every(function (f) { return f.status === 'finished'; });
    if (state.lastGid !== state.gid) { state.userTab = false; state.lastGid = state.gid; }
    if (!state.userTab && stageAllDone && hasKo && state.tab !== 'ko') state.tab = 'ko';
    html += '<div class="tabs no-shot">' +
      tabBtn('table', '积分榜') + tabBtn('sched', '小组赛') +
      (hasKo ? tabBtn('ko', '淘汰赛') : '') +
      tabBtn('scorers', '射手榜') + tabBtn('teams', '球队') + '</div>';

    if (state.tab === 'table') html += renderStandings(ev, g);
    else if (state.tab === 'sched') html += renderSchedule(ev, g);
    else if (state.tab === 'ko') html += renderKo(ev, g);
    else if (state.tab === 'scorers') html += renderScorers(ev, g);
    else html += renderTeams(ev, g);

    app.innerHTML = html;
    bind(ev);
  }
  function tabBtn(k, label) {
    return '<button data-tab="' + k + '" class="' + (state.tab === k ? 'on' : '') + '">' + label + '</button>';
  }

  /* 淘汰赛视图：按轮次树状展示 + 季军赛 */
  function renderKo(ev, g) {
    var ko = (ev.fixtures || []).filter(function (f) {
      return f.stage === 'ko' && (!f.groupId || f.groupId === g.id);
    }).sort(function (a, b) { return (a.round - b.round) || (a.seq - b.seq); });
    if (!ko.length) return '<div class="panel"><div class="empty">该组还没有淘汰赛</div></div>';
    var isDouble = ko.some(function (f) { return f.bracket; });
    if (isDouble) {
      function segTitle(br, r) {
        var maxR = ko.filter(function (f) { return f.bracket === br; }).reduce(function (m, f) { return Math.max(m, f.round); }, 0);
        if (br === 'wb') return r === maxR ? '胜者组决赛' : '胜者组 · 第 ' + r + ' 轮';
        if (br === 'lb') return r === maxR ? '败者组决赛' : '败者组 · 第 ' + r + ' 轮';
        return ko.some(function (f) { return f.bracket === 'gf' && f.round > 1; }) && r > 1 ? '总决赛加赛' : '总决赛';
      }
      var h2 = podiumHtml(ev, g, ko, false, true);
      ['gf', 'wb', 'lb'].forEach(function (br) {
        var rs = [];
        ko.filter(function (f) { return f.bracket === br; }).forEach(function (f) { if (rs.indexOf(f.round) < 0) rs.push(f.round); });
        rs.sort(function (x, y) { return y - x; });
        rs.forEach(function (r2) {
          var ttl = segTitle(br, r2);
          var arr = ko.filter(function (f) { return f.bracket === br && f.round === r2; });
          h2 += '<div class="panel"><div class="panel-h"><h2>' + esc(ttl) + '</h2><div class="sp"></div><span class="hint">' + arr.length + ' 场</span></div>';
          arr.forEach(function (f) { h2 += matchCard(ev, f); });
          h2 += '</div>';
        });
      });
      return h2;
    }
    var rounds = [];
    ko.forEach(function (f) { if (!f.third && rounds.indexOf(f.round) < 0) rounds.push(f.round); });
    rounds.sort(function (a, b) { return a - b; });
    var total = rounds.length ? rounds[rounds.length - 1] : 1;
    function name(r) {
      var left = total - r;
      if (left === 0) return '决赛';
      if (left === 1) return '半决赛';
      if (left === 2) return '8 强赛';
      if (left === 3) return '16 强赛';
      return '第 ' + r + ' 轮';
    }
    var single = ko.length === 3 && rounds.length === 3 && ko.every(function (f) { return !f.third; });
    var html = podiumHtml(ev, g, ko, single);
    html += '<div class="panel"><div class="panel-h"><h2>' + esc(g.name) + ' 淘汰赛</h2>' +
      '<div class="sp"></div><span class="hint">' + ko.length + ' 场</span></div>';
    if (single) {
      html += '<div class="hint" style="padding:0 16px 8px">3 队出线：决赛单循环，按积分定名次</div>';
      ko.forEach(function (f) { html += matchCard(ev, f); });
    } else {
      rounds.forEach(function (r) {
        var list = ko.filter(function (f) { return f.round === r && !f.third; });
        if (!list.length) return;
        html += '<div class="round-h">' + name(r) + '<span class="hint">· ' + list.length + ' 场</span></div>';
        list.forEach(function (f) { html += matchCard(ev, f); });
      });
    }
    var third = ko.filter(function (f) { return f.third; });
    if (third.length) {
      html += '<div class="round-h">季军赛<span class="hint">· 半决赛负方</span></div>';
      third.forEach(function (f) { html += matchCard(ev, f); });
    }
    html += '</div>';
    return html;
  }

  /* 积分榜 */
  function renderStandings(ev, g) {
    var gfx = (ev.fixtures || []).filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var koExists = (ev.fixtures || []).some(function (f) { return f.stage === 'ko' && (!f.groupId || f.groupId === g.id); });
    var stageDone = gfx.length > 0 && gfx.every(function (f) { return f.status === 'finished'; });
    var banner = (stageDone && koExists) ? '<div class="panel"><div class="cb"><div class="hint">小组赛已结束，晋级队伍与对阵请点上方「淘汰赛」查看。</div></div></div>' : '';
    var folded = stageDone && koExists;
    var sg = state.sgid;
    var rows = (ev.standings && ev.standings[g.id])
      ? (sg ? (ev.standings[g.id].bySub[sg] || []) : ev.standings[g.id].all)
      : MOCK.standings(ev, g.id, sg);
    var c = ev.config.columns;
    var html = banner + (folded ? '<details class="fold"><summary>积分榜已收起 — 点开查看</summary>' : '') + '<div class="panel">';
    html += '<div class="panel-h"><h2>' + esc(g.name) + (sg ? ' · ' + esc(sg) + ' 组' : '') + ' 积分榜</h2><div class="sp"></div>';
    html += '<div class="chips no-shot" style="padding:0">' +
      '<div class="chip' + (!sg ? ' on' : '') + '" data-sg="">全部</div>';
    g.subGroups.forEach(function (s) {
      html += '<div class="chip' + (sg === s.id ? ' on' : '') + '" data-sg="' + s.id + '">' + esc(s.name) + '</div>';
    });
    html += '</div></div>';

    html += '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
      '<th style="text-align:left;padding-left:8px">名次 / 队伍</th><th>场次</th>' +
      (c.win ? '<th>胜</th>' : '') + (c.draw ? '<th>平</th>' : '') + (c.loss ? '<th>负</th>' : '') +
      (c.gf ? '<th class="opt">进</th>' : '') + (c.ga ? '<th class="opt">失</th>' : '') +
      (c.gd ? '<th>净</th>' : '') + '<th>积分</th></tr></thead><tbody>';

    if (!rows.length) html += '<tr><td colspan="9" class="empty">暂无数据</td></tr>';
    var adv = (g.advance || 0);
    rows.forEach(function (r, ri) {
      if (ev.config.show && ev.config.show.tieRank === 0) r.rank = ri + 1;
      var cls = r.rank === 1 ? 'top1' : r.rank === 2 ? 'top2' : r.rank === 3 ? 'top3' : '';
      var qualified = adv > 0 && sg && r.p > 0 && r.rank <= adv;
      html += '<tr class="' + cls + (qualified ? ' qualified' : '') + '">' +
        '<td class="team-cell"><span class="rank">' + (r.p === 0 ? '—' : r.rank) + '</span> ' +
        (r.team.slot ? '<span class="slot-tag">' + esc(r.team.slot) + '</span> ' : '') +
        '<span class="dot" style="background:' + r.team.color + '"></span> ' +
        '<span class="tname">' + esc(r.team.name) + '</span>' +
        (r.ab ? '<span class="warn-dot" title="有弃权场次">⚠</span>' : '') +
        (qualified ? '<span class="adv-tag">出线</span>' : '') + '</td>' +
        '<td class="num">' + r.p + '</td>' +
        (c.win ? '<td class="num">' + r.w + '</td>' : '') +
        (c.draw ? '<td class="num">' + r.d + '</td>' : '') +
        (c.loss ? '<td class="num">' + r.l + '</td>' : '') +
        (c.gf ? '<td class="num opt">' + r.gf + '</td>' : '') +
        (c.ga ? '<td class="num opt">' + r.ga + '</td>' : '') +
        (c.gd ? '<td class="num">' + (r.gd > 0 ? '+' : '') + r.gd + '</td>' : '') +
        '<td class="num pt">' + r.pts + '</td></tr>';
    });
    html += '</tbody></table></div>';
    html += '<div class="hint" style="margin-top:10px">同分依次比：相互战绩 → 净胜球 → 进球数 → 胜场；⚠ 表示有弃权场次（按 0:3 计入）</div></div>';
    if (folded) html += '</details>';
    return html;
  }

  /* 淘汰赛胜负判定（与后端口径一致：点球优先，加时永远计入） */
  function koWinner(f) {
    if (!f || f.status !== 'finished') return null;
    if (f.abandoned) return f.abandoned === 'home' ? 'away' : 'home';
    if (f.penHome != null && f.penAway != null && f.penHome !== f.penAway) {
      return f.penHome > f.penAway ? 'home' : 'away';
    }
    var hs = (f.homeScore == null ? 0 : f.homeScore) + (f.extraHome == null ? 0 : f.extraHome);
    var as = (f.awayScore == null ? 0 : f.awayScore) + (f.extraAway == null ? 0 : f.extraAway);
    if (hs > as) return 'home';
    if (hs < as) return 'away';
    return null;
  }

  /* 决赛打完 → 冠亚季军领奖台 */
  function podiumHtml(ev, g, ko, single, dbl) {
    if (dbl) {
      var gfAll = ko.filter(function (f) { return f.bracket === 'gf'; }).sort(function (a, b) { return b.round - a.round; });
      var gfF = gfAll[0];
      if (!gfF || gfF.status !== 'finished') return '';
      var wf = koWinner(gfF);
      if (!wf) return '';
      var nm2 = {};
      (g.teams || []).forEach(function (t) { nm2[t.id] = t; });
      function row2(emoji, tid, label) {
        var tt = nm2[tid];
        return '<div class="pod-row"><span class="pod-emoji">' + emoji + '</span>' +
          '<span class="pod-name"><span class="dot" style="background:' + (tt ? tt.color : '#888') + '"></span>' + esc(tt ? tt.name : '—') + '</span>' +
          '<span class="pod-label">' + label + '</span></div>';
      }
      var rows2 = row2('🥇', wf === 'home' ? gfF.homeTeamId : gfF.awayTeamId, '冠军') +
        row2('🥈', wf === 'home' ? gfF.awayTeamId : gfF.homeTeamId, '亚军');
      var lbAll = ko.filter(function (f) { return f.bracket === 'lb'; }).sort(function (a, b) { return b.round - a.round; });
      var lbF = lbAll[0];
      if (lbF && lbF.status === 'finished') {
        var w3 = koWinner(lbF);
        if (w3) rows2 += row2('🥉', w3 === 'home' ? lbF.awayTeamId : lbF.homeTeamId, '季军');
      }
      return '<div class="panel podium"><div class="panel-h"><h2>🏆 最终名次</h2></div>' + rows2 + '</div>';
    }
    var nm = {};
    (g.teams || []).forEach(function (t) { nm[t.id] = t; });
    function row(emoji, tid, label) {
      var t = nm[tid];
      return '<div class="pod-row"><span class="pod-emoji">' + emoji + '</span>' +
        '<span class="pod-name"><span class="dot" style="background:' + (t ? t.color : '#888') + '"></span>' + esc(t ? t.name : '—') + '</span>' +
        '<span class="pod-label">' + label + '</span></div>';
    }
    var rows = '';
    if (single) {
      /* 3 队单循环：按淘汰赛积分排 */
      var allDone = ko.length === 3 && ko.every(function (f) { return f.status === 'finished'; });
      if (!allDone) return '';
      var pts = {};
      ko.forEach(function (f) {
        var w = koWinner(f);
        var hs = (f.homeScore == null ? 0 : f.homeScore) + (f.extraHome == null ? 0 : f.extraHome);
        var as = (f.awayScore == null ? 0 : f.awayScore) + (f.extraAway == null ? 0 : f.extraAway);
        if (w === 'home') { pts[f.homeTeamId] = (pts[f.homeTeamId] || 0) + 3; }
        else if (w === 'away') { pts[f.awayTeamId] = (pts[f.awayTeamId] || 0) + 3; }
        else { pts[f.homeTeamId] = (pts[f.homeTeamId] || 0) + 1; pts[f.awayTeamId] = (pts[f.awayTeamId] || 0) + 1; }
      });
      var rank = Object.keys(pts).sort(function (a, b) { return pts[b] - pts[a]; });
      rows = row('🥇', rank[0], '冠军') + row('🥈', rank[1], '亚军') + row('🥉', rank[2], '季军');
    } else {
      var nongThird = ko.filter(function (f) { return !f.third; });
      var final = nongThird[nongThird.length - 1];
      if (!final || final.status !== 'finished') return '';
      var w = koWinner(final);
      if (!w) return '';
      var champ = w === 'home' ? final.homeTeamId : final.awayTeamId;
      var runner = w === 'home' ? final.awayTeamId : final.homeTeamId;
      rows = row('🥇', champ, '冠军') + row('🥈', runner, '亚军');
      var tf = ko.filter(function (f) { return f.third; })[0];
      if (tf && tf.status === 'finished') {
        var w3 = koWinner(tf);
        if (w3) rows += row('🥉', w3 === 'home' ? tf.homeTeamId : tf.awayTeamId, '季军');
      }
    }
    return '<div class="panel podium"><div class="panel-h"><h2>🏆 最终名次</h2></div>' + rows + '</div>';
  }

  /* 赛程 */
  function renderSchedule(ev, g) {
    var gfs = ev.fixtures.filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    var kos = ev.fixtures.filter(function (f) { return f.stage === 'ko'; })
      .sort(function (x, y) { return (x.round - y.round) || (x.seq - y.seq); });
    var view = state.schedView || 'time';
    var html = '<div class="chips no-shot" style="padding:0 0 12px">' +
      '<div class="chip' + (view === 'time' ? ' on' : '') + '" data-sv="time">按时间场地</div>' +
      '<div class="chip' + (view === 'round' ? ' on' : '') + '" data-sv="round">按轮次</div></div>';

    if (view === 'time') return html + renderByTimeField(ev, g);

    function secBox(title, list, open) {
      if (!list.length) return '';
      return '<div class="sec' + (open ? ' open' : '') + '"><div class="sec-h" data-sec>' +
        '<span class="sec-t">' + title + '</span><span class="sec-arrow">▾</span></div>' +
        '<div class="sec-b">' + list.map(function (f) { return matchCard(ev, f); }).join('') + '</div></div>';
    }

    var byGroup = !!(ev.config && ev.config.view && ev.config.view.groupStageBy === 'group');
    html += '<div class="panel"><div class="panel-h"><h2>' + esc(g.name) + ' 小组赛</h2>' +
      '<div class="sp"></div><span class="hint">' + gfs.length + ' 场</span></div>';
    if (!gfs.length) html += '<div class="empty">该组还没有排赛程</div>';
    if (byGroup) {
      var subs2 = (g.subGroups && g.subGroups.length) ? g.subGroups.map(function (s) { return s.id; }) : [''];
      subs2.forEach(function (sg) {
        var list2 = gfs.filter(function (f) { return (f.subGroupId || '') === sg; })
          .sort(function (x, y) { return (x.kickoff || '').localeCompare(y.kickoff || ''); });
        if (!list2.length) return;
        var done2 = list2.every(function (f) { return f.status === 'finished'; });
        html += secBox(sg ? (sg + ' 组') : '全部', list2, !done2);
      });
    } else {
      var byRound = {};
      gfs.forEach(function (f) { (byRound[f.round] = byRound[f.round] || []).push(f); });
      var rounds = Object.keys(byRound).sort(function (x, y) { return x - y; });
      var gDoneAll = gfs.every(function (f) { return f.status === 'finished'; });
      rounds.forEach(function (rd) {
        var list = byRound[rd].slice().sort(function (x, y) { return (x.kickoff || '').localeCompare(y.kickoff || ''); });
        var done = list.every(function (f) { return f.status === 'finished'; });
        var pfx = (ev.config.labels && ev.config.labels.roundPrefix) || '第';
        var sfx = (ev.config.labels && ev.config.labels.roundSuffix) || '轮';
        html += secBox(pfx + rd + sfx, list, !done || !gDoneAll);
      });
    }
    html += '</div>';

    if (kos.length) {
      var totalRounds = kos.reduce(function (m, f) { return Math.max(m, f.round); }, 1);
      var rs = [];
      kos.forEach(function (f) { if (rs.indexOf(f.round) < 0) rs.push(f.round); });
      rs.sort(function (x, y) { return x - y; });
      var firstOpen = null;
      rs.forEach(function (r) {
        var items = kos.filter(function (f) { return f.round === r; });
        if (items.every(function (f) { return f.status === 'finished'; })) return;
        if (firstOpen === null) firstOpen = r;
      });
      html += '<div class="panel"><div class="panel-h"><h2>淘汰赛</h2><div class="sp"></div>' +
        '<span class="hint">' + kos.length + ' 场</span></div>';
      rs.forEach(function (r) {
        var items = kos.filter(function (f) { return f.round === r; });
        var left = totalRounds - r;
        var showLbl = !(ev.config && ev.config.showKoLabels === false);
        var label = showLbl ? (left === 0 ? '决赛' : left === 1 ? '半决赛' : left === 2 ? '8 强赛' : left === 3 ? '16 强赛' : ('第 ' + r + ' 轮')) : ('第 ' + r + ' 轮');
        var done = items.every(function (f) { return f.status === 'finished'; });
        html += secBox(label, items, r === firstOpen);
      });
      html += '</div>';
    }
    return html;
  }

  /* 按时间·场地：当前组别，按 日期 → 节次 → 场地 排列 */
  function renderByTimeField(ev, g) {
    var gfs = ev.fixtures.filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
    if (!gfs.length) return '<div class="panel"><div class="empty">该组还没有排赛程</div></div>';
    var withT = gfs.filter(function (f) { return f.kickoff; });
    var noT = gfs.filter(function (f) { return !f.kickoff; });
    var html = '<div class="hint" style="padding:0 0 10px">' + esc(g.name) + ' · 按日期和节次排列 · 场地①（靠水池）/ 场地②（靠马路）</div>';
    var byDate = {};
    withT.forEach(function (f) {
      var d = String(f.kickoff).slice(0, 10);
      (byDate[d] = byDate[d] || []).push(f);
    });
    Object.keys(byDate).sort().forEach(function (d) {
      var list = byDate[d].slice().sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
      var byClock = {};
      list.forEach(function (f) {
        var c = fmtClock(f.kickoff);
        (byClock[c] = byClock[c] || []).push(f);
      });
      var inner = '';
      Object.keys(byClock).sort().forEach(function (c) {
        var pn = periodOf(c);
        inner += '<div class="round-h">' + (pn ? '第' + pn + '节 · ' : '') + c +
          '<span class="hint">· ' + byClock[c].length + ' 场</span></div>';
        byClock[c].forEach(function (f) { inner += matchCard(ev, f); });
      });
      html += '<div class="panel"><div class="panel-h"><h2>' + esc(fmtDate(list[0].kickoff)) + '</h2>' +
        '<div class="sp"></div><span class="hint">' + list.length + ' 场</span></div>' + inner + '</div>';
    });
    if (noT.length) {
      var byG = {};
      noT.forEach(function (f) {
        var g0 = ev.groups.filter(function (x) { return x.id === f.groupId; })[0];
        var gn = g0 ? g0.name : '其他';
        (byG[gn] = byG[gn] || []).push(f);
      });
      html += '<div class="panel"><div class="panel-h"><h2>未排时间</h2><div class="sp"></div>' +
        '<span class="hint">' + noT.length + ' 场</span></div>';
      Object.keys(byG).forEach(function (gn) {
        html += '<div class="round-h">' + esc(gn) + '<span class="hint">· ' + byG[gn].length + ' 场</span></div>';
        byG[gn].sort(function (a, b) { return (a.round - b.round) || (a.seq - b.seq); })
          .forEach(function (f) { html += matchCard(ev, f); });
      });
      html += '</div>';
    }
    return html;
  }

  function winnerOf(f) {
    if (f.status !== 'finished') return null;
    if (f.abandoned) return f.abandoned === 'home' ? 'away' : 'home';
    if (f.penHome != null && f.penAway != null && f.penHome !== f.penAway) return f.penHome > f.penAway ? 'home' : 'away';
    if (f.homeScore == null || f.awayScore == null) return null;
    if (f.homeScore > f.awayScore) return 'home';
    if (f.homeScore < f.awayScore) return 'away';
    return null;
  }

  function matchCard(ev, f, showGrade) {
    var h = MOCK.teamName(ev, f.homeTeamId);
    var a = MOCK.teamName(ev, f.awayTeamId);
    var pitch = (ev.pitches.filter(function (p) { return p.id === f.pitchId; })[0] || {});
    var live = f.status === 'live';
    var done = f.status === 'finished';
    var win = winnerOf(f);
    var sc;
    if (done || live) {
      var hs = (f.homeScore == null ? 0 : f.homeScore) + (f.extraHome == null ? 0 : f.extraHome);
      var as = (f.awayScore == null ? 0 : f.awayScore) + (f.extraAway == null ? 0 : f.extraAway);
      var sub = '';
      if (f.extraHome != null) sub += '<span>加时</span>';
      if (f.penHome != null && f.penAway != null) sub += '<span>点球 ' + f.penHome + ':' + f.penAway + '</span>';
      sc = '<div class="score-wrap"><div class="score">' +
        '<span class="' + (win === 'home' ? 'w-d' : (win === 'away' ? 'l-d' : '')) + '">' + hs + '</span>' +
        '<span class="vs"> : </span>' +
        '<span class="' + (win === 'away' ? 'w-d' : (win === 'home' ? 'l-d' : '')) + '">' + as + '</span></div>' +
        (sub ? '<div class="score-sub">' + sub + '</div>' : '') + '</div>';
    } else if (f.status === 'postponed') {
      sc = '<div class="score"><span class="vs">延期</span></div>';
    } else {
      sc = '<div class="score"><span class="vs">VS</span></div>';
    }
    var badge = live ? '<span class="badge live">LIVE</span>'
      : done ? '<span class="badge done">完赛</span>'
        : f.status === 'cancelled' ? '<span class="badge cancel">取消</span>'
          : f.status === 'postponed' ? '<span class="badge cancel">延期</span>'
            : '<span class="badge wait">未开始</span>';
    var stageTxt = (f.stage && f.stage !== 'group')
      ? esc(stageName(ev, f)) + (f.subGroupId ? ' · ' + esc(f.subGroupId) + ' 组' : '')
      : esc(f.subGroupId) + ' 组 · ' + esc(ev.config.labels.roundPrefix) + esc(f.round) + esc(ev.config.labels.roundSuffix);
    var extra = '';
    if (f.extraHome != null && f.extraAway != null) extra += '<span class="tag">加时 ' + f.extraHome + ':' + f.extraAway + '</span>';
    if (f.penHome != null && f.penAway != null) extra += '<span class="tag">点球 ' + f.penHome + ':' + f.penAway + '</span>';
    var fi = fieldInfo(pitch.name);
    var gradeName = '';
    if (showGrade) {
      var g0 = ev.groups.filter(function (x) { return x.id === f.groupId; })[0];
      gradeName = g0 ? g0.name : '';
    }
    var per = periodTxt(f.kickoff);
    var hCls = 'side' + (win === 'home' ? ' win' : (win === 'away' ? ' lose' : ''));
    var aCls = 'side away' + (win === 'away' ? ' win' : (win === 'home' ? ' lose' : ''));
    return '<div class="match' + (live ? ' live' : '') + '" data-fid="' + f.id + '">' +
      '<div class="' + hCls + '"><span class="tn">' + (h.slot ? '<span class="slot-tag">' + esc(h.slot) + '</span> ' : '') + '<span class="dot" style="background:' + h.color + '"></span> ' + esc(h.name) +
      (win === 'home' ? ' <span class="w-flag">胜</span>' : '') + '</span></div>' + sc +
      '<div class="' + aCls + '"><span class="tn">' + (win === 'away' ? '<span class="w-flag">胜</span> ' : '') +
      (a.slot ? '<span class="slot-tag">' + esc(a.slot) + '</span> ' : '') +
      esc(a.name) + ' <span class="dot" style="background:' + a.color + '"></span></span></div>' +
      '<div class="meta">' + badge +
      (ev.config.show.kickoff ? '<span>' + fmtDate(f.kickoff) + (per ? ' · ' + per : '') + ' ' + fmtClock(f.kickoff) + '</span>' : '') +
      (ev.config.show.pitch && pitch.name ? '<span class="field-tag ' + fi.cls + '">' + esc(fi.t) + (fi.loc ? '·' + fi.loc : '') + '</span>' : '') +
      (showGrade && gradeName ? '<span>' + esc(gradeName) + '</span>' : '') +
      '<span>' + stageTxt + '</span>' +
      (f.abandoned ? '<span class="badge ab">弃权</span>' : '') + '</div></div>';
  }

  /* 射手榜 */
  function collectScorers(ev, gid, scope) {
    var map = {};
    ev.fixtures.forEach(function (f) {
      if (f.status !== 'finished') return;
      if (scope === 'group' && f.groupId !== gid) return;
      (f.goals || []).forEach(function (g) {
        if (g.og) return;  // 乌龙球不计入球员射手榜
        var tid = g.side === 'home' ? f.homeTeamId : f.awayTeamId;
        var key = tid + '|' + g.player;
        var row = map[key];
        if (!row) { row = map[key] = { tid: tid, no: g.no || '', name: g.player, goals: 0, extra: 0 }; }
        row.goals++;
        if (g.extra) row.extra++;
      });
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; });
    arr.sort(function (x, y) { return y.goals - x.goals || (x.name > y.name ? 1 : -1); });
    var rank = 1;
    arr.forEach(function (r, i) {
      if (i > 0 && r.goals !== arr[i - 1].goals) rank = i + 1;
      r.rank = rank;
    });
    return arr;
  }

  function renderScorers(ev, g) {
    var scope = state.scope;
    var rows = collectScorers(ev, g.id, scope);
    var html = '<div class="panel"><div class="panel-h"><h2>射手榜</h2><div class="sp"></div>' +
      '<div class="chips no-shot" style="padding:0">' +
      '<div class="chip' + (scope === 'group' ? ' on' : '') + '" data-scope="group">' + esc(g.name) + '</div>' +
      '<div class="chip' + (scope === 'all' ? ' on' : '') + '" data-scope="all">全赛事</div>' +
      '</div></div>';
    if (!rows.length) html += '<div class="empty">还没有进球记录（管理台录比分时可记进球队员）</div>';
    else {
      html += '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
        '<th style="text-align:left;padding-left:8px">名次 / 球员</th><th>队伍</th><th>进球</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var t = MOCK.teamName(ev, r.tid);
        var cls = r.rank === 1 ? 'top1' : r.rank === 2 ? 'top2' : r.rank === 3 ? 'top3' : '';
        html += '<tr class="' + cls + '"><td class="team-cell"><span class="rank">' + r.rank + '</span> ' +
          (r.no ? '<b class="sno">#' + esc(r.no) + '</b> ' : '') +
          '<span class="tname">' + esc(r.name) + '</span>' +
          (r.extra ? ' <span class="tag" style="font-size:10px">含加时</span>' : '') + '</td>' +
          '<td style="font-size:12.5px;color:var(--dim)"><span class="dot" style="background:' + t.color + '"></span> ' + esc(t.name) + '</td>' +
          '<td class="num pt">' + r.goals + '</td></tr>';
      });
      html += '</tbody></table></div>';
      html += '<div class="hint" style="margin-top:10px">' +
        (scope === 'group' ? '当前：' + esc(g.name) + ' 射手榜' : '当前：全赛事射手榜（跨所有组别）') + '；只统计已完赛场次</div>';
    }
    html += '</div>';
    return html;
  }

  /* 球队 */
  function renderTeams(ev, g) {
    var html = '<div class="panel"><div class="panel-h"><h2>' + esc(g.name) + ' 球队</h2>' +
      '<div class="sp"></div><span class="hint">' + g.teams.length + ' 支队伍</span></div>';
    g.teams.forEach(function (t) {
      html += '<div class="team-card">' +
        '<div class="tc-head"><span class="dot" style="background:' + t.color + '"></span>' +
        '<b>' + esc(t.name) + '</b>' +
        (t.subGroupId ? '<span class="tag">' + esc(t.subGroupId) + ' 组</span>' : '') +
        '<span class="sp"></span><span class="hint">' + (t.players || []).length + ' 名队员</span></div>' +
        '<div class="tc-row"><span class="k">领队</span><span>' + esc(t.manager || '—') + '</span></div>' +
        '<div class="tc-row"><span class="k">教练</span><span>' +
        ((t.coaches && t.coaches.length) ? t.coaches.map(function (c) { return esc(c.name); }).join('、') : '—') + '</span></div>' +
        ((t.players && t.players.length)
          ? '<div class="tc-players">' + t.players.map(function (p) {
            return '<span class="pchip">' + (p.no ? '<b>#' + esc(p.no) + '</b> ' : '') + esc(p.name) + '</span>';
          }).join('') + '</div>'
          : '<div class="tc-row"><span class="k">队员</span><span class="hint">未录入名单</span></div>') +
        '</div>';
    });
    html += '</div>';
    return html;
  }

  /* ---------------- 详情 ---------------- */
  function openMatch(ev, f) {
    var h = MOCK.teamName(ev, f.homeTeamId);
    var a = MOCK.teamName(ev, f.awayTeamId);
    var pitch = (ev.pitches.filter(function (p) { return p.id === f.pitchId; })[0] || {});
    var done = f.status === 'finished' || f.status === 'live';
    var win = winnerOf(f);
    var stageTxt = (f.stage && f.stage !== 'group')
      ? esc(stageName(ev, f)) + (f.subGroupId ? ' · ' + esc(f.subGroupId) + ' 组' : '')
      : esc(f.subGroupId) + ' 组 · ' + esc(ev.config.labels.roundPrefix) + esc(f.round) + esc(ev.config.labels.roundSuffix);
    var html = '<h3 style="margin-bottom:2px">' + esc(h.name) + ' vs ' + esc(a.name) + '</h3>' +
      '<p style="margin:0 0 14px">' + esc(ev.groups.filter(function (g) { return g.id === f.groupId; })[0].name) +
      ' · ' + stageTxt + ' · ' + fmtDate(f.kickoff) + ' ' + fmtClock(f.kickoff) +
      (pitch.name ? ' · ' + esc(pitch.name) : '') + '</p>' +
      '<div style="text-align:center;padding:8px 0 16px">' +
      '<div style="font-family:var(--mono);font-size:44px;font-weight:800;letter-spacing:2px"' +
      (win ? ' class="win-num"' : '') + '>' +
      (done ? (function () { var e = MOCK.effectiveScore(f, ev.config); return e.hs + ' : ' + e.as; })() : 'VS') + '</div>';
    if (win) {
      html += '<div style="font-size:12.5px;color:var(--amber);margin-top:4px">' +
        '胜者：' + esc(win === 'home' ? h.name : a.name) + '</div>';
    }
    if (f.extraHome != null && f.extraAway != null) {
      html += '<div style="font-size:13px;color:var(--amber)">加时 ' + f.extraHome + ' : ' + f.extraAway + '</div>';
    }
    if (f.penHome != null && f.penAway != null) {
      html += '<div style="font-size:13px;color:var(--cyan)">点球 ' + f.penHome + ' : ' + f.penAway + '</div>';
    }
    if (f.abandoned) html += '<div style="font-size:12px;color:var(--amber)">弃权（按 0:3 判负）</div>';
    if ((f.cards || []).length) {
      html += '<div style="font-size:12px;color:var(--amber)">红黄牌：' + f.cards.map(function (c) {
        return (c.side === 'away' ? '客 ' : '主 ') + (c.no || '') + ' ' + (c.player || '') + (c.type === 'red' ? '(红)' : '(黄)');
      }).join('，') + '</div>';
      /* 停赛提示：按 config.discipline 聚合该球员累计牌数（跨该赛事全部完赛+本场） */
      var d0 = (ev.config && ev.config.discipline) || {};
      var yN = d0.yellowToSuspend, rN = d0.redSuspendGames;
      if ((yN && yN > 0) || (rN && rN > 0)) {
        var tally = {};
        (ev.fixtures || []).forEach(function (ff) {
          (ff.cards || []).forEach(function (cc) {
            var key = (cc.side === 'away' ? 'a|' : 'h|') + (cc.no || '') + '|' + (cc.player || '');
            var t0 = tally[key] = tally[key] || { y: 0, r: 0, no: cc.no || '', player: cc.player || '', side: cc.side };
            if (cc.type === 'red') t0.r++; else t0.y++;
          });
        });
        var hits = [];
        Object.keys(tally).forEach(function (k) {
          var t0 = tally[k];
          if (t0.r > 0 && rN > 0) hits.push('主客 ' + (t0.no ? '#' + t0.no + ' ' : '') + t0.player + ' 红牌停赛 ' + rN + ' 场');
          else if (yN > 0 && t0.y >= yN && t0.y % yN === 0) hits.push('主客 ' + (t0.no ? '#' + t0.no + ' ' : '') + t0.player + ' 累计 ' + t0.y + ' 黄，停赛 1 场');
        });
        if (hits.length) html += '<div style="font-size:12px;color:#fca5a5;margin-top:2px">🚫 ' + esc(hits.join('；')) + '</div>';
      }
    }
    html += '</div>';

    if (ev.config.show.goals) {
      var gs = (f.goals || []).slice().sort(function (x, y) { return x.min - y.min; });
      if (gs.length) {
        html += '<div style="font-size:12px;color:var(--dim);margin-bottom:8px">进球</div>';
        gs.forEach(function (g) {
          var sideName = g.side === 'home' ? h.name : a.name;
          var col = g.side === 'home' ? h.color : a.color;
          html += '<div class="kv"><span class="k"><span class="dot" style="background:' + col + '"></span> ' +
            (g.no ? '<b style="color:var(--cyan);font-family:var(--mono)">#' + esc(g.no) + '</b> ' : '') +
            esc(g.player) + (g.og ? ' <span style="color:#fbbf24">(乌龙)</span>' : '') + '<span class="hint"> · ' + esc(sideName) + '</span></span>' +
            '<span class="num" style="font-family:var(--mono)">' + (g.extra ? '加时 ' : '') + (g.min == null ? '' : g.min + "'") + '</span></div>';
        });
      } else if (done) {
        html += '<div class="hint">这场比赛还没有记录进球队员</div>';
      }
    }
    html += '<div style="display:flex;justify-content:flex-end;margin-top:16px">' +
      '<button class="btn ghost" id="mClose">关闭</button></div>';
    $('#matchBody').innerHTML = html;
    $('#matchMask').classList.add('on');
    $('#mClose').onclick = function () { $('#matchMask').classList.remove('on'); };
  }
  $('#matchMask').onclick = function (e) { if (e.target === this) this.classList.remove('on'); };

  /* ---------------- 绑定 ---------------- */
  function bind(ev) {
    Array.prototype.forEach.call(app.querySelectorAll('[data-g]'), function (el) {
      el.onclick = function () { state.gid = el.dataset.g; state.sgid = ''; renderEvent(getEv(state.evId)); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-tab]'), function (el) {
      el.onclick = function () { state.tab = el.dataset.tab; state.userTab = true; renderEvent(getEv(state.evId)); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-sg]'), function (el) {
      el.onclick = function () { state.sgid = el.dataset.sg; renderEvent(getEv(state.evId)); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-scope]'), function (el) {
      el.onclick = function () { state.scope = el.dataset.scope; renderEvent(getEv(state.evId)); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-sv]'), function (el) {
      el.onclick = function () { state.schedView = el.dataset.sv; renderEvent(getEv(state.evId)); };
    });
    Array.prototype.forEach.call(app.querySelectorAll('.match[data-fid]'), function (el) {
      el.onclick = function () {
        var evv = getEv(state.evId);
        var f = evv.fixtures.filter(function (x) { return x.id === el.dataset.fid; })[0];
        if (f) openMatch(evv, f);
      };
    });
  }

  /* ---------------- 口令 ---------------- */
  var gateEv = null;
  function showGate(ev) {
    gateEv = ev;
    $('#gateMask').classList.add('on');
    $('#gateInput').value = '';
    $('#btnBack').style.display = '';
    $('#btnRules').style.display = 'none';
    setTimeout(function () { $('#gateInput').focus(); }, 80);
    app.innerHTML = '';
    $('#evName').textContent = ev.name;
    $('#evMeta').textContent = '该赛事需要访问口令';
  }
  function hideGate() { $('#gateMask').classList.remove('on'); }
  $('#gateForm').onsubmit = function (e) {
    e.preventDefault();
    var v = $('#gateInput').value.trim();
    API.access(gateEv.id, v).then(function (j) {
      if (j && j.ok) {
        localStorage.setItem('acc_' + gateEv.id, '1');
        hideGate();
        location.reload();
      } else {
        toast((j && j.error) || '口令不对，再试一次');
        $('#gateInput').value = '';
      }
    });
  };
  $('#gateBack').onclick = function () { hideGate(); location.hash = '#/'; };

  /* ---------------- 顶栏 ---------------- */
  $('#btnBack').onclick = function () { location.hash = '#/'; };
  $('#btnShot').onclick = function () {
    document.body.classList.toggle('shot');
    this.textContent = document.body.classList.contains('shot') ? '退出截图' : '截图';
  };

  $('#btnCal').onclick = function () {
    if (!state.evId) { toast('先选赛事'); return; }
    window.open('/league/api/events/' + encodeURIComponent(state.evId) + '/ics', '_blank');
  };
  $('#btnPrint').onclick = function () { window.print(); };
  setInterval(function () {
    if (document.body.classList.contains('shot') || !state.evId) return;
    API.getEvent(state.evId).then(function (nu) {
      if (!nu) return;
      var old = getEv(state.evId);
      if (old && old.rev === nu.rev) return;
      var i2 = -1;
      EVENTS.forEach(function (e, i3) { if (e.id === nu.id) i2 = i3; });
      if (i2 >= 0) EVENTS[i2] = nu;
      renderEvent(nu);
      var h = document.getElementById('autoHint');
      if (h) { h.textContent = '已自动更新 ' + new Date().toTimeString().slice(0, 5); h.style.opacity = 1;
        setTimeout(function () { h.style.opacity = 0; }, 4000); }
    });
  }, 30000);
  var xs = $('#exitShot');
  if (xs) xs.onclick = function () {
    document.body.classList.remove('shot');
    $('#btnShot').textContent = '截图';
  };
  $('#btnRefresh').onclick = function () { toast('正在刷新…'); boot(); };
  $('#btnRules').onclick = function () {
    var ev = getEv(state.evId);
    if (!ev) return;
    $('#rulesBody').innerHTML = '<h3>赛事规则</h3><p>' + esc(ev.name) + '</p>' +
      '<div style="font-size:13.5px;line-height:1.9">' + esc(ev.config.rulesText || '') + '</div>' +
      '<div style="display:flex;justify-content:flex-end;margin-top:16px">' +
      '<button class="btn ghost" id="rClose">关闭</button></div>';
    $('#rulesMask').classList.add('on');
    $('#rClose').onclick = function () { $('#rulesMask').classList.remove('on'); };
  };
  $('#rulesMask').onclick = function (e) { if (e.target === this) this.classList.remove('on'); };

  function nowStr() {
    var d = new Date();
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  var THEME = { cyan: '#22d3ee', blue: '#3b82f6', orange: '#fb923c', green: '#22c55e' };
  function applyTheme(k) {
    document.documentElement.style.setProperty('--cyan', THEME[k] || THEME.cyan);
  }
  var refreshTimer = null;
  function scheduleRefresh(ev) {
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    var sec = ev && ev.config ? (ev.config.refreshSec || 0) : 0;
    if (!sec) return;
    refreshTimer = setInterval(function () {
      if (document.hidden) return;
      $('#updTime').textContent = nowStr();
      boot();
    }, sec * 1000);
  }

  /* 分块折叠（事件委托，重绘后依然有效） */
  document.addEventListener('click', function (e) {
    var h = e.target.closest && e.target.closest('.sec-h');
    if (!h) return;
    var box = h.parentNode;
    if (box && box.classList) box.classList.toggle('open');
  });

  window.addEventListener('hashchange', function () { state.sgid = ''; render(); });
  /* 启动：优先从后端拉数据，失败回落到本地假数据 */
  function boot() {
    API.list().then(function (j) {
      if (!j || !j.ok) throw new Error('fetch');
      return Promise.all(j.events.map(function (e) { return API.getEvent(e.id); }))
        .then(function (list) {
          EVENTS = j.events.map(function (sum, i) {
            var full = list[i];
            if (full) return full;
            return { id: sum.id, name: sum.name, status: sum.status, startDate: sum.startDate,
                     endDate: sum.endDate, venue: sum.venue, __locked: true,
                     groups: [], fixtures: [], config: { labels: {} } };
          });
          EVENTS.forEach(function (e) { if (typeof MOCK !== 'undefined' && MOCK.applyDraft) MOCK.applyDraft(e); });
          render();
        });
    }).catch(function () {
      if (typeof MOCK === 'undefined' || !MOCK.events || !MOCK.events.length) {
        app.innerHTML = '<div class="panel"><div class="empty" style="padding:40px 0">暂时连不上服务器，请稍后刷新</div></div>';
        return;
      }
      EVENTS = MOCK.events;
      EVENTS.forEach(function (e) { MOCK.applyDraft(e); });
      render();
    });
  }
  boot();
})();

