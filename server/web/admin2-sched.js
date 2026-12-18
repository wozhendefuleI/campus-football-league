/* 赛程：日程表视图 + 右侧详情面板（依赖上下文注入） */
window.ADMIN = window.ADMIN || {};

window.ADMIN.makeSchedGrid = function (ctx) {
  function teamName(id) {
    if (!id) return '待定';
    var gs = (ctx.CUR && ctx.CUR.groups) || [];
    for (var i = 0; i < gs.length; i++) {
      var ts = gs[i].teams || [];
      for (var j = 0; j < ts.length; j++) if (ts[j].id === id) return ts[j].name;
    }
    return '待定';
  }
  function dayOf(f) { return f.kickoff ? String(f.kickoff).slice(0, 10) : '未排时间'; }
  function timeOf(f) { return f.kickoff ? String(f.kickoff).slice(11, 16) : ''; }
  function stageOf(f) {
    if (f.stage === 'ko') return f.third ? '季军赛' : ctx.stageLabel(ctx.CUR, f);
    return '小组赛 ' + (f.subGroupId || '') + ' · 第' + f.round + '轮';
  }

  function card(f) {
    var done = f.status === 'finished';
    var pp = f.status === 'postponed';
    return '<div class="mcard' + (done ? ' done' : '') + (pp ? ' pp' : '') + '" data-fid="' + f.id + '">' +
      '<div class="row1"><span>' + ctx.esc(teamName(f.homeTeamId)) + '</span>' +
      (f.homeScore != null ? '<b>' + f.homeScore + '</b>' : '') + '</div>' +
      '<div class="row1"><span>' + ctx.esc(teamName(f.awayTeamId)) + '</span>' +
      (f.awayScore != null ? '<b>' + f.awayScore + '</b>' : '') + '</div>' +
      '<div class="meta">' + (timeOf(f) ? timeOf(f) + ' · ' : '') + stageOf(f) +
      (pp ? ' · <span style="color:var(--warn)">延期</span>' : '') + '</div></div>';
  }

  function gridHtml() {
    var g = ctx.CUR.groups[ctx.groupIdx()];
    var fx = (ctx.CUR.fixtures || []).filter(function (f) { return f.groupId === g.id; });
    if (!fx.length) {
      return '<div class="empty3"><i></i><div>这个组还没有赛程</div>' +
        '<button class="btn" id="goDraw">去抽签</button></div>';
    }
    var pitches = (ctx.CUR.pitches || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    if (!pitches.length) pitches = [{ id: '', name: '未设场地' }];
    var days = [];
    fx.forEach(function (f) { var d = dayOf(f); if (days.indexOf(d) < 0) days.push(d); });
    days.sort(function (a, b) { return a === '未排时间' ? 1 : (b === '未排时间' ? -1 : (a < b ? -1 : 1)); });

    var html = '<div class="grid3"><div class="ghead"><div>日期</div>' +
      pitches.map(function (p) { return '<div>' + ctx.esc(p.name) + '</div>'; }).join('') + '</div>';
    days.forEach(function (d) {
      html += '<div class="grow"><div class="dcell">' + (d === '未排时间' ? '未排时间' : d) + '</div>';
      pitches.forEach(function (p) {
        var list = fx.filter(function (f) { return dayOf(f) === d && (f.pitchId || '') === (p.id || ''); })
          .sort(function (a, b) { return (a.kickoff || '') < (b.kickoff || '') ? -1 : 1; });
        html += '<div class="cell">' + (list.length ? list.map(card).join('') : '') + '</div>';
      });
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  function sideHtml() {
    var fx = (ctx.CUR.fixtures || []);
    var f = fx.filter(function (x) { return x.id === ctx.state.sel; })[0];
    if (!f) {
      return '<h3>比赛详情</h3><div class="empty3"><i></i><div>点左侧任意一场比赛</div>' +
        '<div class="hint">在这里改比分、场地、时间</div></div>';
    }
    var pitches = (ctx.CUR.pitches || []);
    var canEdit = f.stage !== 'ko' || true;
    return '<h3>' + ctx.esc(teamName(f.homeTeamId)) + ' vs ' + ctx.esc(teamName(f.awayTeamId)) + '</h3>' +
      '<div class="kv"><span>阶段</span><b>' + stageOf(f) + '</b></div>' +
      '<div class="field"><span>比分</span><div class="row">' +
      '<input type="number" id="sHome" class="in3" value="' + (f.homeScore == null ? '' : f.homeScore) + '">' +
      '<span class="hint">:</span>' +
      '<input type="number" id="sAway" class="in3" value="' + (f.awayScore == null ? '' : f.awayScore) + '">' +
      '</div></div>' +
      '<div class="field"><span>加时</span><div class="row">' +
      '<input type="number" id="sExH" class="in3" value="' + (f.extraHome == null ? '' : f.extraHome) + '">' +
      '<span class="hint">:</span>' +
      '<input type="number" id="sExA" class="in3" value="' + (f.extraAway == null ? '' : f.extraAway) + '">' +
      '</div></div>' +
      '<div class="field"><span>点球</span><div class="row">' +
      '<input type="number" id="sPenH" class="in3" value="' + (f.penHome == null ? '' : f.penHome) + '">' +
      '<span class="hint">:</span>' +
      '<input type="number" id="sPenA" class="in3" value="' + (f.penAway == null ? '' : f.penAway) + '">' +
      '</div></div>' +
      '<div class="field"><span>弃权</span><select id="sAban" class="in3" style="width:100%">' +
      [['', '无'], ['home', '主队弃权'], ['away', '客队弃权']].map(function (o) {
        return '<option value="' + o[0] + '"' + ((f.abandoned || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><span>时间</span><input type="datetime-local" id="sKick" class="in3" style="width:100%" value="' + (f.kickoff ? String(f.kickoff).slice(0, 16) : '') + '"></div>' +
      '<div class="field"><span>场地</span><select id="sPitch" class="in3" style="width:100%">' +
      '<option value="">未定</option>' +
      pitches.map(function (p) { return '<option value="' + p.id + '"' + (f.pitchId === p.id ? ' selected' : '') + '>' + ctx.esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><span>状态</span><div class="row">' +
      '<label class="hint row" style="gap:6px"><input type="checkbox" id="sFin"' + (f.status === 'finished' ? ' checked' : '') + '> 完赛</label>' +
      '<label class="hint row" style="gap:6px"><input type="checkbox" id="sPp"' + (f.status === 'postponed' ? ' checked' : '') + '> 延期</label>' +
      '</div></div>' +
      '<button class="btn primary" id="sSave" style="width:100%;margin-top:16px">保存这场</button>';
  }

  return { gridHtml: gridHtml, sideHtml: sideHtml };
};
