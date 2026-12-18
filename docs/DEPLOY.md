# 生产部署

## 单机运行（最简）

```bash
cd server
LEAGUE_INIT_PASSWORD=你的管理密码 PORT=8765 node dev-server.js
```

服务起来后 `http://服务器IP:8765` 即可访问。数据与备份都在 `server/league/` 内。

## systemd 服务

```ini
# /etc/systemd/system/football-league.service
[Unit]
Description=Campus Football League
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/football-league/server
Environment=LEAGUE_INIT_PASSWORD=换成你的密码
Environment=PORT=8765
ExecStart=/usr/bin/node dev-server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now football-league
sudo journalctl -u football-league -f        # 首次启动日志里有随机密码（若未设环境变量）
```

## nginx 反代 + HTTPS（可选）

```nginx
server {
    listen 80;
    server_name your.domain.com;
    location / {
        proxy_pass http://127.0.0.1:8765;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

HTTPS 用 certbot：`sudo certbot --nginx -d your.domain.com`。

> 国内服务器对外提供网站服务需完成 ICP 备案并在页面页脚标注备案号（本仓库发布版已移除原备案号，部署者按需自行添加在 `web/index.html` / `web/draw.html` 页脚）。

## 日常运维

| 操作 | 命令 |
|---|---|
| 备份数据 | `cp server/league/league.json backup/$(date +%F).json` |
| 改管理员密码 | `cd server && node league/reset-password.js 新密码` |
| 看访问统计 | 工作台 → 设置 → 访问统计（或 `GET /league/api/stats?days=7`） |
| 恢复备份 | 工作台 → 设置 → 备份与恢复（或 `POST /league/api/admin/restore`） |

## 更新版本

```bash
git pull
sudo systemctl restart football-league     # 纯前端改动可跳过重启
```

改了 `web/` 下 js/html 记得同步更新页面里的 `?v=` 版本参数（浏览器缓存）。
