/* 前端 API 适配层：所有与后端交互都走这里 */
(function (global) {
  var BASE = '/league/api';

  function req(method, path, body) {
    return fetch(BASE + path, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      credentials: 'same-origin',
      body: body ? JSON.stringify(body) : null
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        j.__status = r.status;
        return j;
      });
    }, function () {
      return { ok: false, __offline: true };
    });
  }

  function getEvent(id) {
    return req('GET', '/events/' + encodeURIComponent(id)).then(function (j) {
      if (j.ok) return j.data;
      return null;
    });
  }

  function adminEvent(id) {
    return req('GET', '/admin/events/' + encodeURIComponent(id)).then(function (j) {
      return j.ok ? j.event : null;
    });
  }

  var API = {
    /* 公开 */
    list: function () { return req('GET', '/events'); },
    getEvent: getEvent,
    access: function (eventId, code) { return req('POST', '/access', { eventId: eventId, code: code }); },
    board: function (eventId, groupId) {
      return req('GET', '/draw/board?event=' + encodeURIComponent(eventId) + '&group=' + encodeURIComponent(groupId || ''));
    },
    claim: function (payload) { return req('POST', '/draw/claim', payload); },
    koPreview: function (eventId, groupId, advance) { return req('GET', '/admin/ko/preview?event=' + encodeURIComponent(eventId) + '&group=' + encodeURIComponent(groupId) + '&advance=' + (advance || 0)); },
    standings: function (eventId) { return req('GET', '/admin/standings?event=' + encodeURIComponent(eventId)); },
    koBoard: function (eventId, groupId) { return req('GET', '/draw/ko/board?event=' + encodeURIComponent(eventId) + '&group=' + encodeURIComponent(groupId || '')); },
    koClaim: function (payload) { return req('POST', '/draw/ko/claim', payload); },

    /* 管理 */
    login: function (password) { return req('POST', '/login', { password: password }); },
    logout: function () { return req('POST', '/logout'); },
    adminList: function () { return req('GET', '/admin/events'); },
    adminEvent: adminEvent,
    createEvent: function (payload) { return req('POST', '/admin/events', payload); },
    saveEvent: function (ev) {
      return req('PUT', '/admin/events/' + encodeURIComponent(ev.id), {
        rev: ev.rev, name: ev.name, startDate: ev.startDate, endDate: ev.endDate,
        venue: ev.venue, status: ev.status, accessCode: ev.accessCode,
        config: ev.config, pitches: ev.pitches, groups: ev.groups, fixtures: ev.fixtures,
        publish: !!ev.publishedAt
      });
    },
    deleteEvent: function (id) { return req('DELETE', '/admin/events/' + encodeURIComponent(id)); },
    updateGroup: function (eventId, gid, patch) {
      return req('PUT', '/admin/groups/' + encodeURIComponent(gid), Object.assign({ eventId: eventId }, patch));
    },
    koConfig: function (eventId, cfg) {
      return req('PUT', '/admin/ko/config', Object.assign({ eventId: eventId }, cfg));
    },
    koApply: function (eventId, rule) {
      return req('POST', '/admin/ko/apply', { eventId: eventId, rule: rule });
    },    publish: function (id) { return req('POST', '/admin/events/' + encodeURIComponent(id) + '/publish', {}); },
    updateGroup: function (eventId, gid, patch) {
      return req('PUT', '/admin/groups/' + encodeURIComponent(gid), Object.assign({ eventId: eventId }, patch));
    },
    koConfig: function (eventId, cfg) {
      return req('PUT', '/admin/ko/config', Object.assign({ eventId: eventId }, cfg));
    },
    koApply: function (eventId, rule) {
      return req('POST', '/admin/ko/apply', { eventId: eventId, rule: rule });
    },    publish: function (id) { return req('POST', '/admin/events/' + encodeURIComponent(id) + '/publish', {}); },
    importTeams: function (eventId, rows) { return req('POST', '/admin/import', { eventId: eventId, rows: rows }); },
    scheduleAuto: function (eventId, cfg) { return req('POST', '/admin/schedule/auto', Object.assign({ eventId: eventId }, cfg || {})); },
    conflicts: function (eventId) { return req('GET', '/admin/schedule/conflicts?event=' + encodeURIComponent(eventId)); },
    koAuto: function (eventId, advance, mode, avoid, groupId) { return req('POST', '/admin/ko/auto', { eventId: eventId, advance: advance || 0, mode: mode || 'rank', avoidSameGroup: avoid, groupId: groupId || '' }); },
    swissStart: function (eventId, groupId, rounds) { return req('POST', '/admin/swiss/start', { eventId: eventId, groupId: groupId, rounds: rounds || 0 }); },
    swissNext: function (eventId, groupId) { return req('POST', '/admin/swiss/next', { eventId: eventId, groupId: groupId }); },
    draw: function (eventId, slots) { return req('POST', '/admin/draw', { eventId: eventId, slots: slots }); },
    lockDraw: function (eventId, groupId) { return req('POST', '/admin/draw/lock', { eventId: eventId, groupId: groupId }); },
    fillDraw: function (eventId, groupId) { return req('POST', '/admin/draw/fill', { eventId: eventId, groupId: groupId }); },
    exportUrl: function (eventId) { return BASE + '/admin/fixtures/export?event=' + encodeURIComponent(eventId); },
    importFixtures: function (eventId, rows) { return req('POST', '/admin/fixtures/import', { eventId: eventId, rows: rows }); },
    generateGroup: function (eventId, groupId) {
      return req('POST', '/admin/fixtures/generate', { eventId: eventId, groupId: groupId || '' });
    },    fixtures: function (payload) { return req('POST', '/admin/fixtures', payload); },
    score: function (eventId, fid, payload) {
      return req('PATCH', '/admin/fixtures/' + encodeURIComponent(fid) + '/score',
        Object.assign({ eventId: eventId }, payload));
    },
    backups: function () { return req('GET', '/admin/backups'); },
    restore: function (name) { return req('POST', '/admin/restore', { name: name }); },

    /* 工具 */
    offline: function () { return false; }
  };

  global.API = API;
})(window);





