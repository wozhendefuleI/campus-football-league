'use strict';
/* 鉴权：scrypt 密码 + 随机会话 token（HttpOnly Cookie）+ 简单限速 */
var crypto = require('crypto');
var store = require('./store');

var TOKEN_TTL = 7 * 24 * 3600 * 1000;

function hashPassword(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  var h = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return salt + ':' + h;
}

function verifyPassword(pw, stored) {
  if (!stored || stored.indexOf(':') < 0) return false;
  var parts = stored.split(':');
  try {
    var h = crypto.scryptSync(String(pw), parts[0], 32);
    var b = Buffer.from(parts[1], 'hex');
    return h.length === b.length && crypto.timingSafeEqual(h, b);
  } catch (e) { return false; }
}

function ensureConfig() {
  var cfg = store.readConfig();
  if (cfg && cfg.passwordHash) return cfg;
  var initial = process.env.LEAGUE_INIT_PASSWORD || crypto.randomBytes(6).toString('hex');
  cfg = {
    passwordHash: hashPassword(initial),
    tokens: {},
    createdAt: new Date().toISOString()
  };
  store.writeConfig(cfg);
  cfg.__initialPassword = initial;
  return cfg;
}

function issueToken() {
  var cfg = store.readConfig();
  var t = crypto.randomBytes(32).toString('hex');
  cfg.tokens = cfg.tokens || {};
  var now = Date.now();
  Object.keys(cfg.tokens).forEach(function (k) { if (!cfg.tokens[k] || cfg.tokens[k] < now) delete cfg.tokens[k]; });
  cfg.tokens[t] = now + TOKEN_TTL;
  store.writeConfig(cfg);
  return t;
}

function checkToken(t) {
  if (!t) return false;
  var cfg = store.readConfig();
  if (!cfg || !cfg.tokens) return false;
  var exp = cfg.tokens[t];
  return !!exp && exp > Date.now();
}

function revokeToken(t) {
  var cfg = store.readConfig();
  if (cfg && cfg.tokens && cfg.tokens[t]) { delete cfg.tokens[t]; store.writeConfig(cfg); }
}

function parseCookies(header) {
  var out = {};
  String(header || '').split(';').forEach(function (kv) {
    var i = kv.indexOf('=');
    if (i < 0) return;
    var k = kv.slice(0, i).trim();
    var v = kv.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); }
    catch (e) { out[k] = v; }  // 畸形百分号编码：原样保留，绝不抛
  });
  return out;
}

function cookie(name, value, maxAgeSec) {
  var base = name + '=' + encodeURIComponent(value) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (maxAgeSec || 604800);
  if (process.env.LEAGUE_HTTPS === '1') base += '; Secure';
  return base;
}

/* 限速：只用于登录与写接口；定期清理过期键，防内存涨 */
var hits = {};
var lastSweep = 0;
function rateLimit(key, limit, windowMs) {
  var now = Date.now();
  if (now - lastSweep > 60000) {
    lastSweep = now;
    Object.keys(hits).forEach(function (k) { if (hits[k].until < now) delete hits[k]; });
  }
  var rec = hits[key];
  if (!rec || now > rec.until) { hits[key] = { n: 1, until: now + windowMs }; return true; }
  rec.n++;
  return rec.n <= limit;
}
function clearLimit(key) { delete hits[key]; }

module.exports = {
  hashPassword: hashPassword, verifyPassword: verifyPassword,
  ensureConfig: ensureConfig, issueToken: issueToken, checkToken: checkToken, revokeToken: revokeToken,
  parseCookies: parseCookies, cookie: cookie, rateLimit: rateLimit, clearLimit: clearLimit,
  TOKEN_TTL: TOKEN_TTL
};

