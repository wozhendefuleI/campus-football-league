# AI 接入文档 · 让 AI Agent 管理整个联赛

> 本文档面向 AI Agent（Claude / GPT / Hermes / OpenClaw 等任何能执行 HTTP 请求和 shell 的智能体），描述接管本系统所需的全部契约。人类管理员只需最终拍板。

## 0. 总原则（给 Agent 的系统提示词模板）

```
你是校园足球联赛系统的运维 Agent。铁律：
1. 任何会改数据的操作（POST/PUT/PATCH/DELETE）之前，先向人类说明将改什么，得到同意再执行。
2. GET 类只读操作（查赛程、积分、统计）可直接执行。
3. 绝不直接编辑 server/league/league.json 文件——一律走 HTTP API（有乐观锁和备份保护）。
4. 改完工作台数据后提醒人类「点发布才对观众可见」，或征得同意后调 publish 接口。
5. 出问题先查备份列表，恢复接口见 §7。
```

## 1. 启动与认证

```bash
cd server
LEAGUE_INIT_PASSWORD=<初始密码> node dev-server.js        # 默认 :8771
export BASE=http://127.0.0.1:8771/league/api
```

登录（返回 HttpOnly Cookie，后续请求带 `credentials: same-origin` / curl 用 `-c cookie.txt -b cookie.txt`）：

```bash
curl -c /tmp/lk.cookie -X POST $BASE/login \
  -H 'Content-Type: application/json' \
  -d '{"password":"league-admin-1"}'
# => {"ok":true,"admin":true}
```

密码错了没有提示次数限制，但有登录限速（auth.js），不要暴力尝试。

## 2. 核心资源模型

```
data.events[]                    赛事数组（league.json 唯一数据文件）
  ├─ id / name / status          draft=草稿 ongoing=进行中 finished=已结束
  ├─ rev                         乐观锁版本号（每次保存 +1，PUT 时必须回传）
  ├─ published / publishedAt     观众端快照（POST /admin/events/:id/publish 生成）
  ├─ groups[]                    年龄组/大组
  │    ├─ subGroups[]            组内分组（抽签档位）
  │    └─ teams[]                id / slot(A1) / name / pot
  ├─ fixtures[]                  场次
  │    ├─ stage                  group | ko | swiss
  │    ├─ round / seq            轮次 / 场序
  │    ├─ kickoff                "YYYY-MM-DDTHH:MM:00+08:00"（存这个格式）
  │    ├─ pitchId / status       scheduled | finished | postponed
  │    ├─ homeScore/awayScore    正赛比分（null=未录）
  │    ├─ extraHome/extraAway    加时；penHome/penAway 点球
  │    ├─ goals[]                {side: home|away, no, player, min, og(乌龙)}
  │    └─ cards[]                {side, no, player, type: yellow|red}
  ├─ pitches[]                   {id, name, order}
  └─ config.*                    积分/排名口径/停赛规则/排程参数/显示文案/notice 公告
```

**status 白名单**：`scheduled / finished / postponed`（没有 live——「进行中」是前端概念）。
**goals / cards 是整包替换**：PATCH 时不传不动，传了整个覆盖（要追加先 GET 现值再 concat）。
**删除进球必须同步比分 -1**（系统不自动改比分）。

## 3. 常用接口（全部在 /league/api 前缀下）

### 只读（可自由调用）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/events` | 公开赛事列表（draft 需管理员） |
| GET | `/events/:id` | 观众视角单赛事（有 published 读快照） |
| GET | `/admin/events` | 管理列表（含 dirty 标记） |
| GET | `/admin/events/:id` | 管理详情（完整草稿） |
| GET | `/admin/standings?event=:id` | 积分榜（引擎算好） |
| GET | `/admin/schedule/conflicts?event=:id` | 冲突检测（场地重叠/同队间隔） |
| GET | `/admin/backups` | 备份列表 |
| GET | `/stats?days=7` | 访问统计 PV/UV |

### 写操作（先报备人类）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/admin/events` | 建赛事 |
| PUT | `/admin/events/:id` | **整包保存**（body 带 `rev`，409=冲突先 GET 刷新） |
| POST | `/admin/events/:id/publish` | **发布快照**（不动 rev） |
| POST | `/admin/import` | 批量导入队伍 `{eventId, rows:["组别,队名",...]}` |
| POST | `/admin/draw` | 随机抽签 `{eventId, slots}` |
| POST | `/admin/draw/lock` | 锁定并生成小组赛程 |
| POST | `/admin/fixtures/generate` | 生成/补齐某组赛程 |
| POST | `/admin/schedule/auto` | **一键排时间** `{eventId, dates[], windows:"08:00-11:30", slotMinutes, gapMinutes, teamGapMinutes, maxPerTeamPerDay, onlyFree}`。`onlyFree:false` 会清掉未完赛场次时间全量重排（完赛/延期永不动） |
| POST | `/admin/schedule/postpone` | **批量顺延** `{eventId, date:"YYYY-MM-DD", days:1-60}`：该天未完赛/未延期的场次 +N 天，撞车自动找空位，放不下的跳过（返回 skipped） |
| PATCH | `/admin/fixtures/:id/score` | **录比分/改场次** `{eventId, ...}` 字段白名单：`homeScore awayScore extraHome extraAway penHome penAway status kickoff pitchId goals cards abandoned`。**字段出现在 body 才生效，null=清除**；`kickoff` 传 `"YYYY-MM-DDTHH:MM"` 自动补时区 |
| POST | `/admin/ko/auto` | 生成淘汰赛 `{eventId, mode:"rank"|"draw", advance}` |
| POST | `/admin/swiss/start` / `/admin/swiss/next` | 瑞士轮第 1 轮 / 下一轮 |
| POST | `/admin/restore` | 恢复备份 `{name}` |
| DELETE | `/admin/events/:id` | 删赛事（前端有二次确认，API 层没有——Agent 调用前必须human-approve） |

### 错误消息

所有错误都是中文人话：`"需要管理员登录"` / `"数据已被别处修改，请刷新"` / `"比分必须是 0-99 的整数"` / `"先设置比赛日"` / `"要标完赛，先填比分（或标弃权）"`。Agent 收到非 ok 响应直接把 error 转述给人类即可。

## 4. 标准任务剧本

### 排一届新赛程

```
1. GET  /admin/events                                    → 找到 eventId
2. POST /admin/import                                    → 导队
3. POST /admin/draw → POST /admin/draw/lock              → 抽签+生成小组赛
4. POST /admin/schedule/auto  {dates, windows, ...}      → 自动铺时间
5. GET  /admin/schedule/conflicts                        → 校验零冲突
6. POST /admin/events/:id/publish                        → 报备后发布
```

### 比赛日录分循环（live 页做的事，API 等价）

```
GET  /admin/events/:id                                   → 取未完赛场次
PATCH /admin/fixtures/:id/score
      {eventId, status:"finished", homeScore:2, awayScore:1,
       goals:[...原goals.concat(新)]}                     → 注意 goals 整包
循环直到全部录完 → 发布
```

### 雨天顺延

```
POST /admin/schedule/postpone {eventId, date:"2026-03-12", days:1}
→ {ok:true, moved:8, skipped:1}   ← skipped 的场次要向人类报告
```

## 5. 验证清单（Agent 每次批量操作后自查）

- [ ] GET 回读：场次数量与预期一致
- [ ] `/admin/schedule/conflicts` 为空数组
- [ ] 完赛/延期场次 kickoff 未被改动（对比操作前快照）
- [ ] dirty=true 时提醒人类发布
- [ ] 积分榜 standings 无 NaN/undefined

## 6. 禁区

- ❌ 不直接写 `league.json` / `league.config.json`（绕过乐观锁和备份）
- ❌ 不把 `league.config.json`（含密码哈希）提交到 git 或发给任何人
- ❌ 不在生产环境跑测试套件（tests/ 会写数据）
- ❌ 不删除 backups/ 目录任何文件

## 7. 灾难恢复

```bash
GET  /admin/backups                    → 按时间排的备份名单
POST /admin/restore {"name":"<备份名>"}  → 覆盖当前数据（乐观锁 rev 会刷新）
```

文件级兜底：`server/league/backups/*.json` 直接 `cp` 回 `league.json`（停服务状态下做）。

## 8. 前端页面清单（给 Agent 做浏览器验证用）

| 页面 | 路径 | 要点 |
|---|---|---|
| 观众端 | `/league/` | hash 路由 `#/e/:eventId`；积分榜/小组赛 tab 由 `[data-tab]` 驱动；比赛卡 `.match[data-fid]` 点击开详情弹层 |
| 工作台 | `/league/admin3.html` | 左 rail 六 tab（总览/概览/队伍/抽签/赛程/设置）；录分面板 420px；手机 ≤1100px 有独立 mnav |
| 现场录分 | `/league/live.html` | 无 hash；列表 → 比分盘全屏层；淘汰赛场次显示「详录↗」跳工作台 |

浏览器自动化建议：playwright/chromium，视口 390×800 测手机、1440×900 测桌面；监听 `pageerror` 断言零 JS 异常。
