/* 纯工具与阶段命名：无状态，可跨页面复用 */
window.ADMIN = window.ADMIN || {};

window.ADMIN.esc = function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

/* 轮次名称：按淘汰赛总轮次推出（4 队=半决赛/决赛，8 队=8强/半决赛/决赛） */
window.ADMIN.stageLabel = function stageLabel(ev, f) {
  if (f.third) return '季军赛';
  var ko = (ev.fixtures || []).filter(function (x) { return x.stage === 'ko' && !x.third && (!x.groupId || x.groupId === f.groupId); });
  var total = ko.reduce(function (m, x) { return Math.max(m, x.round); }, 1);
  var left = total - f.round;
  var lbl = (ev.config && typeof ev.config.showKoLabels === 'object') ? ev.config.showKoLabels : {};
  var show = !(ev.config && ev.config.showKoLabels === false);
  if (!show) return '第 ' + f.round + ' 轮';
  if (left === 0) return lbl.final === false ? '第 ' + f.round + ' 轮' : '决赛';
  if (left === 1) return lbl.semi === false ? '第 ' + f.round + ' 轮' : '半决赛';
  if (left === 2) return lbl.round8 === false ? '第 ' + f.round + ' 轮' : '8 强赛';
  return lbl.round16 === false ? '第 ' + f.round + ' 轮' : '16 强赛';
};


/* 设置视图（依赖上下文注入，避免闭包耦合） */
window.ADMIN.makeSettings = function (ctx) {
  return function tabConf() {
      if (!ctx.CUR) return '<div class="hint">先建赛事</div>';
      var c = ctx.CUR.config = ctx.CUR.config || {};
      var secs = [['rules', '比赛规则'], ['rank', '排名与纪律'], ['format', '赛制与编排'], ['show', '显示与文案'], ['pitch', '场地'], ['code', '访问口令']];
      var h = '<div class="setnav">' + secs.map(function (s) {
        return '<div class="s' + (ctx.state.setSec === s[0] ? ' on' : '') + '" data-set="' + s[0] + '">' + s[1] + '</div>';
      }).join('') + '</div>';
      var b = '';
      if (ctx.state.setSec === 'rules') {
        var p = c.points || { win: 3, draw: 1, loss: 0 };
        b = '<div class="grid2">' +
          '<label class="fld"><span>胜 / 平 / 负积分</span><div class="row"><input id="c-w" type="number" value="' + p.win + '"><input id="c-d" type="number" value="' + p.draw + '"><input id="c-l" type="number" value="' + p.loss + '"></div></label>' +
          '<label class="fld"><span>弃权判负比分</span><input id="c-ab" type="number" value="' + ((c.abandonScore || {}).winner || 3) + '"></label>' +
          '<label class="fld"><span>上下半场（分钟）</span><div class="row"><input id="c-h1" type="number" value="' + ((c.matchTime || {}).first || 25) + '"><input id="c-h2" type="number" value="' + ((c.matchTime || {}).second || 25) + '"></div></label>' +
          '<label class="fld"><span>中场休息（分钟）</span><input id="c-break" type="number" value="' + ((c.matchTime || {}).break || 5) + '"></label>' +
          '<label class="fld"><span>上场人数 / 换人</span><div class="row"><input id="c-on" type="number" value="' + ((c.players || {}).onField || 7) + '"><input id="c-sub" type="number" value="' + ((c.players || {}).subs || 5) + '"></div></label>' +
          '<label class="fld"><span>小组赛允许平局</span><label class="hint row" style="padding-top:6px"><input type="checkbox" id="c-drawallow"' + ((c.groupDrawAllowed !== false) ? ' checked' : '') + '> 允许</label></label>' +
          '</div>';
      } else if (ctx.state.setSec === 'rank') {
        var tb = c.tieBreakers || ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'];
        var map = { goalDiff: '小组总净胜球', goalsFor: '小组总进球数', headToHead: '相互战绩', fewerAgainst: '失球少', wins: '胜场多', fairPlay: '公平竞赛分', lots: '抽签' };
        b = tb.map(function (k, i) {
          return '<div class="lrow"><span class="tag gray">' + (i + 1) + '</span><span style="flex:1">' + (map[k] || k) + '</span>' +
            '<button class="btn sm ghost" data-tbup="' + i + '">↑</button><button class="btn sm ghost" data-tbdn="' + i + '">↓</button></div>';
        }).join('') + '<div class="hint" style="margin-top:8px">同分时从上往下比较。</div>';
      } else if (ctx.state.setSec === 'format') {
        var fmt = c.format || 'single';
        b = '<label class="fld"><span>赛制</span><select id="c-format">' +
          [['single', '单循环'], ['double', '双循环（主客）'], ['swiss', '瑞士轮']].map(function (o) {
            return '<option value="' + o[0] + '"' + (fmt === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select></label>';
        if (fmt === 'double') b += '<div class="hint">双循环：每组打主客两回合，场次翻倍。</div>';
        if (fmt === 'swiss') b += '<label class="fld"><span>瑞士轮轮次</span><input id="c-swiss" type="number" value="' + ((c.sched || {}).swissRounds || 4) + '"></label>';
        b += '<div class="grid2">' +
          '<label class="fld"><span>每队每天最多场次</span><input id="c-maxday" type="number" value="' + ((c.sched || {}).maxPerTeamPerDay || 2) + '"></label>' +
          '<label class="fld"><span>两场最小间隔（分钟）</span><input id="c-gap" type="number" value="' + ((c.sched || {}).gapMinutes || 60) + '"></label>' +
          '</div><div class="hint">这两条用于冲突检查，不会自动改你的排期。</div>';
      } else if (ctx.state.setSec === 'show') {
        b = '<label class="fld"><span>小组赛按什么展示</span><select id="c-view">' +
          [['round', '按轮次'], ['group', '按小组']].map(function (o) {
            return '<option value="' + o[0] + '"' + (((c.view || {}).groupStageBy || 'round') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select></label>' +
          '<div class="fld"><span>轮次名称（勾了才显示）</span><div class="row">' +
          ['round16', 'round8', 'semi', 'final'].map(function (k, i) {
            var label = ['16强', '8强', '半决赛', '决赛'][i];
            var lblObj = (c.showKoLabels && typeof c.showKoLabels === 'object') ? c.showKoLabels : {};
            var on = (lblObj[k] !== false);
            return '<label class="hint row"><input type="checkbox" data-lbl="' + k + '"' + (on ? ' checked' : '') + '> ' + label + '</label>';
          }).join('') + '</div></div>';
      } else if (ctx.state.setSec === 'pitch') {
        b = (ctx.CUR.pitches || []).map(function (p, i) {
          return '<div class="lrow"><span style="flex:1">' + ctx.esc(p.name) + '</span>' +
            '<button class="btn sm ghost" data-renp="' + i + '">改名</button>' +
            '<button class="btn sm danger" data-delp="' + i + '">删</button></div>';
        }).join('') + '<div style="margin-top:10px"><button class="btn sm" id="addPitch">＋ 增加场地</button></div>';
      } else {
        b = '<label class="fld"><span>访问口令（留空=关闭）</span><input id="c-code" value="' + ctx.esc(ctx.CUR.accessCode || '') + '"></label>' +
          '<div class="hint">老师打开观众端要先输这个口令。</div>';
      }
      h += '<div class="card wide"><div class="ch"><h2>设置</h2></div><div class="cb">' + b +
        '<div style="margin-top:12px"><button class="btn primary" id="confSave">保存</button></div></div></div>';
      return h;
    }
};


/* 队伍视图（上下文注入） */
window.ADMIN.makeTeams = function (ctx) {
    return function tabTeams() {
      if (!ctx.CUR) return '<div class="hint">先建赛事</div>';
      var gs = ctx.CUR.groups || [];
      var gi = ctx.groupIdx(), g = gs[gi];
      var h = '<div class="chips">' + gs.map(function (x, i) {
        return '<div class="chip' + (i === gi ? ' on' : '') + '" data-g="' + i + '">' + ctx.esc(x.name) + ' · ' + (x.teams || []).length + '</div>';
      }).join('') + '<div class="chip" id="addGroup">＋ 组别</div></div>';
      if (!g) return h + '<div class="card"><div class="cb"><div class="hint">还没有年龄组</div></div></div>';
  
      h += '<div class="card wide"><div class="ch"><h2>' + ctx.esc(g.name) + '</h2><span class="sub">' + (g.teams || []).length + ' 队</span></div><div class="cb">' +
        '<div class="row">' +
        '<button class="btn sm primary" id="addTeam">＋ 加队伍</button>' +
        '<button class="btn sm" id="impTeams">批量导入</button>' +
        '<button class="btn sm ghost" id="potToggle">' + (ctx.state.pots ? '关闭分档' : '开启分档') + '</button>' +
        '<button class="btn sm ghost" id="delGroup">删除该组</button></div>' +
        (ctx.state.pots ? '<div class="hint" style="margin-top:8px">分档用于抽签：先抽 A 档，每档每组各一支，避免强队扎堆。</div>' : '') +
        (g.teams || []).map(function (t, ti) {
          return '<div class="lrow"><span style="flex:1">' + ctx.esc(t.name) + '</span>' +
            (ctx.state.pots ? '<select data-pot="' + ti + '" style="width:66px"><option value="">无档</option>' +
              ['A', 'B', 'C', 'D'].map(function (p) { return '<option' + (t.pot === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select>' : '') +
            '<button class="btn sm ghost" data-ren="' + ti + '">改名</button>' +
            '<button class="btn sm danger" data-delt="' + ti + '">删</button></div>';
        }).join('') +
        '</div></div>';
      return h;
    }
};


/* 抽签视图（上下文注入） */
window.ADMIN.makeDraw = function (ctx) {
    return function tabDraw() {
      if (!ctx.CUR) return '<div class="hint">先建赛事</div>';
      var gs = ctx.CUR.groups || [], gi = ctx.groupIdx(), g = gs[gi];
      var h = '<div class="chips">' + gs.map(function (x, i) {
        return '<div class="chip' + (i === gi ? ' on' : '') + '" data-g="' + i + '">' + ctx.esc(x.name) + '</div>';
      }).join('') + '</div>';
      if (!g) return h + '<div class="card"><div class="cb"><div class="hint">还没有年龄组</div></div></div>';
  
      var locked = !!(g.draw && g.draw.locked);
      var placed = (g.teams || []).filter(function (t) { return !!t.slot; }).length;
      var result = '';
      var letters = {};
      (g.teams || []).forEach(function (t) { if (t.slot) letters[String(t.slot).charAt(0)] = 1; });
      var ls = Object.keys(letters).sort();
      if (ls.length) {
        result = '<div class="groups" style="margin-top:10px">' + ls.map(function (L) {
          return '<div class="grp"><h3>' + L + ' 组</h3>' + (g.teams || []).filter(function (t) { return t.slot && String(t.slot).charAt(0) === L; })
            .sort(function (a, b) { return String(a.slot).localeCompare(String(b.slot)); })
            .map(function (t) { return '<div class="g"><span>' + ctx.esc(t.slot) + '</span><span>' + ctx.esc(t.name) + '</span></div>'; }).join('') + '</div>';
        }).join('') + '</div>';
      }
  
      h += '<div class="card wide"><div class="ch"><h2>小组抽签</h2><span class="sub">' + ctx.esc(g.name) + ' · ' + (g.teams || []).length + ' 队 · 已分 ' + placed + '</span></div><div class="cb">' +
        '<div class="row">' +
        '<button class="btn sm primary" id="randDraw"' + (locked ? ' disabled' : '') + '>随机抽签</button>' +
        '<button class="btn sm" id="fillDraw"' + (locked ? ' disabled' : '') + '>补齐未抽</button>' +
        '<button class="btn sm ghost" id="clearDraw"' + (locked ? ' disabled' : '') + '>清空</button>' +
        '<button class="btn sm ' + (locked ? 'ghost' : 'primary') + '" id="lockDraw">' + (locked ? '解锁分组' : '锁定分组') + '</button></div>' +
        '<div class="row" style="margin-top:10px"><span class="hint">淘汰赛落位</span>' +
        '<select id="koSeed" style="width:auto">' +
        [['rank', '按排名交叉（自动生成）'], ['draw', '领队抽签落位']].map(function (o) {
          return '<option value="' + o[0] + '"' + ((((ctx.CUR.config.koRules || {}).mode) || 'rank') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        (ctx.state.pots ? '<div class="hint" style="margin-top:8px">按档位抽：先抽 A 档，每档每组各一支。</div>' : '<div class="hint" style="margin-top:8px">纯随机分组；想按档抽，去队伍页开启分档。</div>') +
        result +
        '<div class="fld" style="margin-top:12px"><span>领队抽签链接</span><div class="row">' +
        '<input readonly style="flex:1" id="drawUrl" value="' + ctx.esc(location.origin + '/league/draw.html?e=' + ctx.CUR.id + '&g=' + g.id) + '">' +
        '<button class="btn sm" id="copyUrl">复制</button></div></div>' +
        '</div></div>';
  
      /* 淘汰赛 */
      var groupFx = (ctx.CUR.fixtures || []).filter(function (f) { return f.stage !== 'ko' && f.groupId === g.id; });
      var groupLocked = !!(g.draw && g.draw.locked);
      var groupDone = groupLocked && groupFx.length > 0 && groupFx.every(function (f) { return f.status === 'finished'; });
      var remain = groupFx.filter(function (f) { return f.status !== 'finished'; }).length;
      var koFx = (ctx.CUR.fixtures || []).filter(function (f) { return f.stage === 'ko'; });
      var ko = (ctx.CUR.config && ctx.CUR.config.koRules) || {};
      var koMode = (ctx.CUR.config && ctx.CUR.config.koRules && ctx.CUR.config.koRules.mode) || 'rank';
      h += '<div class="card wide"><div class="ch"><h2>淘汰赛</h2><span class="sub">' + (groupDone ? '可生成' : '小组赛打完后才能生成') + '</span>' +
        (koFx.length ? '<span class="tag">已生成 ' + koFx.length + ' 场</span>' : '') + '</div><div class="cb">' +
        (groupDone ? '' : '<div class="hint warn">⚠ 小组赛还剩 ' + remain + ' 场没打完，生成会失败。</div>') +
        '<div class="row" style="margin:10px 0">' +
        '<span class="hint">每组出线</span><input type="number" id="advN" value="' + (g.advance || 2) + '" style="width:56px">' +
        '<select id="koMode" style="max-width:150px">' + [['rank', '按排名交叉'], ['draw', '重新抽签']].map(function (o) {
          return '<option value="' + o[0] + '"' + (koMode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>' +
        '<label class="hint row"><input type="checkbox" id="koAvoid"' + ((ko.avoidSameGroup !== false) ? ' checked' : '') + '> 同组回避</label>' +
        '</div>' +
        '<div class="row">' +
        '<button class="btn sm primary" id="koAuto">' + (koMode === 'draw' ? '生成淘汰赛（随机落位）' : '生成淘汰赛（按排名）') + '</button>' +
        '<button class="btn sm" id="koPrev">预览对阵</button>' +
        (koMode === 'draw' ? '<span class="hint" id="koProg">抽签进度加载中…</span>' +
          '<button class="btn sm" id="koLink">生成抽签链接</button>' +
          '<button class="btn sm ghost" id="koApply">生成赛程（按抽签结果）</button>' : '') +
        '</div>' +
        '<div id="koPrevBox"></div>' +
        (groupDone ? '' : '<div class="hint" style="margin-top:8px">小组赛一打完就能生成。</div>') +
        '</div></div>';
      return h;
    }
};


/* 赛程视图（上下文注入） */
window.ADMIN.makeSched = function (ctx) {
    return function tabSched() {
      if (!ctx.CUR) return '<div class="hint">先建赛事</div>';
      var gs = ctx.CUR.groups || [], gi = ctx.groupIdx(), g = gs[gi];
      var fx = (ctx.CUR.fixtures || []).filter(function (f) {
        if (ctx.state.filter === 'all') return true;
        if (ctx.state.filter === 'noTime') return !f.kickoff;
        if (ctx.state.filter === 'todo') return f.status !== 'finished';
        return true;
      });
      var chips2 = '<div class="chips">' + gs.map(function (x, i2) {
        return '<div class="chip' + (i2 === gi ? ' on' : '') + '" data-g="' + i2 + '">' + ctx.esc(x.name) + ' · ' + (x.teams || []).length + '</div>';
      }).join('') + '</div>';
      var h = chips2 + '<div class="chips">' + [['all', '全部'], ['todo', '未完赛'], ['noTime', '未排时间']].map(function (o) {
        return '<div class="chip' + (ctx.state.filter === o[0] ? ' on' : '') + '" data-f="' + o[0] + '">' + o[1] + '</div>';
      }).join('') + '</div>';
  
      h += '<div class="card wide"><div class="ch"><h2>批量与导出</h2></div><div class="cb">' +
        '<div class="row">' +
        '<button class="btn sm primary" id="saveSched">保存全部</button>' +
        '<button class="btn sm" id="autoSched">自动排时间</button>' +
        '<button class="btn sm ghost" id="expSched">导出赛程</button>' +
        '<button class="btn sm ghost" id="impSched">导入排期</button></div>' +
        '<div class="hint" style="margin-top:8px">自动排按「比赛日 / 起止时间 / 单场时长 / 场间间隔 / 每队每天上限」铺；也可以导出后在 Excel 排好再粘回来。</div></div></div>';
  
      var swFx = (ctx.CUR.fixtures || []).filter(function (f) { return f.stage === 'swiss'; });
      var swRounds = (ctx.CUR.config.sched && ctx.CUR.config.sched.swissRounds) || 4;
      var swLast = swFx.reduce(function (m, f) { return Math.max(m, f.round); }, 0);
      var swPending = swFx.filter(function (f) { return f.round === swLast && f.status !== 'finished'; }).length;
      h += '<div class="card wide"><div class="ch"><h2>瑞士轮</h2><span class="sub">' +
        (swFx.length ? ('第 ' + swLast + ' / ' + swRounds + ' 轮') : ('未开始 · 计划 ' + swRounds + ' 轮')) + '</span></div><div class="cb">' +
        '<div class="row">' +
        (swFx.length ? '<button class="btn sm primary" id="swNext"' + ((swPending || swLast >= swRounds) ? ' disabled' : '') + '>生成下一轮</button>'
          : '<button class="btn sm primary" id="swStart">开始瑞士轮（第1轮）</button>') +
        '</div><div class="hint" style="margin-top:8px">' +
        (swFx.length
          ? (swPending ? ('还有 ' + swPending + ' 场没录完，录完才能排下一轮')
            : (swLast >= swRounds ? '已达到设定的轮次数，瑞士轮结束' : '按当前排名配对，避开已经打过的对手'))
          : '每轮按当前排名配对，不打重复对手、不淘汰；轮次在「设置 → 赛制与编排」里调') +
        '</div></div></div>';
      if (!g) return h;
      var mine = fx.filter(function (f) { return f.groupId === g.id && f.stage !== 'ko'; });
      var byRound = {};
      mine.forEach(function (f) { (byRound[f.round] = byRound[f.round] || []).push(f); });
      var rounds = Object.keys(byRound).sort(function (a, b) { return a - b; });
      var body = rounds.map(function (rd) {
        var list = byRound[rd];
        var done = list.every(function (f) { return f.status === 'finished'; });
        return '<div class="sec' + (done ? '' : ' open') + '"><div class="sec-h" data-sec>第 ' + rd + ' 轮<span class="n">' + list.length + ' 场</span><span class="arw">▾</span></div><div class="sec-b">' +
          list.map(ctx.rowHtml).join('') + '</div></div>';
      }).join('') || '<div class="hint">该组还没有赛程，去抽签页锁定生成</div>';
      h += '<div class="card wide"><div class="ch"><h2>' + ctx.esc(g.name) + ' 小组赛</h2></div><div class="cb">' + body + '</div></div>';
  
      var ko = fx.filter(function (f) { return f.stage === 'ko'; });
      if (ko.length) {
        var rs = [];
        ko.forEach(function (f) { if (rs.indexOf(f.round) < 0) rs.push(f.round); });
        rs.sort(function (a, b) { return a - b; });
        var kb = rs.map(function (r) {
          var list = ko.filter(function (f) { return f.round === r && !f.third; });
          if (!list.length) return '';
          var done = list.every(function (f) { return f.status === 'finished'; });
          return '<div class="sec' + (done ? '' : ' open') + '"><div class="sec-h" data-sec>' + (list[0].third ? '三四名决赛' : ctx.stageLabel(ctx.CUR, list[0])) +
            '<span class="n">' + list.length + ' 场</span><span class="arw">▾</span></div><div class="sec-b">' + list.map(ctx.rowHtml).join('') + '</div></div>';
        }).join('');
        h += '<div class="card wide"><div class="ch"><h2>淘汰赛</h2></div><div class="cb">' + kb + '</div></div>';
      var thirdFx = ko.filter(function (f) { return f.third; });
      if (thirdFx.length) {
        h += '<div class="card wide"><div class="ch"><h2>三四名决赛</h2><span class="sub">半决赛负方</span></div><div class="cb">' +
          thirdFx.map(ctx.rowHtml).join('') + '</div></div>';
      }
      }
      return h;
    }
};
