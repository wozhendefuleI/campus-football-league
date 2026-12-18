'use strict';
/* 积分榜 / 射手榜 / 有效比分 —— 纯函数，无依赖，可单测 */

function effectiveScore(f, cfg) {
  cfg = cfg || {};
  var hs = f.homeScore == null ? 0 : f.homeScore;
  var as = f.awayScore == null ? 0 : f.awayScore;
  /* 加时进球默认计入总比分（足球规则），显式设 false 才不计 */
  if (!(cfg.extraTime && cfg.extraTime.countInStandings === false)) {
    if (f.extraHome != null) hs += f.extraHome;
    if (f.extraAway != null) as += f.extraAway;
  }
  if (f.abandoned === 'home') { hs = 0; as = (cfg.abandonScore && cfg.abandonScore.winner) || 3; }
  if (f.abandoned === 'away') { as = 0; hs = (cfg.abandonScore && cfg.abandonScore.winner) || 3; }
  return { hs: hs, as: as };
}

function winnerOf(f, cfg) {
  cfg = cfg || {};
  if (f.status !== 'finished') return null;
  if (f.abandoned) return f.abandoned === 'home' ? 'away' : 'home';
  /* 点球：有明确点球比分即定胜负（不受积分榜统计口径影响） */
  if (f.penHome != null && f.penAway != null && f.penHome !== f.penAway) {
    return f.penHome > f.penAway ? 'home' : 'away';
  }
  /* 胜负判定：常规比分 + 加时进球永远计入（积分榜统计由 effectiveScore 单独控制） */
  var hs = f.homeScore == null ? 0 : f.homeScore;
  var as = f.awayScore == null ? 0 : f.awayScore;
  if (f.extraHome != null) hs += f.extraHome;
  if (f.extraAway != null) as += f.extraAway;
  if (hs > as) return 'home';
  if (hs < as) return 'away';
  return null;
}

function standings(ev, groupId, subGroupId) {
  var g = (ev.groups || []).filter(function (x) { return x.id === groupId; })[0];
  if (!g) return [];
  var teams = g.teams.filter(function (t) { return !subGroupId || t.subGroupId === subGroupId; });
  var rows = teams.map(function (t) {
    return { team: t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, ab: 0, rank: 0 };
  });
  var map = {};
  rows.forEach(function (r) { map[r.team.id] = r; });

  var cfg = ev.config || {};
  var P = cfg.points || { win: 3, draw: 1, loss: 0 };
  var fs = (ev.fixtures || []).filter(function (f) {
    return f.groupId === groupId && (!subGroupId || f.subGroupId === subGroupId) &&
      f.status === 'finished' && (f.stage || 'group') === 'group';
  });

  fs.forEach(function (f) {
    var h = map[f.homeTeamId], a = map[f.awayTeamId];
    if (!h || !a) return;
    var sc = effectiveScore(f, cfg);
    if (f.abandoned === 'home') h.ab++;
    if (f.abandoned === 'away') a.ab++;
    h.p++; a.p++; h.gf += sc.hs; h.ga += sc.as; a.gf += sc.as; a.ga += sc.hs;
    var win = winnerOf(f, cfg);
    if (win === 'home') { h.w++; a.l++; h.pts += P.win || 0; a.pts += P.loss || 0; }
    else if (win === 'away') { a.w++; h.l++; a.pts += P.win || 0; h.pts += P.loss || 0; }
    else { h.d++; a.d++; h.pts += P.draw || 0; a.pts += P.draw || 0; }
  });
  rows.forEach(function (r) { r.gd = r.gf - r.ga; });

  function miniStats(subset) {
    var ids = {};
    subset.forEach(function (r) { ids[r.team.id] = 1; });
    var m = {};
    subset.forEach(function (r) { m[r.team.id] = { pts: 0, gd: 0, gf: 0 }; });
    fs.forEach(function (f) {
      if (!ids[f.homeTeamId] || !ids[f.awayTeamId]) return;
      var sc = effectiveScore(f, cfg);
      m[f.homeTeamId].gf += sc.hs; m[f.homeTeamId].gd += sc.hs - sc.as;
      m[f.awayTeamId].gf += sc.as; m[f.awayTeamId].gd += sc.as - sc.hs;
      var win = winnerOf(f, cfg);
      if (win === 'home') m[f.homeTeamId].pts += P.win || 0;
      else if (win === 'away') m[f.awayTeamId].pts += P.win || 0;
      else { m[f.homeTeamId].pts += P.draw || 0; m[f.awayTeamId].pts += P.draw || 0; }
    });
    return m;
  }

  var TB = cfg.tieBreakers || ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'];
  var cmp = {
    goalDiff: function (x, y) { return y.gd - x.gd; },
    goalsFor: function (x, y) { return y.gf - x.gf; },
    fewerAgainst: function (x, y) { return x.ga - y.ga; },
    wins: function (x, y) { return y.w - x.w; }
  };
  rows.sort(function (x, y) {
    if (y.pts !== x.pts) return y.pts - x.pts;
    for (var i = 0; i < TB.length; i++) {
      if (TB[i] === 'headToHead') continue;
      if (cmp[TB[i]]) { var d = cmp[TB[i]](x, y); if (d) return d; }
    }
    return (x.team.order || 0) - (y.team.order || 0);
  });

  /* 同分组内：严格按 tieBreakers 顺序；headToHead 用同分子集的小循环数据 */
  var hIdx = TB.indexOf('headToHead');
  if (hIdx >= 0) {
    var i0 = 0;
    while (i0 < rows.length) {
      var j = i0 + 1;
      while (j < rows.length && rows[j].pts === rows[i0].pts) j++;
      if (j - i0 > 1) {
        var subset = rows.slice(i0, j);
        var mm = miniStats(subset);
        subset.sort(function (x, y) {
          for (var t = 0; t < TB.length; t++) {
            var key = TB[t];
            if (key === 'headToHead') {
              var a = mm[x.team.id], b = mm[y.team.id];
              if (b.pts !== a.pts) return b.pts - a.pts;
              if (b.gd !== a.gd) return b.gd - a.gd;
              if (b.gf !== a.gf) return b.gf - a.gf;
            } else if (cmp[key]) {
              var d = cmp[key](x, y);
              if (d) return d;
            }
          }
          return (x.team.order || 0) - (y.team.order || 0);
        });
        for (var k = 0; k < subset.length; k++) rows[i0 + k] = subset[k];
      }
      i0 = j;
    }
  }

  var rank = 1;
  rows.forEach(function (r, i) {
    if (i > 0) {
      var p = rows[i - 1];
      if (!(r.pts === p.pts && r.gd === p.gd && r.gf === p.gf && r.w === p.w)) rank = i + 1;
    } else rank = 1;
    r.rank = rank;
  });
  return rows;
}

function scorers(ev, groupId) {
  var map = {};
  (ev.fixtures || []).forEach(function (f) {
    if (f.status !== 'finished') return;
    if (groupId && f.groupId !== groupId) return;
    (f.goals || []).forEach(function (g) {
      var tid = g.side === 'home' ? f.homeTeamId : f.awayTeamId;
      var key = tid + '|' + g.player;
      var row = map[key];
      if (!row) row = map[key] = { tid: tid, no: g.no || '', name: g.player, goals: 0, extra: 0 };
      row.goals++;
      if (g.extra) row.extra++;
    });
  });
  var arr = Object.keys(map).map(function (k) { return map[k]; });
  arr.sort(function (a, b) { return b.goals - a.goals || String(a.name).localeCompare(String(b.name)); });
  var rank = 1;
  arr.forEach(function (r, i) {
    if (i > 0 && r.goals !== arr[i - 1].goals) rank = i + 1;
    r.rank = rank;
  });
  return arr;
}

module.exports = { effectiveScore: effectiveScore, winnerOf: winnerOf, standings: standings, scorers: scorers };


