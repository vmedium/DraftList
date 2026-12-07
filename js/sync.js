/*
 * sync.js: where the data lives.
 *
 *  - "local" mode (GitHub Pages, file://): settings + list are kept in this
 *    browser's localStorage, exactly as before.
 *  - "server" mode (served by the Draft List OBS plugin, or tools/devserver.py):
 *    one shared document lives on the local server. Every page (the OBS
 *    source, the OBS dock, a browser on this computer) loads it from /api/state, saves
 *    with PUT /api/state and hears other pages' changes on /api/events (SSE).
 *
 * Views (URL ?view=...):
 *  - overlay: what goes on stream. Display only: no gear, no settings, no
 *    editing, transparent page background, never writes.
 *  - control (default): the full editor.
 */
(function () {
  'use strict';

  var DL = window.DL;

  var m = /[?&]view=(overlay|control)\b/.exec(window.location.search);
  DL.view = m ? m[1] : 'control';
  DL.readOnly = DL.view === 'overlay';

  var sync = (DL.sync = {
    mode: 'local',
    clientId: Math.random().toString(36).slice(2) + Date.now().toString(36),
    rev: 0,
    connected: false
  });

  var localSaveSettings = DL.saveSettings;
  var localSaveState = DL.saveState;
  var pushTimer = null;
  var pushing = false;
  var pushAgain = false;

  function apiUrl(p) { return 'api/' + p; }

  // Fetch with a timeout (fetch has none of its own).
  function fetchT(url, opts, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, ms || 2500);
      fetch(url, opts).then(function (r) {
        if (!done) { done = true; clearTimeout(t); resolve(r); }
      }, function (e) {
        if (!done) { done = true; clearTimeout(t); reject(e); }
      });
    });
  }

  function getDoc() {
    return fetchT(apiUrl('state'), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (doc) {
      if (!doc || doc.app !== 'draftlist') throw new Error('not a Draft List server');
      return doc;
    });
  }

  /* ---------- saving (server mode) ---------- */

  function schedulePush() {
    if (DL.readOnly) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 120);
  }

  function push() {
    if (pushing) { pushAgain = true; return; }
    pushing = true;
    var body = JSON.stringify({ clientId: sync.clientId, settings: DL.store.settings, state: DL.store.state });
    fetchT(apiUrl('state'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body }, 5000)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (res) {
        if (res && typeof res.rev === 'number') sync.rev = res.rev;
        DL.storageError = false;
      })
      .catch(function () {
        DL.storageError = true;
        if (DL.toast) DL.toast('Not saved: lost connection to Draft List server. Retrying…', 3000);
        setTimeout(schedulePush, 2000);
      })
      .then(function () {
        pushing = false;
        if (pushAgain) { pushAgain = false; push(); }
        if (DL.settingsUI) DL.settingsUI.refreshSession();
      });
  }

  /* ---------- receiving (server mode) ---------- */

  // Replace everything with the server's copy and redraw.
  function applyDoc(doc) {
    sync.rev = doc.rev || 0;
    DL.replaceAll(doc.settings, doc.state);
    if (!DL.booted) return;
    DL.applyStyles();
    DL.render(); // deferred automatically while a cell is being edited
    if (DL.settingsUI) DL.settingsUI.sync();
  }

  function listen() {
    if (!window.EventSource) return;
    var es = new EventSource(apiUrl('events'));
    var hadError = false;
    es.onopen = function () {
      sync.connected = true;
      // After a dropped connection, catch up on anything we missed.
      if (hadError) {
        hadError = false;
        getDoc().then(function (doc) { if (doc.rev !== sync.rev) applyDoc(doc); }, function () {});
      }
    };
    es.onerror = function () { sync.connected = false; hadError = true; };
    es.onmessage = function (e) {
      var doc;
      try { doc = JSON.parse(e.data); } catch (err) { return; }
      if (!doc || doc.app !== 'draftlist') return;
      if (doc.clientId === sync.clientId) { sync.rev = doc.rev; return; } // our own save echoed back
      if (doc.rev === sync.rev) return;
      applyDoc(doc);
    };
  }

  /* ---------- auto-reload when the plugin is updated ---------- */

  // The plugin build writes version.txt next to the web files. If it changes
  // while this page is open (a new version was installed), reload so OBS
  // shows the new code. Waits while a cell is being edited.
  var VERSION_POLL_MS = 3000;
  function watchVersion() {
    var current = null;
    function check() {
      fetchT('version.txt', { cache: 'no-store' }, 2000).then(function (r) {
        return r.ok ? r.text() : null;
      }).then(function (v) {
        v = v && v.trim();
        if (!v) return; // missing mid-install, or not served: try again later
        if (current === null) { current = v; return; }
        if (v !== current) reloadWhenIdle();
      }, function () { /* server restarting: try again later */ });
    }
    check();
    setInterval(check, VERSION_POLL_MS);
  }

  function reloadWhenIdle() {
    if (DL.editor && DL.editor.isEditing()) { setTimeout(reloadWhenIdle, 1000); return; }
    window.location.reload();
  }

  /* ---------- start ---------- */

  // Decide the mode and load the data. Resolves when DL.store is ready.
  DL.startData = function () {
    if (window.location.protocol === 'file:') {
      DL.loadAll();
      return Promise.resolve();
    }
    return getDoc().then(function (doc) {
      sync.mode = 'server';
      DL.saveSettings = function () { schedulePush(); return true; };
      DL.saveState = function () { schedulePush(); return true; };
      sync.rev = doc.rev || 0;
      if (doc.state) {
        DL.replaceAll(doc.settings, doc.state);
      } else {
        // Empty server: start with defaults (+ demo rows). The control view
        // saves them; the overlay just shows them until the editor does.
        DL.replaceAll(doc.settings, DL.seedState());
        schedulePush();
      }
      listen();
      watchVersion();
    }, function () {
      // No server (GitHub Pages, plain static hosting): use localStorage.
      DL.saveSettings = localSaveSettings;
      DL.saveState = localSaveState;
      DL.loadAll();
    });
  };
})();
