# ⚽ Campus Football League（校园足球联赛赛事站）

零依赖、单进程、AI 友好的校级足球联赛全流程管理系统：**工作台（赛程/抽签/录比分）+ 观众端（积分榜/赛程/射手榜）+ 领队抽签页 + 手机现场速录**，一套 Node 内置模块搞定，`npm install` 都不需要。

> 从一所小学的真实班级联赛系统中整理开源。生产环境跑过整届 6 年龄组 × 8 队 × 单败淘汰的完整赛程。

![Node](https://img.shields.io/badge/node-%E2%89%A518-green) ![deps](https://img.shields.io/badge/dependencies-0-brightgreen) ![license](https://img.shields.io/badge/license-MIT-blue)

---

## ✨ 功能总览

| 端 | 功能 |
|---|---|
| **管理工作台**（admin3） | 赛事创建 / 队伍批量导入 / 分组抽签（随机+分档+手工） / 赛程编排（待排池 + 拖拽 + 一键排时间多时段重排 + 批量顺延 + 冲突检测 + CSV 导入导出） / 录比分（进球明细 / 红黄牌 / 加时点球 / 弃权） / 淘汰赛自动生成（排名交叉 / 随机） / 瑞士轮 / 积分榜 FIFA 口径 / 草稿-发布双态 / 设置 9 分区 / 访问统计 |
| **观众端**（index） | 积分榜 / 赛程（按时间场地、按轮次） / 射手榜 / 球队 / 淘汰赛自动聚焦 / 30 秒自动刷新 / iCal 订阅 / 打印与截图模式 / 赛事公告条 / 访问口令门 |
| **领队抽签页**（draw） | 各组教练自助抽签，落位实时亮灯 |
| **手机现场录分**（live） | 大按钮比分盘，进球人名速记，保存自动跳下一场，比赛日站场边 10 秒录一场 |

### 数据安全设计（校级生产验证过的几层保险）

- **草稿 / 发布双态**：工作台所有改动先进草稿，点「发布」才同步观众端快照——家长永远不会看到改一半的赛程
- **乐观锁**：`rev` 机制防多窗口互踩
- **原子写**：临时文件 + rename，写队列串行化，断电不留半个 JSON
- **分层备份**：导入 / 抽签 / 发布 / 恢复等关键动作自动永久备份
- **停赛提示**：按「累计 N 黄停 1 场 / 红牌停 N 场」规则聚合展示（展示层，不锁录入）

## 🚀 快速开始

要求：Node ≥ 18（纯内置模块，**零 npm 依赖**）。

```bash
git clone https://github.com/wozhendefuleI/campus-football-league.git
cd campus-football-league/server

# 载入合成示例赛事（示例杯·三年级联赛，12 场含完赛/进球/红黄牌——全部为虚构内容）
cp league.sample.json league.json

node dev-server.js
# ✅ http://127.0.0.1:8771  免密演示模式，直接打开工作台
```

> **密码说明**：默认 `LEAGUE_OPEN=1` 免密演示。要启用密码认证：删掉 `dev-server.js` 里的
> `process.env.LEAGUE_OPEN` 那一行，再设 `LEAGUE_INIT_PASSWORD=你的密码` 启动（或首启后用
> `node league/reset-password.js 新密码` 重置）。

| 页面 | 地址 |
|---|---|
| 观众端 | `/league/` |
| 管理工作台 | `/league/admin3.html`（用初始密码登录） |
| 手机现场录分 | `/league/live.html`（同一密码） |
| 领队抽签 | 从工作台「抽签」页生成链接 |

内置一份**合成示例赛事**（示例杯·三年级班级联赛，12 场含完赛比分/进球/红黄牌），登录后左上角切换赛事即可体验全部功能。

### 生产部署（任意 Linux 服务器）

```bash
# systemd 服务示例见 docs/DEPLOY.md
LEAGUE_INIT_PASSWORD=你的密码 node server/dev-server.js --port 8765
```

推荐套一层 nginx 反代（见 docs/DEPLOY.md）。数据全部存在 `server/league/league.json` 单文件里，`cp` 一下就是完整备份；也可以直接用系统自带的分层备份接口。

## 📖 文档

| 文档 | 内容 |
|---|---|
| [docs/GUIDE.md](docs/GUIDE.md) | 使用说明：从建赛到颁奖的完整操作手册 |
| [docs/AI.md](docs/AI.md) | **AI 接入文档**：把整个系统交给 AI Agent 管理的接口契约 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 架构与数据模型：给二次开发者 |
| [docs/DEPLOY.md](docs/DEPLOY.md) | 生产部署：systemd + nginx + HTTPS |

## 🧪 测试

```bash
cd server
node tests/api.test.js          # 后端 API 回归 21 项
python tests/schema.test.py     # 数据结构校验（需 playwright）
```

## 🤖 为什么「AI 友好」？

这套系统从第一天起就是「AI 当运维」设计的：

- 零依赖单文件数据 → AI 读写无顾虑
- 全部接口 REST 风格、错误消息是中文人话 → Agent 容错强
- 乐观锁 + 自动备份 → AI 误操作有回头路
- 详细的接口契约文档（docs/AI.md）→ 直接喂给任何 Agent

实际案例：一所小学的整届联赛由 AI Agent 完成了排赛程、录比分、发布、回滚全部操作，人类只负责点「发布」前的确认。

## 📄 License

[MIT](LICENSE) —— 拿去用，别忘了改掉示例里的队名和人名（都是合成的，但你的学生值得真名 🙂）

## ⚠️ 隐私提醒

本仓库不含任何真实个人信息：示例数据中的「学校 / 队名 / 学生姓名」全部为合成内容。**你部署后录入的真实学生数据存在 `server/league/` 目录，该目录已在 `.gitignore` 中——请勿把生产数据提交到公开仓库。**
