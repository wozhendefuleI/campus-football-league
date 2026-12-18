'use strict';
/* 本地开发服务：8771 端口。前端静态文件来自 web/，API 走 /league/api。
   默认 LEAGUE_OPEN=1（免密演示模式）；要启用密码认证，删掉下面的环境变量即可。 */
var http = require('http');
var fs = require('fs');
var path = require('path');
process.env.LEAGUE_OPEN = process.env.LEAGUE_OPEN || '1';
var handler = require('./league/router');
var accesslog = require('./league/accesslog');

var PORT = process.env.PORT || 8771;
var STATIC_DIR = path.join(__dirname, 'web');
if (!fs.existsSync(STATIC_DIR)) STATIC_DIR = path.join(__dirname, '..', 'proto');
var MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml'
};

function serveStatic(req, res) {
  var rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel.indexOf('/league/') === 0) rel = rel.slice(7); /* 本地也能用 /league/xxx.html 这种线上路径 */
  if (rel === '/') rel = '/index.html';
  var file = path.join(STATIC_DIR, rel);
  if (file.indexOf(STATIC_DIR) !== 0) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, function (err, buf) {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

var server = http.createServer(function (req, res) {
  if (req.url.indexOf('/league') === 0) accesslog.middleware(req, res); /* 本地也记日志，跟线上一致 */
  if (req.url === '/league/api' || req.url.indexOf('/league/api/') === 0 || req.url.indexOf('/league/api?') === 0) return handler(req, res); /* /league/api.js 是静态文件，别当接口 */
  serveStatic(req, res);
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', function () {
    var auth = require('./league/auth');
    var cfg = auth.ensureConfig();
    console.log('赛事后端 dev server: http://127.0.0.1:' + PORT + '/league/api');
    if (cfg.__initialPassword) console.log('初始管理员密码: ' + cfg.__initialPassword);
  });
}

module.exports = { server: server, PORT: PORT };

