'use strict';
/* 重置管理员密码：node reset-password.js [新密码]
   不传密码则随机生成一个并打印。只在服务器本机执行（不走网页接口）。
   会同时清空所有已登录会话（旧 Cookie 立即失效）。 */
var crypto = require('crypto');
var store = require('./store');
var auth = require('./auth');

var pw = process.argv[2] || crypto.randomBytes(6).toString('hex');

var cfg = store.readConfig() || {};
cfg.passwordHash = auth.hashPassword(pw);
cfg.tokens = {};
cfg.resetAt = new Date().toISOString();
store.writeConfig(cfg);

console.log('✅ 管理员密码已重置');
console.log('   新密码: ' + pw);
console.log('   （已清空所有登录会话，旧页面需要重新登录）');
