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

  var m = /[?&]view=(overlay|control|packing|marquee|pictures)\b/.exec(window.location.search);
  DL.view = m ? m[1] : 'control';
  DL.readOnly = DL.view === 'overlay' || DL.view === 'packing' || DL.view === 'marquee' || DL.view === 'pictures';
  // The plugin scrolls the marquee itself (see obs-plugin/src/overlay-source.cpp):
  // its overlay page then leaves the marquee row to it.
  DL.nativeMarquee = DL.view === 'overlay' && /[?&]nativeMarquee=1\b/.test(window.location.search);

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

  // Send changes at a steady pace WHILE they are happening (a slider being
  // dragged, text being typed), not only once they stop: the first change
  // goes out after 60 ms and anything that happens meanwhile rides along.
  // (Restarting the timer on every change, as this used to, held everything
  // back until the dragging paused.)
  function schedulePush() {
    // (The image manager is read-only for the break, but it does save which
    // logo pack and card set are in use.)
    if ((DL.readOnly && DL.view !== 'pictures') || pushTimer) return;
    pushTimer = setTimeout(function () { pushTimer = null; push(); }, 60);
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

  /* ---------- per-break archive ----------
   * Each break is saved under its id: a file kept by the plugin
   * (PUT/GET /api/breaks/<id>), or a localStorage entry without a server. */

  DL.archive = {
    put: function (id, obj) {
      if (sync.mode === 'server') {
        return fetchT(apiUrl('breaks/' + id), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj)
        }, 5000).then(function (r) { if (!r.ok) throw new Error('Could not save the break (HTTP ' + r.status + ').'); });
      }
      try {
        window.localStorage.setItem('draftlist.break.' + id, JSON.stringify(obj));
        return Promise.resolve();
      } catch (e) { return Promise.reject(new Error('Could not save the break in this browser.')); }
    },
    remove: function (id) {
      if (sync.mode === 'server') {
        // 404 = already gone (or a plugin from before Delete existed).
        return fetchT(apiUrl('breaks/' + id), { method: 'DELETE' }, 5000).then(function (r) {
          if (!r.ok && r.status !== 404) throw new Error('Could not delete the break (HTTP ' + r.status + ').');
        });
      }
      try { window.localStorage.removeItem('draftlist.break.' + id); } catch (e) { /* nothing to remove */ }
      return Promise.resolve();
    },
    get: function (id) {
      if (sync.mode === 'server') {
        return fetchT(apiUrl('breaks/' + id), { cache: 'no-store' }, 5000).then(function (r) {
          if (!r.ok) throw new Error('That break was not found.');
          return r.json();
        });
      }
      try {
        var raw = window.localStorage.getItem('draftlist.break.' + id);
        return raw ? Promise.resolve(JSON.parse(raw)) : Promise.reject(new Error('That break was not found.'));
      } catch (e) { return Promise.reject(e); }
    }
  };

  // Open one of our pages in the computer's normal browser (the OBS dock
  // can't print or open windows itself). query e.g. "view=packing&break=b1".
  DL.openInBrowser = function (query) {
    if (sync.mode === 'server') {
      return fetchT(apiUrl('open?' + query), { method: 'POST' }, 3000).then(function (r) {
        if (!r.ok) window.open('?' + query, '_blank');
      }, function () { window.open('?' + query, '_blank'); });
    }
    window.open('?' + query, '_blank');
    return Promise.resolve();
  };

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
        // Empty server: start with defaults and an empty break. The control
        // view saves them; the overlay just shows them until the editor does.
        DL.replaceAll(doc.settings, DL.blankState());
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
