/* 原型用假数据 + 积分榜计算（与将来 engine.js 同规则） */
(function (global) {
  var NAMES = {
    'U8 组': ['雷霆小将', '蓝鲸', '小火箭', '萤火虫', '小猎豹', '星河', '跳跳虎', '糖果'],
    'U10 组': ['猛虎', '闪电', '海燕', '黑马', '铁壁', '旋风', '阳光', '磐石'],
    'U12 组': ['猎鹰', '战狼', '赤焰', '极光', '雄狮', '疾风', '北斗', '山海'],
    'U14 组': ['银翼', '破晓', '烈马', '苍穹', '潮汐', '雷霆', '孤狼', '飓风'],
    'U16 组': ['天际', '暗夜', '狂澜', '驭风', '霜刃', '星火', '逐日', '远征'],
    'U18 组': ['龙腾', '玄武', '麒麟', '白鹿', '昆仑', '长风', '烈火', '镇岳']
  };
  var COLORS = ['#22d3ee', '#3b82f6', '#f59e0b', '#22c55e', '#a78bfa', '#f472b6', '#fb923c', '#38bdf8'];

  var seq = 0;
  function uid(p) { seq++; return p + '-' + ('000' + seq).slice(-3); }

  function rr4(t) {
    // 4 队单循环：3 轮 × 2 场
    return [
      [[0, 3], [1, 2]],
      [[0, 2], [3, 1]],
      [[0, 1], [2, 3]]
    ].map(function (rd, i) {
      return rd.map(function (m) { return { round: i + 1, h: t[m[0]], a: t[m[1]] }; });
    }).reduce(function (a, b) { return a.concat(b); }, []);
  }

  var PN = ['张伟', '李强', '王浩', '陈星', '刘洋', '周杰', '赵磊', '孙宇', '吴迪', '郑凯',
    '冯远', '蒋涛', '韩磊', '杨帆', '宋阳', '程浩', '罗宇', '梁晨', '谢飞', '唐斌'];
  var MN = ['张老师', '李老师', '王老师', '陈老师', '刘老师', '赵老师', '孙老师', '周老师'];
  var CN = ['王教练', '李教练', '陈教练', '周教练', '吴教练', '郑教练'];
  var ALLT = {};

  function buildEvent(name, status, opts) {
    opts = opts || {};
    var ev = {
      id: (opts && opts.id) || uid('e'), name: name, status: status,
      startDate: '2026-12-01', endDate: '2026-12-03',
      venue: '学校操场', note: '',
      accessCode: opts.accessCode === undefined ? '2026' : opts.accessCode,
      config: {
        points: { win: 3, draw: 1, loss: 0 },
        tieBreakers: ['headToHead', 'goalDiff', 'goalsFor', 'fewerAgainst', 'wins'],
        abandonScore: { winner: 3, loser: 0 },
        columns: { played: 1, win: 1, draw: 1, loss: 1, gf: 1, ga: 1, gd: 1, points: 1 },
        show: { pitch: 1, kickoff: 1, coach: 0, liveBadge: 1, roundName: 1, goals: 1, rules: 1, tieRank: 1 },
        extraTime: { enabled: true, minutes: 10, countInStandings: false },
        penalty: { enabled: true, countInStandings: true },
        stages: [
          { id: 'group', name: '小组赛', allowExtra: false, allowPen: false },
          { id: 'qf', name: '8 强', allowExtra: true, allowPen: true },
          { id: 'sf', name: '半决赛', allowExtra: true, allowPen: true },
          { id: 'final', name: '决赛', allowExtra: true, allowPen: true }
        ],
        rulesText: '小组赛每场 30 分钟（上下半场各 15 分钟）；常规时间打平则直接 3 轮点球决胜，点球进球不计入净胜球。胜 3 分、平 1 分、负 0 分。',
        labels: { footer: '校园足球赛组委会', roundPrefix: '第', roundSuffix: '轮' },
        theme: 'cyan', refreshSec: 30, maxScore: 99
      },
      pitches: [
        { id: 'p1', name: '1号场', order: 1 },
        { id: 'p2', name: '2号场', order: 2 },
        { id: 'p3', name: '操场东', order: 3 }
      ],
      groups: [], fixtures: [], audit: []
    };
    Object.keys(NAMES).forEach(function (gname, gi) {
      var gid = 'g-' + gi;
      var teams = NAMES[gname].map(function (n, ti) {
        var cnt = gi === 0 ? 5 : (gi < 3 ? 3 : 0);
        var players = [];
        for (var k = 0; k < cnt; k++) {
          players.push({ no: String(7 + k * 2), name: PN[(ti * 3 + k) % PN.length] });
        }
        var coaches = [{ name: CN[(ti + gi) % CN.length] }];
        if (gi === 0) coaches.push({ name: CN[(ti + 2) % CN.length] });
        var t = {
          id: 't-' + gi + '-' + ti, name: n, short: n.slice(0, 2),
          subGroupId: ti < 4 ? 'A' : 'B', seedRank: 0, order: ti + 1,
          color: COLORS[ti % COLORS.length],
          manager: MN[(ti + gi) % MN.length],
          coaches: coaches,
          players: players
        };
        ALLT[t.id] = t;
        return t;
      });
      ev.groups.push({
        id: gid, name: gname, order: gi + 1,
        advance: 2,
        subGroups: [{ id: 'A', name: 'A 组' }, { id: 'B', name: 'B 组' }],
        draw: { locked: true, at: '2026-11-28T10:00:00+08:00', seed: 20261201 },
        teams: teams
      });
      ['A', 'B'].forEach(function (sg) {
        var sub = teams.filter(function (t) { return t.subGroupId === sg; });
        rr4(sub).forEach(function (m, mi) {
          ev.fixtures.push({
            id: uid('m'), groupId: gid, subGroupId: sg,
            round: m.round, seq: mi + 1,
            homeTeamId: m.h.id, awayTeamId: m.a.id,
            pitchId: 'p' + ((mi % 3) + 1),
            kickoff: '2026-12-0' + (m.round + 1) + 'T' +
              ((8 + m.round) < 10 ? '0' : '') + (8 + m.round) + ':00:00+08:00',
            status: 'scheduled', homeScore: null, awayScore: null,
            stage: 'group',
            extraHome: null, extraAway: null, penHome: null, penAway: null,
            goals: [],
            abandoned: null, note: '', updatedAt: null
          });
        });
      });
    });

    // 造几种状态：U8 全结束、U10 部分结束、U12 有进行中
    var rnd = mulberry32(20261201);
    var SCORERS = ['张伟', '李强', '王浩', '陈星', '刘洋', '周杰', '赵磊', '孙宇', '吴迪', '郑凯'];
    ev.fixtures.forEach(function (f) {
      var gi = parseInt(f.groupId.split('-')[1], 10);
      var fill = gi === 0 ? 1 : gi === 1 ? 0.6 : gi === 2 ? 0.45 : 0;
      if (rnd() < fill) {
        f.status = 'finished';
        f.homeScore = Math.floor(rnd() * 4);
        f.awayScore = Math.floor(rnd() * 4);
        f.updatedAt = '2026-12-01T10:20:00+08:00';
        // 造进球记录
        var mk = function (side, n) {
          var tid = side === 'home' ? f.homeTeamId : f.awayTeamId;
          var tm = ALLT[tid] || {};
          var pl = (tm.players && tm.players.length) ? tm.players : null;
          for (var k = 0; k < n; k++) {
            var who = pl ? pl[Math.floor(rnd() * pl.length)]
              : { no: '', name: SCORERS[Math.floor(rnd() * SCORERS.length)] };
            f.goals.push({ side: side, player: who.name, no: who.no, min: 3 + Math.floor(rnd() * 27) });
          }
        };
        mk('home', f.homeScore);
        mk('away', f.awayScore);
        f.goals.sort(function (a, b) { return a.min - b.min; });
      }
    });
    // 造一场"平局→点球"的样板（U8 首场）
    var penDemo = ev.fixtures.filter(function (f) { return f.groupId === 'g-0'; })[0];
    if (penDemo) {
      penDemo.status = 'finished';
      penDemo.homeScore = 1; penDemo.awayScore = 1;
      penDemo.goals = [
        { side: 'home', player: '张伟', no: '9', min: 9 },
        { side: 'away', player: '陈星', no: '8', min: 21 }
      ];
    }
    // 造一场"决赛"（淘汰赛，不计入小组积分榜）
    var g0 = ev.groups[0];
    ev.fixtures.push({
      id: uid('m'), groupId: g0.id, subGroupId: '', round: 4, seq: 1, stage: 'final',
      homeTeamId: g0.teams[0].id, awayTeamId: g0.teams[4].id,
      pitchId: 'p1', kickoff: '2026-12-03T16:00:00+08:00',
      status: 'finished', homeScore: 2, awayScore: 2,
      extraHome: 0, extraAway: 0, penHome: 5, penAway: 4,
      goals: [
        { side: 'home', player: '张伟', no: '9', min: 6 },
        { side: 'away', player: '孙宇', no: '10', min: 14 },
        { side: 'home', player: '李强', no: '11', min: 22 },
        { side: 'away', player: '赵磊', no: '7', min: 28 }
      ],
      abandoned: null, note: '决赛 · 点球 5:4', updatedAt: null
    });
    var liveOne = ev.fixtures.filter(function (f) { return f.groupId === 'g-2' && f.status === 'scheduled'; })[0];
    if (liveOne) { liveOne.status = 'live'; liveOne.homeScore = 1; liveOne.awayScore = 0; }
    var ab = ev.fixtures.filter(function (f) { return f.groupId === 'g-0' && f.status === 'finished' && f.id !== penDemo.id; })[0];
    if (ab) { ab.abandoned = 'away'; ab.homeScore = 0; ab.awayScore = 0; ab.note = '客队弃权'; }

    if (opts.finished) {
      ev.status = 'ongoing';
      ev.fixtures.forEach(function (f) { if (f.status === 'scheduled') { f.status = 'finished'; f.homeScore = Math.floor(rnd() * 3); f.awayScore = Math.floor(rnd() * 3); } });
    }
    if (status === 'draft') { ev.status = 'draft'; }
    return ev;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------- 积分榜 ---------- */
  function standings(ev, gid, sgid) {
    var g = ev.groups.filter(function (x) { return x.id === gid; })[0];
    if (!g) return [];
    var teams = g.teams.filter(function (t) { return !sgid || t.subGroupId === sgid; });
    var rows = teams.map(function (t) {
      return { team: t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, ab: 0, rank: 0 };
    });
    var map = {};
    rows.forEach(function (r) { map[r.team.id] = r; });

    var fs = ev.fixtures.filter(function (f) {
      return f.groupId === gid && (!sgid || f.subGroupId === sgid) &&
        f.status === 'finished' && (f.stage || 'group') === 'group';
    });
    var P = (ev.config && ev.config.points) || { win: 3, draw: 1, loss: 0 };
    fs.forEach(function (f) {
      var h = map[f.homeTeamId], a = map[f.awayTeamId];
      if (!h || !a) return;
      var sc = effectiveScore(f, ev.config);
      if (f.abandoned === 'home') h.ab++;
      if (f.abandoned === 'away') a.ab++;
      var hs = sc.hs, as = sc.as;
      h.p++; a.p++; h.gf += hs; h.ga += as; a.gf += as; a.ga += hs;
      // 点球决胜：比分按常规/加时算，积分按胜负算
      var penWin = null;
      if (ev.config.penalty && ev.config.penalty.countInStandings &&
        f.penHome != null && f.penAway != null && f.penHome !== f.penAway) {
        penWin = f.penHome > f.penAway ? 'home' : 'away';
      }
      if (penWin === 'home' || (penWin === null && hs > as)) {
        h.w++; a.l++; h.pts += (P.win || 0); a.pts += (P.loss || 0);
      } else if (penWin === 'away' || (penWin === null && hs < as)) {
        a.w++; h.l++; a.pts += (P.win || 0); h.pts += (P.loss || 0);
      } else {
        h.d++; a.d++; h.pts += (P.draw || 0); a.pts += (P.draw || 0);
      }
    });
    rows.forEach(function (r) { r.gd = r.gf - r.ga; });

    // 相互战绩（mini table）：同分子集内部重算
    function miniStats(subset) {
      var ids = {};
      subset.forEach(function (r) { ids[r.team.id] = 1; });
      var m = {};
      subset.forEach(function (r) { m[r.team.id] = { pts: 0, gd: 0, gf: 0 }; });
      fs.forEach(function (f) {
        if (!ids[f.homeTeamId] || !ids[f.awayTeamId]) return;
        var sc = effectiveScore(f, ev.config);
        var penWin = null;
        if (ev.config.penalty && ev.config.penalty.countInStandings &&
          f.penHome != null && f.penAway != null && f.penHome !== f.penAway) {
          penWin = f.penHome > f.penAway ? 'home' : 'away';
        }
        m[f.homeTeamId].gf += sc.hs; m[f.homeTeamId].gd += sc.hs - sc.as;
        m[f.awayTeamId].gf += sc.as; m[f.awayTeamId].gd += sc.as - sc.hs;
        if (penWin === 'home' || (penWin === null && sc.hs > sc.as)) m[f.homeTeamId].pts += (P.win || 0);
        else if (penWin === 'away' || (penWin === null && sc.hs < sc.as)) m[f.awayTeamId].pts += (P.win || 0);
        else { m[f.homeTeamId].pts += (P.draw || 0); m[f.awayTeamId].pts += (P.draw || 0); }
      });
      return m;
    }

    var TB = (ev.config && ev.config.tieBreakers) || ['headToHead', 'goalDiff', 'goalsFor', 'fewerAgainst', 'wins'];
    var cmp = {
      goalDiff: function (x, y) { return y.gd - x.gd; },
      goalsFor: function (x, y) { return y.gf - x.gf; },
      fewerAgainst: function (x, y) { return x.ga - y.ga; },
      wins: function (x, y) { return y.w - x.w; }
    };
    rows.sort(function (x, y) {
      if (y.pts !== x.pts) return y.pts - x.pts;
      for (var i = 0; i < TB.length; i++) {
        var k = TB[i];
        if (k === 'headToHead') continue; // 见下方分组处理
        if (cmp[k]) { var d = cmp[k](x, y); if (d) return d; }
      }
      return x.team.order - y.team.order;
    });
    // headToHead：只对「同分且相邻」的组做一次小循环排序（不递归）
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
            var a = mm[x.team.id], b = mm[y.team.id];
            if (b.pts !== a.pts) return b.pts - a.pts;
            if (b.gd !== a.gd) return b.gd - a.gd;
            if (b.gf !== a.gf) return b.gf - a.gf;
            // 小循环仍平 → 继续用后续 tieBreakers
            for (var i = hIdx + 1; i < TB.length; i++) {
              if (cmp[TB[i]]) { var d = cmp[TB[i]](x, y); if (d) return d; }
            }
            return x.team.order - y.team.order;
          });
          for (var k2 = 0; k2 < subset.length; k2++) rows[i0 + k2] = subset[k2];
        }
        i0 = j;
      }
    }
    // 并列名次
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

  /* 有效比分：弃权按 config.abandonScore 折算；加时是否计入按 config.extraTime */
  function effectiveScore(f, cfg) {
    var hs = f.homeScore == null ? 0 : f.homeScore;
    var as = f.awayScore == null ? 0 : f.awayScore;
    if (cfg && cfg.extraTime && cfg.extraTime.countInStandings) {
      if (f.extraHome != null) hs += f.extraHome;
      if (f.extraAway != null) as += f.extraAway;
    }
    if (f.abandoned === 'home') { hs = 0; as = (cfg && cfg.abandonScore ? cfg.abandonScore.winner : 3); }
    if (f.abandoned === 'away') { as = 0; hs = (cfg && cfg.abandonScore ? cfg.abandonScore.winner : 3); }
    return { hs: hs, as: as };
  }

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var M = ('0' + (d.getMonth() + 1)).slice(-2);
    var D = ('0' + d.getDate()).slice(-2);
    var h = ('0' + d.getHours()).slice(-2);
    var m = ('0' + d.getMinutes()).slice(-2);
    return M + '-' + D + ' ' + h + ':' + m;
  }

  function teamName(ev, tid) {
    for (var i = 0; i < ev.groups.length; i++) {
      var t = ev.groups[i].teams.filter(function (x) { return x.id === tid; })[0];
      if (t) return t;
    }
    return { name: '?', short: '?', color: '#555' };
  }

  /* ============ 抽签存储（原型用 localStorage 模拟服务端） ============ */
  var DKEY = 'leaguedraft_v1';
  function draftAll() {
    try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; }
  }
  function draftSave(d) { localStorage.setItem(DKEY, JSON.stringify(d)); }
  function draftOf(evId) {
    var all = draftAll();
    if (!all[evId]) all[evId] = { group: {}, ko: {} };
    return all[evId];
  }
  function setDraft(evId, kind, teamId, slot) {
    var all = draftAll();
    if (!all[evId]) all[evId] = { group: {}, ko: {} };
    all[evId][kind][teamId] = slot;
    draftSave(all);
  }
  function clearDraft(evId, kind) {
    var all = draftAll();
    if (all[evId]) {
      if (kind) all[evId][kind] = {}; else delete all[evId];
      draftSave(all);
    }
  }
  /* slot 形如 A1（小组落位）或 K3（淘汰赛位次） */
  function applyDraft(ev) {
    var d = draftOf(ev.id);
    ev.groups.forEach(function (g) {
      g.teams.forEach(function (t) {
        if (d.group[t.id]) {
          t.slot = d.group[t.id];
          t.subGroupId = String(d.group[t.id]).charAt(0);
        }
      });
    });
    ev.koSlots = d.ko;
    return ev;
  }
  function slotOf(ev, teamId) {
    var out = null;
    ev.groups.forEach(function (g) {
      g.teams.forEach(function (t) { if (t.id === teamId && t.slot) out = t.slot; });
    });
    return out;
  }

  global.MOCK = {
    events: [
      buildEvent('2026 冬季校内足球赛', 'ongoing', { id: 'e-winter' }),
      buildEvent('2026 春季班级联赛', 'ongoing', { id: 'e-spring', finished: true }),
      buildEvent('2027 寒假邀请赛（筹备中）', 'draft', { id: 'e-draft' })
    ],
    standings: standings,
    effectiveScore: effectiveScore,
    teamName: teamName,
    draftOf: draftOf,
    setDraft: setDraft,
    clearDraft: clearDraft,
    applyDraft: applyDraft,
    slotOf: slotOf
  };
})(window);


