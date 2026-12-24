/*
 * app.js: boot, global keyboard shortcuts, idle-hiding of editor chrome,
 * settings panel toggle, toast, and cross-tab storage sync.
 */
(function () {
  'use strict';

  var DL = window.DL;
  var body = document.body;
  var IDLE_MS = 2500;
  var idleTimer = null;
  var toastTimer = null;

  /* ---------- idle: gear + guides fade out when the mouse stops ---------- */

  function wake() {
    body.classList.add('ui-active');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(sleep, IDLE_MS);
  }

  function sleep() {
    // Keep editor chrome while the panel is open or a cell is being edited.
    if (body.classList.contains('panel-open') || DL.editor.isEditing()) {
      idleTimer = setTimeout(sleep, IDLE_MS);
      return;
    }
    body.classList.remove('ui-active');
  }

  /* ---------- panel ---------- */

  var subTimer = null;
  DL.togglePanel = function (force) {
    var open = typeof force === 'boolean' ? force : !body.classList.contains('panel-open');
    // The small Move & size dialog turns back into ordinary Settings only
    // AFTER it has faded out. (Doing it at the moment of closing made the
    // dialog jump to the full Settings card for the length of the fade.)
    clearTimeout(subTimer);
    if (open) { if (!DL.openingSub && DL.settingsUI.leaveSub) DL.settingsUI.leaveSub(); }
    else if (body.classList.contains('panel-sub')) subTimer = setTimeout(function () { DL.settingsUI.leaveSub(); }, 220);
    body.classList.toggle('panel-open', open);
    document.getElementById('panel').setAttribute('aria-hidden', String(!open));
    // Don't leave focus on the gear: a focused gear would match :focus-visible
    // after the next key press and stay visible on stream.
    var ae = document.activeElement;
    if (ae && ae.id === 'gear') ae.blur();
    if (open) { DL.settingsUI.sync(); wake(); }
    DL.layoutViewport();
  };

  DL.toast = function (msg, ms) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 1600);
  };

  // Entering Assigning: open the first spot without a team, so the dropdown
  // ("Pick a team (N left)") is ready right away. Not when every spot has one.
  DL.startAssigning = function () {
    if (DL.readOnly || !DL.teamColumnVisible()) return;
    var rows = DL.store.state.rows;
    var open = rows.some(function (r) { return !r.team; });
    if (open) setTimeout(function () { DL.editor.startAtNextOpen(); }, 0);
  };

  /* ---------- keyboard ---------- */

  function isTypingTarget(t) {
    if (!t || !t.tagName) return false;
    if (t.isContentEditable) return true;
    var tag = t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') return !/^(checkbox|radio|range|color|button|submit|reset|file)$/i.test(t.type);
    return false;
  }

  function toggleSetting(k, msgOn, msgOff) {
    var s = DL.store.settings;
    s[k] = !s[k];
    DL.saveSettings();
    DL.refreshAll();
    DL.toast(s[k] ? msgOn : msgOff);
  }

  function onKeyDown(e) {
    wake();
    if (isTypingTarget(e.target)) return;
    var key = e.key;
    var mod = e.ctrlKey || e.metaKey;

    if (mod && key === ',') { e.preventDefault(); DL.togglePanel(); return; }
    if (mod && !e.shiftKey && (key === 'z' || key === 'Z')) {
      e.preventDefault();
      if (DL.undo()) { DL.render(); DL.toast('Undone'); } else DL.toast('Nothing to undo');
      return;
    }
    if (mod && ((e.shiftKey && (key === 'z' || key === 'Z')) || (!e.shiftKey && (key === 'y' || key === 'Y')))) {
      e.preventDefault();
      if (DL.redo()) { DL.render(); DL.toast('Redone'); } else DL.toast('Nothing to redo');
      return;
    }
    if (mod || e.altKey) return;

    var onButton = e.target && /^(BUTTON|A|SUMMARY)$/.test(e.target.tagName);
    // Enter/E inside the settings panel (checkboxes, sliders, ...) must not
    // start a list edit behind the panel.
    var inPanel = !!(e.target && e.target.closest && e.target.closest('#panel')) ||
      (e.target && e.target.tagName === 'INPUT');
    switch (key) {
      case 'Escape':
        if (body.classList.contains('panel-open')) DL.togglePanel(false);
        break;
      case 's': case 'S':
        DL.togglePanel();
        break;
      case 'Enter':
        if (onButton || inPanel) return; // let buttons/summary/panel controls handle Enter
        e.preventDefault();
        DL.editor.startAtNextOpen();
        break;
      case 'e': case 'E':
        if (inPanel) return;
        e.preventDefault();
        DL.editor.startAtNextOpen();
        break;
      case 'p': case 'P':
        if (!DL.requestStep(DL.store.state.step !== 'selling' ? 'selling' : DL.isRandom() ? 'wrap' : 'teams')) break;
        DL.toast('Step: ' + DL.STEP_LABELS[DL.store.state.step]);
        if (DL.store.state.phase === 'assigning') DL.startAssigning();
        break;
      case 'o': case 'O':
        DL.settingsUI.set(DL.sortKey(), DL.sortBy() === 'time' ? 'price' : 'time');
        DL.toast(DL.sortBy() === 'time' ? 'Sorted by entry time' : 'Sorted by price');
        break;
      case 't': case 'T':
        toggleSetting('showTimes', 'Sold-time column on', 'Sold-time column off');
        break;
      case 'g': case 'G':
        toggleSetting('showGuides', 'Safe-area guides on', 'Safe-area guides off');
        break;
      case 'd': case 'D':
        DL.store.settings.theme = DL.store.settings.theme === 'dark' ? 'light' : 'dark';
        DL.saveSettings();
        DL.refreshAll();
        break;
    }
  }

  /* ---------- cross-tab sync (another tab of the same origin edited data) ---------- */

  function onStorage(e) {
    if (DL.sync && DL.sync.mode === 'server') return; // server mode syncs over /api/events
    if (e.key !== DL.KEYS.settings && e.key !== DL.KEYS.state) return;
    if (e.key === DL.KEYS.settings) DL.loadSettings();
    else DL.loadState(); // also clears the undo stack (stale entries would revert the other tab's edits)
    DL.applyStyles();
    DL.render(); // deferred automatically if a cell is being edited
    DL.settingsUI.sync();
  }

  /* ---------- boot ---------- */

  function init() {
    // Optional URL override for the preview background, e.g. ?bg=transparent
    var m = /[?&]bg=(checker|dark|light|transparent)\b/.exec(window.location.search);
    if (m) DL.runtimeBg = m[1];
    if (DL.view === 'overlay') {
      // On-stream view: transparent, display only, no editor chrome.
      DL.runtimeBg = 'transparent';
      body.classList.add('view-overlay');
    }
    if (DL.view === 'marquee') {
      // The plugin's marquee strip: nothing but one still copy of the text.
      DL.runtimeBg = 'transparent';
      body.classList.add('view-overlay', 'view-marquee');
    }

    DL.startData().then(boot);
  }

  function boot() {
    if (DL.view === 'packing') { DL.packing.start(); return; } // print page only
    if (DL.view === 'pictures') { DL.pictures.start(); return; } // hype card pictures, in a real browser
    DL.settingsUI.build();
    DL.booted = true;
    if (DL.view !== 'marquee') DL.assets.start(); // the host's own logos and cards
    if (DL.view !== 'marquee') DL.logos.start(); // fetch, verify and cache team logos (retries until done)
    DL.preloadLogos();
    DL.applyStyles();
    DL.render();
    DL.settingsUI.sync();
    window.addEventListener('resize', DL.layoutViewport);
    window.addEventListener('storage', onStorage);
    // Re-run a render that was deferred while a cell was being edited.
    document.addEventListener('focusout', function () { setTimeout(DL.flushRender, 0); });
    // "Randomize all" flicker runs in every view, the overlay included.
    setInterval(DL.shuffleFxTick, 200);
    if (DL.readOnly) return;

    // Editor views drive team reveals forward (the overlay only displays them).
    setInterval(function () { if (DL.spinTick()) DL.render(); }, 200);

    document.getElementById('list').addEventListener('mousedown', DL.editor.onListMouseDown);
    document.getElementById('hdr').addEventListener('mousedown', DL.editor.onHeaderMouseDown);
    document.getElementById('gear').addEventListener('click', function () { DL.togglePanel(); });
    DL.breaksUI.initToolbar();
    Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (b) {
      b.addEventListener('click', function () { DL.settingsUI.set(DL.sortKey(), b.getAttribute('data-sort')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#toolbar [data-step]'), function (b) {
      b.addEventListener('click', function () { DL.requestStep(b.getAttribute('data-step')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-toggle]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-toggle');
        DL.settingsUI.set(k, !DL.store.settings[k]);
      });
    });
    document.getElementById('panel-close').addEventListener('click', function () { DL.togglePanel(false); });
    // Image manager: in the normal browser, where files can be chosen and dropped.
    document.getElementById('images-btn').addEventListener('click', function () { DL.openInBrowser('view=pictures'); });
    // Arrows in the Show row: just the move and size options.
    document.getElementById('layout-btn').addEventListener('click', function () {
      if (body.classList.contains('panel-open') && body.classList.contains('panel-sub')) DL.togglePanel(false);
      else { DL.togglePanel(false); DL.settingsUI.openSub('Move & size'); }
    });
    document.addEventListener('keydown', onKeyDown);
    // Dock: clicking the dimmed list behind Settings closes it, like a modal.
    document.addEventListener('mousedown', function (e) {
      if (!body.classList.contains('panel-open') || !body.classList.contains('compact')) return;
      if (e.target.closest && (e.target.closest('#panel') || e.target.closest('.dl-menu'))) return;
      e.preventDefault();
      e.stopPropagation();
      DL.togglePanel(false);
    }, true);
    document.addEventListener('mousemove', wake, { passive: true });
    document.addEventListener('mousedown', wake, { passive: true });

    // No wake() here: editor chrome (gear, guides) appears only after real
    // mouse/keyboard activity, so reloading the browser layer shows nothing extra.
    if (DL.loadWarning) {
      DL.toast(DL.loadWarning, 8000);
      DL.loadWarning = '';
    }
  }

  init();
})();
