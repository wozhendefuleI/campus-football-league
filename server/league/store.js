'use strict';
/* 数据层：单文件 JSON + 原子写 + 分层备份 + 串行写队列（无第三方依赖） */
var fs = require('fs');
var path = require('path');

var DIR = __dirname;
var DATA_FILE = path.join(DIR, 'league.json');
var BACKUP_DIR = path.join(DIR, 'backups');
var CONFIG_FILE = path.join(DIR, 'league.config.json');

var MAX_BACKUPS = 200;
var PERMANENT = { import: 1, draw: 1, publish: 1, restore: 1, delete: 1, init: 1 };

function ensureDirs() {
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function emptyData() { return { version: 2, events: [] }; }

var OLD_TB = ['headToHead', 'goalDiff', 'goalsFor', 'fewerAgainst', 'wins'];
var NEW_TB = ['goalDiff', 'goalsFor', 'headToHead', 'fewerAgainst', 'wins'];

function migrate(d) {
  if (!d || typeof d !== 'object') return emptyData();
  if (!Array.isArray(d.events)) d.events = [];
  // 口径迁移：旧默认排序（胜负关系在前）→ 国际足联口径（净胜球在前）
  (d.events || []).forEach(function (ev) {
    var tb = ev.config && ev.config.tieBreakers;
    if (Array.isArray(tb) && tb.join(',') === OLD_TB.join(',')) ev.config.tieBreakers = NEW_TB.slice();
  });
  d.version = d.version || 2;
  d.events.forEach(function (ev) {
    if (!Array.isArray(ev.groups)) ev.groups = [];
    if (!Array.isArray(ev.fixtures)) ev.fixtures = [];
    if (!Array.isArray(ev.audit)) ev.audit = [];
    if (!Array.isArray(ev.pitches)) ev.pitches = [];
  });
  return d;
}

function latestBackup() {
  try {
    var files = fs.readdirSync(BACKUP_DIR).filter(function (f) { return /\.json$/.test(f); });
    if (!files.length) return null;
    var best = null, bestT = -1;
    files.forEach(function (f) {
      try {
        var t = fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs;
        if (t > bestT) { bestT = t; best = f; }
      } catch (e) { }
    });
    return best ? path.join(BACKUP_DIR, best) : null;
  } catch (e) { return null; }
}

function read() {
  try {
    var raw = fs.readFileSync(DATA_FILE, 'utf8');
    return migrate(JSON.parse(raw));
  } catch (e) {
    var bk = latestBackup();
    if (bk) {
      try {
        var d = migrate(JSON.parse(fs.readFileSync(bk, 'utf8')));
        d.__recoveredFrom = path.basename(bk);
        return d;
      } catch (e2) { /* ignore */ }
    }
    return emptyData();
  }
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function backup(prefix) {
  ensureDirs();
  if (!fs.existsSync(DATA_FILE)) return null;
  var name = (prefix || 'auto') + '_' + stamp() + '.json';
  var target = path.join(BACKUP_DIR, name);
  try {
    fs.copyFileSync(DATA_FILE, target);
    var files = fs.readdirSync(BACKUP_DIR).filter(function (f) { return /\.json$/.test(f); }).sort();
    var temp = files.filter(function (f) { return !/^(import|draw|publish|restore|delete|init)_/.test(f); });
    var over = temp.slice(0, Math.max(0, temp.length - MAX_BACKUPS));
    over.forEach(function (f) { try { fs.unlinkSync(path.join(BACKUP_DIR, f)); } catch (e) { } });
  } catch (e) { /* 备份失败不阻断主流程 */ }
  return name;
}

function write(data) {
  ensureDirs();
  var tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

/* 串行写队列：所有修改走这里，避免读-改-写丢更新 */
var queue = Promise.resolve();
function update(fn, reason) {
  var run = queue.then(function () {
    var data = read();
    return Promise.resolve(fn(data)).then(function (result) {
      backup(reason);
      write(data);
      return result;
    });
  });
  queue = run.catch(function () { });
  return run;
}

/* ---- 配置文件（管理员密码哈希、token 表） ---- */
function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); }
  catch (e) { return null; }
}
function writeConfig(cfg) {
  var tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  fs.renameSync(tmp, CONFIG_FILE);
}

/* 从备份恢复：先校验、先备份当前、再原子写；与普通写走同一队列 */
function restoreFrom(name) {
  if (!/^[A-Za-z0-9_\-]+\\.json$/.test(String(name || ''))) return Promise.reject(new Error('bad name'));
  var src = path.join(BACKUP_DIR, String(name));
  var run = queue.then(function () {
    var raw = fs.readFileSync(src, 'utf8');
    var parsed = JSON.parse(raw);          // 非法 JSON 直接抛，不写盘
    var data = migrate(parsed);
    backup('restore');
    write(data);                            // tmp + rename，原子替换
    return true;
  });
  queue = run.catch(function () { });
  return run;
}

module.exports = {
  restoreFrom: restoreFrom,
  DATA_FILE: DATA_FILE, BACKUP_DIR: BACKUP_DIR, CONFIG_FILE: CONFIG_FILE,
  read: read, write: write, update: update, backup: backup,
  readConfig: readConfig, writeConfig: writeConfig,
  ensureDirs: ensureDirs, emptyData: emptyData, migrate: migrate
};


