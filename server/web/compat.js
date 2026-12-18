/* 兼容层：线上不加载 mock.js（那是原型假数据），但页面里用到几个纯计算函数，
   这里提供同名实现，避免 "MOCK is not defined" 把页面弄崩。 */
(function (global) {
  if (global.MOCK) return;   // 原型环境已有，跳过

  function teamName(ev, tid) {
    var groups = (ev && ev.groups) || [];
    for (var i = 0; i < groups.length; i++) {
      var ts = groups[i].teams || [];
      for (var j = 0; j < ts.length; j++) {
        if (ts[j].id === tid) return ts[j];
      }
    }
    return { name: '?', short: '?', color: '#555', slot: null };
  }

  function effectiveScore(f, cfg) {
    cfg = cfg || {};
    var hs = f.homeScore == null ? 0 : f.homeScore;
    var as = f.awayScore == null ? 0 : f.awayScore;
    if (cfg.extraTime && cfg.extraTime.countInStandings) {
      if (f.extraHome != null) hs += f.extraHome;
      if (f.extraAway != null) as += f.extraAway;
    }
    if (f.abandoned === 'home') { hs = 0; as = (cfg.abandonScore && cfg.abandonScore.winner) || 3; }
    if (f.abandoned === 'away') { as = 0; hs = (cfg.abandonScore && cfg.abandonScore.winner) || 3; }
    return { hs: hs, as: as };
  }

  global.MOCK = {
    events: [],
    teamName: teamName,
    effectiveScore: effectiveScore,
    applyDraft: function (ev) { return ev; },
    standings: function () { return []; }
  };
})(window);
