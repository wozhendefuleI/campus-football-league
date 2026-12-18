'use strict';
/* 赛事站访问日志（零依赖）
   - 按天一个文件：<本目录>/access/YYYY-MM-DD.log，一行一次请求
   - 字段用 TAB 分隔：ISO时间 \t IP \t 方法 \t 路径 \t 状态 \t 耗时 \t 设备 \t Referer
   - 只记 /league 下的请求（页面 + API），不记请求体/响应体
   - 任何异常一律吞掉：日志坏了绝不影响业务 */
var fs = require('fs');
var path = require('path');

var DIR = path.join(__dirname, 'access');
var MAX_FILE = 8 * 1024 * 1024; /* 单日超过 8MB 停写，防刷盘 */
var KEEP_DAYS = 400;

function pad(n) { return (n < 10 ? '0' : '') + n; }

function localTime(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function dayKey(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function ensureDir() {
  try { if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
}

function cleanIp(ip) {
  ip = String(ip || '');
  if (ip.indexOf('::ffff:') === 0) ip = ip.slice(7);
  return ip || '-';
}

function device(ua) {
  ua = String(ua || '');
  if (!ua || ua === '-') return 'none';
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/i.test(ua)) return 'win';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/bot|crawler|spider|scrapy|curl|wget|python|java|scan/i.test(ua)) return 'bot';
  return 'other';
}

function writeLine(line) {
  try {
    ensureDir();
    var f = path.join(DIR, dayKey() + '.log');
    var st = null;
    try { st = fs.statSync(f); } catch (e) { st = null; }
    if (st && st.size > MAX_FILE) return;
    fs.appendFile(f, line, function () { });
  } catch (e) { }
}

/* Express 中间件：挂 app.use('/league', mw) */
function middleware(req, res, next) {
  var start = Date.now();
  var done = false;
  function finish() {
    if (done) return;
    done = true;
    try {
      var url = String(req.originalUrl || req.url || '');
      var p = url.split('?')[0];
      var sock = (req.socket && req.socket.remoteAddress) || (req.connection && req.connection.remoteAddress);
      var h = req.headers || {};
      writeLine([
        localTime(),
        cleanIp(sock),
        req.method || 'GET',
        p,
        res.statusCode || 0,
        (Date.now() - start) + 'ms',
        device(h['user-agent']),
        String(h.referer || '-').slice(0, 120)
      ].join('\t') + '\n');
    } catch (e) { }
  }
  try { res.on('finish', finish); res.on('close', finish); } catch (e) { }
  if (typeof next === 'function') { try { next(); } catch (e) { } }
}

/* 纯 http 服务可用：handler 后在同一个 tick 里调用，效果同 middleware */
function wrap(req, res) { middleware(req, res, null); }

function isPage(p) {
  if (p.indexOf('/league') !== 0) return false;
  if (p.indexOf('/league/api') === 0) return false;
  return /\.html?$/.test(p) || p === '/league' || p === '/league/';
}

function listFiles() {
  try {
    ensureDir();
    return fs.readdirSync(DIR).filter(function (f) { return /^\d{4}-\d{2}-\d{2}\.log$/.test(f); }).sort();
  } catch (e) { return []; }
}

function readDay(day) {
  var out = { day: day, hits: 0, pv: 0, api: 0, ok: 0, uvs: {}, top: {}, devices: {} };
  var raw = '';
  try { raw = fs.readFileSync(path.join(DIR, day + '.log'), 'utf8'); } catch (e) { return out; }
  raw.split('\n').forEach(function (line) {
    if (!line) return;
    var f = line.split('\t');
    if (f.length < 6) return;
    var ip = f[1] || '-';
    var p = f[3] || '-';
    var st = +f[4] || 0;
    var dev = f[6] || 'other';
    out.hits++;
    if (st >= 400) return;
    out.ok++;
    if (ip !== '-') out.uvs[ip] = 1;
    out.devices[dev] = (out.devices[dev] || 0) + 1;
    if (isPage(p)) {
      out.pv++;
      out.top[p] = (out.top[p] || 0) + 1;
    } else if (p.indexOf('/league/api') === 0) {
      out.api++;
    }
  });
  out.uv = Object.keys(out.uvs).length;
  out.topPages = Object.keys(out.top).sort(function (a, b) { return out.top[b] - out.top[a]; }).slice(0, 6)
    .map(function (k) { return { path: k, pv: out.top[k] }; });
  out.deviceList = Object.keys(out.devices).sort(function (a, b) { return out.devices[b] - out.devices[a]; })
    .map(function (k) { return { device: k, n: out.devices[k] }; });
  delete out.uvs; delete out.top; delete out.devices;
  return out;
}

/* days：最近 N 天（含今天），返回最新的在前 */
function stats(days) {
  days = Math.max(1, Math.min(90, +days || 14));
  var files = listFiles();
  var picked = files.slice(Math.max(0, files.length - days)).reverse();
  var rows = picked.map(function (f) { return readDay(f.replace(/\.log$/, '')); });
  var sum = { days: rows.length, hits: 0, ok: 0, pv: 0, api: 0 };
  rows.forEach(function (r) { sum.hits += r.hits; sum.ok += r.ok; sum.pv += r.pv; sum.api += r.api; });
  return { dir: DIR, range: rows.length ? [rows[rows.length - 1].day, rows[0].day] : null, sum: sum, days: rows };
}

module.exports = { middleware: middleware, wrap: wrap, stats: stats, dir: DIR, dayKey: dayKey };
