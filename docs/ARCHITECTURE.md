# 架构 · 给二次开发者

## 总体形态

```
server/
  dev-server.js          零依赖 HTTP 服务（Node 内置 http/fs/path），:8771
  league/                赛事后端（全部纯内置模块）
    router.js            全部 REST 接口（一个 main(req,res) 手动路由）
    store.js             league.json 读写：tmp+rename 原子写、写队列、分层备份
    auth.js              scrypt 密码哈希、HttpOnly token、登录限速
    engine.js            积分/排名/射手榜（FIFA 口径，纯函数）
    accesslog.js         应用层访问日志（res.on finish，坏了自己吞，绝不影响业务）
    reset-password.js    CLI 改密
  web/                   前端（无构建、无框架、无 npm）
    index.html + app.js  观众端（hash 路由，30s 轮询）
    admin3.html+js       管理工作台（IIFE + S 状态对象 + render() 按 tab 分发）
    draw.html + js       领队抽签页
    live.html + js       手机现场录分
    api.js               前端 API 适配层（全部请求走这里）
    mock.js              本地假数据回落（后端不可用时 demo）
    compat.js            旧浏览器兼容垫片
  tests/                 回归套件（node + playwright/python）
```

## 关键机制

### 草稿 / 发布双态
`event.published` 是 `PUB_FIELDS = [name, startDate, endDate, venue, accessCode, config, pitches, groups, fixtures]` 的浅快照。观众端 `GET /events/:id` 走 `liveOf()`：有 published 用 published，没有才回落本体。发布 = 重新快照 + `publishedRev++`（**不动 rev**，否则工作台会误报冲突）。`dirty` = 草稿与快照的 JSON 串比较。

### 乐观锁
`event.rev` 每次保存 +1；`PUT /admin/events/:id` 必须回传当前 rev，不匹配返回 409。防两个窗口互踩。

### 原子写与备份
写 `league.json`：串行队列 → 写临时文件 → `fs.renameSync`。分层备份：import/draw/publish/restore/delete/init 触发永久备份，其余滚动（保留 200 份）。恢复 = 从备份文件 copy 回来 + rev 刷新。

### 访问统计
nginx 只能看到反代流量，直连端口的看不到——所以日志记在应用层（`app.use('/league', accesslog.middleware)`），按天写 `league/access/YYYY-MM-DD.log`，TAB 分隔，异常全吞。

### 自动排程算法
`pitchBusy[date|pitch]` 与 `teamBusy[date|team]` 各存**区间数组**，`fits(map, key, s, e, pad)` 判 `s < en+pad && st < e+pad`（含 padding 的区间重叠判定）。排序：小组赛按 round/seq 在前，淘汰赛排后。`onlyFree:false` 全量重排时**完赛/延期场次绝不动**。

## 数据文件

| 文件 | 内容 | 进 git？ |
|---|---|---|
| `league.json` | 全部赛事数据 | ❌（.gitignore，含真实学生信息） |
| `league.config.json` | 密码哈希 + 会话 token | ❌（.gitignore，凭据） |
| `league/backups/` | 自动备份 | ❌ |
| `league/access/` | 访问日志 | ❌ |

## 二次开发建议

- 加接口：在 `router.js` 的 `main()` 里按现有 `if (seg[0] === 'xxx' ...)` 模式追加；错误 `throw new Error('中文消息')` 会自动映射成响应
- 加前端页面：参考 `live.html`（单文件内联 CSS + 独立 js + 复用 api.js），不引入构建链
- 改 admin3.js 后必须同步改 `admin3.html` 里 `<script src="admin3.js?v=...">` 的版本参数（服务器发 `Cache-Control: no-cache`，`?v=` 是 revalidate 用）
- 组件内部 CSS 类名带父级前缀（`.slot2 .v`），不要用 `empty/hidden/active` 这类裸名（历史上撞过全局样式，卡片被撑高 89px）
- 修改后跑 `node tests/api.test.js`（21 项回归）

## 已知边界

- 淘汰赛详细比分（加时/点球）只在管理工作台面板录入，live 速录页跳转工作台处理
- 停赛规则是展示层提示，不锁录入
- 单文件 JSON 在几百场规模下完全够用；上千场建议先做分赛事拆文件
