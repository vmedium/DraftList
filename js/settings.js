/*
 * settings.js: the slide-out settings panel.
 * Most controls are generated from a small schema (SECTIONS) and bound to
 * DL.store.settings; a few sections (Session, Data) are custom.
 */
(function () {
  'use strict';

  var DL = window.DL;
  var el = DL.el;
  var controls = []; // { def, ctl, wrap, out }
  var ses = {};      // Session section elements
  var dat = {};      // Data section elements

  var ALIGN_X = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']];
  var ALIGN_Y = [['top', 'Top'], ['center', 'Middle'], ['bottom', 'Bottom']];
  var COLOR_KEYS = { strokeColor: 'stroke', bgColor: 'bg', textColor: 'text', secondaryColor: 'secondary', accentColor: 'accent' };

  function S() { return DL.store.settings; }

  var SECTIONS = [
    // ---- This break: only the break that is open right now ----
    { group: 'This break' },
    { banner: function (box) { ses.banner = box; } },
    { title: 'Teams', open: true, hint: 'The team list for this break. Other breaks keep their own.', custom: buildTeams },
    { title: 'Export', hint: 'Files for this break only.', custom: buildExport },
    { title: 'Activity log', custom: buildActivity, onOpen: refreshActivity },
    // ---- All breaks: everything above a single break ----
    { group: 'All breaks' },
    { title: 'Breaks', open: true, hint: 'Every break is saved. Open one again, or get its packing list.', custom: function (box) { DL.breaksUI.buildList(box); }, onOpen: function () { DL.breaksUI.refreshList(); } },
    { title: 'Sale types', hint: 'Used by every break.', custom: buildSaleTypes },
    {
      title: 'Randomize', hint: 'Off: you pick every team yourself. On: adds Spin (a random reveal on stream) to the team dropdown and "Randomize the rest" to the Teams card. The Testing buttons are not affected.',
      fields: [{ k: 'randomize', l: 'Randomize teams', t: 'check' }]
    },
    { title: 'Backup', hint: 'One file with every saved break and all settings.', custom: buildBackup },
    // ---- Look: set once ----
    { group: 'Look' },
    {
      title: 'Buyer list', open: true, hint: 'Its position and size are under the arrows in the View row at the top (Move & size). The list is always drawn to fit its content, inside the Max width and Max height set there.',
      fields: [
        { k: 'autoSizeBox', l: 'Larger text while the list is short', t: 'check' },
        { k: 'earlyBoost', l: 'How much larger at the start', t: 'range', min: 0, max: 100, step: 5, unit: '%', showIf: function (s) { return s.autoSizeBox; } },
        { k: 'openShown', l: 'Open spots shown', t: 'range', min: 0, max: 10, step: 1, unit: '', showIf: function (s) { return s.autoSizeBox; } },
        {
          t: 'more', l: 'More buyer list options', fields: [
            { k: 'radius', l: 'Corner radius', t: 'range', min: 0, max: 80, unit: 'px' },
            { k: 'padding', l: 'Padding', t: 'range', min: 0, max: 80, unit: 'px' },
            { k: 'strokeWidth', l: 'Stroke width', t: 'range', min: 0, max: 8, unit: 'px' },
            { k: 'strokeColor', l: 'Stroke color', t: 'color' },
            { k: 'bgColor', l: 'Background', t: 'color' },
            { k: 'bgOpacity', l: 'Background opacity', t: 'range', min: 0, max: 100, unit: '%' },
            { k: 'blur', l: 'Backdrop blur', t: 'range', min: 0, max: 40, unit: 'px' },
            { k: 'shadow', l: 'Soft shadow', t: 'check' }
          ]
        }
      ]
    },
    {
      title: 'Marquee', hint: 'A line of text that scrolls in a thin row on stream. Turn it, the team board and the buyer list on or off with the View buttons at the top; the arrows next to them open the move and size options. The speed moves in steps (30, 60, 90... on a 30 fps stream) because it scrolls a whole number of pixels per frame to stay smooth.',
      fields: [
        { k: 'marqueeText', l: 'Marquee text', t: 'text', max: 400 },
        { k: 'marqueeSpeed', l: 'Marquee speed (px per second)', t: 'number', min: 5, max: 600, showIf: function (s) { return !!String(s.marqueeText || '').trim(); } }
      ]
    },
    {
      title: 'Header & footer', fields: [
        { k: 'title', l: 'Title', t: 'text', max: 60 },
        { k: 'showHeader', l: 'Show header', t: 'check' },
        { k: 'showProgress', l: 'Show phase / progress', t: 'check' },
        { k: 'showColumnLabels', l: 'Show column labels', t: 'check' },
        { k: 'footerTotal', l: 'Footer: total revenue', t: 'check' },
        { k: 'footerOpen', l: 'Footer: spots open', t: 'check' }
      ]
    },
    {
      title: 'Theme', fields: [
        { k: 'theme', l: 'Mode (D)', t: 'select', o: [['light', 'Light'], ['dark', 'Dark']] },
        { k: 'textColor', l: 'Text', t: 'color' },
        { k: 'secondaryColor', l: 'Secondary text', t: 'color' },
        { k: 'accentColor', l: 'Accent', t: 'color' }
      ]
    },
    {
      title: 'Typography', fields: [
        { k: 'fontFamily', l: 'Font', t: 'select', o: Object.keys(DL.FONTS).map(function (k) { return [k, DL.FONTS[k].label]; }) },
        { k: 'customFont', l: 'Custom font name', t: 'text', max: 60, showIf: function (s) { return s.fontFamily === 'custom'; } },
        { k: 'maxFont', l: 'Max font size', t: 'number', min: 8, max: 160 },
        { k: 'minFont', l: 'Min font size (floor)', t: 'number', min: 6, max: 80 },
        { k: 'nameWeight', l: 'Buyer name weight', t: 'select', num: true, o: [[400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold']] },
        { k: 'tabularNums', l: 'Tabular numerals (# and price)', t: 'check' }
      ]
    },
    {
      title: 'Columns', fields: [
        { k: 'showNum', l: 'Spot #', t: 'check' },
        { k: 'showSaleType', l: 'Sale type (Draft Order breaks)', t: 'check' },
        { k: 'showPrice', l: 'Price (Draft Order breaks)', t: 'check' },
        { k: 'showSaleTypeRandom', l: 'Sale type (Random Team breaks)', t: 'check' },
        { k: 'showPriceRandom', l: 'Price (Random Team breaks)', t: 'check' },
        { k: 'showTeam', l: 'Team', t: 'check' },
        { k: 'showLogos', l: 'Team logos (list, reveal and dropdown)', t: 'check' },
        { k: 'teamInFilling', l: 'Team column while filling', t: 'select', o: [['hide', 'Hidden'], ['dim', 'Dimmed'], ['show', 'Shown']] },
        { k: 'colGap', l: 'Column spacing', t: 'range', min: 0.1, max: 2, step: 0.05, unit: 'em' },
        { k: 'currency', l: 'Currency symbol', t: 'text', max: 4 },
        { k: 'priceDecimals', l: 'Price decimals', t: 'select', o: [['auto', 'Auto'], ['0', 'None'], ['2', 'Always 2']] },
        { k: 'emptyLabel', l: 'Open spot placeholder', t: 'text', max: 12 },
        { k: 'showTimes', l: 'Sold-time column (editor aid, T)', t: 'check' }
      ]
    },
    {
      title: 'Rows', fields: [
        { k: 'zebra', l: 'Zebra stripes', t: 'check' },
        { k: 'separators', l: 'Row separators', t: 'check' },
        { k: 'highlightRecent', l: 'Highlight latest sale', t: 'check' },
        { k: 'highlightSeconds', l: 'Highlight duration', t: 'range', min: 1, max: 30, unit: 's' }
      ]
    },
    {
      title: 'Canvas', hint: 'Frame size (1080 × 1920 for Whatnot vertical) and editor-only helpers.',
      fields: [
        { k: 'canvasW', l: 'Width (px)', t: 'number', min: 200, max: 8000 },
        { k: 'canvasH', l: 'Height (px)', t: 'number', min: 200, max: 8000 },
        { k: 'previewBg', l: 'Preview background', t: 'select', o: [['checker', 'Checkerboard'], ['dark', 'Dark'], ['light', 'Light'], ['transparent', 'Transparent']] },
        { k: 'showGuides', l: 'Show safe area guide (G)', t: 'check' },
        {
          t: 'more', l: 'Safe area insets', fields: [
            { k: 'safeTop', l: 'Top', t: 'number', min: 0, max: 3000 },
            { k: 'safeRight', l: 'Right', t: 'number', min: 0, max: 3000 },
            { k: 'safeBottom', l: 'Bottom', t: 'number', min: 0, max: 3000 },
            { k: 'safeLeft', l: 'Left', t: 'number', min: 0, max: 3000 }
          ]
        }
      ]
    },
    // ---- Shortcuts ----
    { title: 'Reset look', hint: 'Puts everything on this tab back to how it was installed. Breaks and sale types are not touched.', custom: buildResetLook },
    { group: 'Shortcuts' },
    { title: 'Keyboard shortcuts', open: true, custom: buildShortcuts },
    // ---- Move & size: opened by the arrows button in the Show row; not a
    //      tab of its own (sub: true keeps it out of the tab bar) ----
    { group: 'Move & size', sub: true },
    {
      // Sliders with ranges that make sense on a 1080 x 1920 frame.
      title: 'Buyer list', open: true,
      fields: [
        { k: 'boxX', l: 'X position', t: 'range', min: 0, max: 900, step: 2, unit: 'px' },
        { k: 'boxY', l: 'Y position', t: 'range', min: 0, max: 1700, step: 2, unit: 'px' },
        // The most the list may use. It is drawn to fit its content inside
        // these, and neither can go below what the full list needs at the
        // smallest font size.
        // Widening past the point where the height is what holds the text
        // back takes Max height up with it, so the slider keeps doing something.
        { k: 'boxW', l: 'Max width', t: 'range', min: 240, max: 1080, step: 2, unit: 'px', dynMin: function () { return DL.minBoxW(); }, sizePreview: true,
          after: function () {
            // ...but never so tall that the list would run off the bottom of
            // the frame from where it sits (that would push it upward).
            var need = Math.min(DL.heightForWidth(), 1800, Math.max(0, S().canvasH - Math.max(0, S().boxY)));
            if (need > S().boxH) set('boxH', need);
          } },
        { k: 'boxH', l: 'Max height', t: 'range', min: 200, max: 1800, step: 2, unit: 'px', dynMin: function () { return DL.minBoxH(); }, sizePreview: true }
      ]
    },
    {
      title: 'Team board', open: true,
      fields: [
        { k: 'teamsPanelY', l: 'Y position', t: 'range', min: 0, max: 1700, step: 2, unit: 'px' },
        { k: 'teamsPanelH', l: 'Height', t: 'range', min: 80, max: 400, step: 2, unit: 'px' },
        { k: 'teamsLogoScale', l: 'Logo size', t: 'range', min: 100, max: 500, step: 5, unit: '%' }
      ]
    },
    {
      title: 'Marquee', open: true,
      fields: [
        { k: 'marqueeAttach', l: 'Under the team board', t: 'check' },
        { k: 'marqueeY', l: 'Y position', t: 'range', min: 0, max: 1860, step: 2, unit: 'px', showIf: function (s) { return !s.marqueeAttach; } },
        { k: 'marqueeH', l: 'Height', t: 'range', min: 24, max: 120, step: 2, unit: 'px' }
      ]
    },
    { banner: buildLayoutReset },
    // ---- Testing: fake data, never for a live break ----
    { group: 'Testing' },
    { title: 'Test data', open: true, hint: 'Fake data for trying the overlay. Not for a live break. These act on the break that is open.', custom: buildTesting },
  ];

  /* ---------- generic field builder ---------- */

  function set(k, v) {
    var from = S()[k];
    S()[k] = v;
    DL.saveSettings();
    if (DL.logSetting) DL.logSetting(k, from, v);
    refreshAll();
  }

  function refreshAll() {
    DL.applyStyles();
    DL.render();
    sync();
  }

  function button(label, cls, onClick) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  // Max width / Max height: while the slider is held or moved, stamp the
  // time so every view shows the list at full size (DL.sizePreview). The
  // stamp is refreshed while the pointer is down and cleared on release.
  function wireSizePreview(ctl) {
    var hold = null;
    function stamp() {
      if (!S().autoSizeBox) return; // nothing to preview: it is already drawn at this size
      S().boxPreviewAt = Date.now();
      DL.saveSettings();
      refreshAll();
    }
    function release() {
      clearInterval(hold);
      hold = null;
      if (!S().boxPreviewAt) return;
      S().boxPreviewAt = 0;
      DL.saveSettings();
      refreshAll();
    }
    ctl.addEventListener('pointerdown', function () {
      stamp();
      clearInterval(hold);
      hold = setInterval(stamp, 1000);
    });
    ctl.addEventListener('input', function () { if (S().autoSizeBox) S().boxPreviewAt = Date.now(); }, true);
    ['pointerup', 'pointercancel', 'change', 'blur'].forEach(function (ev) { ctl.addEventListener(ev, release); });
    ctl.addEventListener('keydown', stamp);   // arrow keys on the slider
    ctl.addEventListener('keyup', function () { setTimeout(function () { if (!hold) release(); }, 1200); });
  }

  function buildField(def) {
    if (def.t === 'more') {
      // Collapsible group of less-used options inside a section.
      var sub = el('details', 'sub');
      sub.appendChild(el('summary', null, def.l));
      def.fields.forEach(function (f) { sub.appendChild(buildField(f)); });
      return sub;
    }
    var wrap = el(def.t === 'check' ? 'label' : 'div', 'f f-' + def.t);
    var label = el('span', 'f-label', def.l);
    var ctl, out = null;
    var id = 'set-' + def.k;

    if (def.t === 'check') {
      ctl = el('input');
      ctl.type = 'checkbox';
      ctl.addEventListener('change', function () { set(def.k, ctl.checked); });
      wrap.appendChild(ctl);
      wrap.appendChild(label);
    } else {
      var lab = el('label', 'f-label', def.l);
      lab.htmlFor = id;
      wrap.appendChild(lab);
      var right = el('div', 'f-ctl');
      if (def.t === 'number') {
        ctl = el('input');
        ctl.type = 'number';
        ctl.min = def.min; ctl.max = def.max; ctl.step = def.step || 1;
        ctl.addEventListener('input', function () {
          var v = parseFloat(ctl.value);
          if (isFinite(v)) set(def.k, DL.clamp(v, def.min, def.max));
        });
        ctl.addEventListener('change', sync);
      } else if (def.t === 'range') {
        ctl = el('input');
        ctl.type = 'range';
        ctl.min = def.min; ctl.max = def.max; ctl.step = def.step || 1;
        out = el('span', 'f-out');
        ctl.addEventListener('input', function () {
          set(def.k, parseFloat(ctl.value));
          if (def.after) def.after();
        });
        if (def.sizePreview) wireSizePreview(ctl);
      } else if (def.t === 'text') {
        ctl = el('input');
        ctl.type = 'text';
        ctl.maxLength = def.max || 60;
        ctl.spellcheck = false;
        if (def.placeholder) ctl.placeholder = def.placeholder;
        if (def.state) {
          // Bound to the list data (e.g. break name), saved when you leave the field.
          ctl.addEventListener('change', function () { DL.setBreakName(ctl.value); DL.render(); });
          ctl.addEventListener('keydown', function (e) { if (e.key === 'Enter') ctl.blur(); });
        } else {
          ctl.addEventListener('input', function () { set(def.k, ctl.value); });
        }
      } else if (def.t === 'select') {
        ctl = el('select');
        def.o.forEach(function (o) {
          var opt = el('option', null, o[1]);
          opt.value = String(o[0]);
          ctl.appendChild(opt);
        });
        ctl.addEventListener('change', function () { set(def.k, def.num ? Number(ctl.value) : ctl.value); });
      } else if (def.t === 'color') {
        ctl = el('input');
        ctl.type = 'color';
        ctl.addEventListener('input', function () { set(def.k, ctl.value); });
        out = button('Auto', 'btn-mini', function () { set(def.k, ''); });
        out.title = 'Use the theme default';
      }
      ctl.id = id;
      right.appendChild(ctl);
      if (out) right.appendChild(out);
      wrap.appendChild(right);
    }
    controls.push({ def: def, ctl: ctl, wrap: wrap, out: out });
    return wrap;
  }

  // Push settings values into the controls (skips the one being typed in).
  function sync() {
    var s = S(), colors = DL.effectiveColors();
    controls.forEach(function (c) {
      var d = c.def, v = d.state ? DL.store.state[d.k] || '' : s[d.k];
      if (d.dynMin) {
        // A lower limit that depends on other settings: the slider stops
        // there, and a saved value under it is shown (and used) as the limit.
        var lo = Math.min(d.dynMin(), d.max);
        c.ctl.min = lo;
        if (v < lo) v = lo;
      }
      if (d.showIf) c.wrap.hidden = !d.showIf(s);
      if (d.dynLabel) { var lb = c.wrap.querySelector('.f-label'); if (lb) lb.textContent = d.dynLabel(s); }
      if (d.disabledIf) { var dis = d.disabledIf(s); c.ctl.disabled = dis; c.wrap.classList.toggle('disabled', dis); }
      // A slider's number must follow it while you drag (it has focus then).
      if (d.t === 'range') c.out.textContent = v + (d.unit || '');
      if (document.activeElement === c.ctl && d.t !== 'check' && d.t !== 'select') return;
      if (d.t === 'check') c.ctl.checked = !!v;
      else if (d.t === 'color') {
        c.ctl.value = DL.validHex(v) && v.length === 7 ? v : colors[COLOR_KEYS[d.k]];
        c.out.classList.toggle('active', !v);
        c.out.textContent = v ? 'Auto' : 'Auto ✓';
      } else {
        c.ctl.value = String(v);
        if (d.t === 'range') c.out.textContent = v + (d.unit || '');
      }
    });
    syncData();
    refreshSession();
  }

  /* ---------- Session ---------- */

  /* ---------- Activity log ---------- */

  var act = {};

  function buildActivity(box) {
    box.appendChild(el('div', 'hint', 'Every edit, spin, pick, stash/pass and settings change, newest first. Kept with this break. Export it under Export above.'));
    act.list = el('div', 'activity');
    box.appendChild(act.list);
  }

  function refreshActivity() {
    if (!act.list || !act.list.closest('details').open) return;
    var log = DL.store.state.log, n = log.length, shown = 0;
    act.list.textContent = '';
    for (var i = n - 1; i >= 0 && shown < 300; i--, shown++) {
      var e = log[i], line = el('div');
      var t = el('time', null, DL.fmtTime(e.t));
      t.title = DL.fmtDateTime(e.t);
      line.appendChild(t);
      line.appendChild(document.createTextNode(DL.describeEvent(e)));
      act.list.appendChild(line);
    }
    if (!n) act.list.appendChild(el('div', 'empty', 'Nothing yet.'));
    else if (n > shown) act.list.appendChild(el('div', 'empty', (n - shown) + ' older entries are in the export.'));
  }

  // Called after every render: keep the live parts of Settings current.
  function refreshSession() {
    var st = DL.store.state;
    if (ses.banner) {
      var c = DL.counts();
      ses.banner.textContent = '';
      ses.banner.appendChild(el('div', 'tab-banner-name', st.breakName || 'Untitled break'));
      ses.banner.appendChild(el('div', 'tab-banner-sub', DL.STEP_LABELS[st.step] + ' · ' + c.sold + ' of ' + c.total + ' sold · the break that is open now'));
    }
    if (DL.breaksUI) DL.breaksUI.refreshList();
    if (dat.logInfo) dat.logInfo.textContent = 'Activity log: ' + st.log.length + ' entries (in the JSON export, or export it on its own).';
    refreshActivity();
  }

  /* ---------- Data ---------- */

  function parseLines(text, max) {
    var seen = {}, out = [];
    String(text).split(/\r?\n/).forEach(function (line) {
      var t = line.replace(/\s+/g, ' ').trim().slice(0, max);
      if (t && !seen[t.toLowerCase()]) { seen[t.toLowerCase()] = 1; out.push(t); }
    });
    return out;
  }

  function buildTeams(box) {
    var presets = window.DRAFT_PRESETS || {};

    var pr = el('div', 'f f-select');
    var pl = el('label', 'f-label', 'Preset');
    pl.htmlFor = 'set-preset';
    dat.preset = el('select');
    dat.preset.id = 'set-preset';
    Object.keys(presets).forEach(function (k) {
      var o = el('option', null, presets[k].name || k);
      o.value = k;
      dat.preset.appendChild(o);
    });
    var oc = el('option', null, 'Custom');
    oc.value = 'custom';
    dat.preset.appendChild(oc);
    dat.preset.addEventListener('change', function () {
      if (dat.preset.value !== 'custom') {
        dat.teams.value = DL.presetTeams(dat.preset.value).join('\n');
        dat.dirty = true;
        updateTeamCount();
      }
    });
    pr.appendChild(pl);
    var prc = el('div', 'f-ctl');
    prc.appendChild(dat.preset);
    pr.appendChild(prc);
    box.appendChild(pr);

    var tl = el('label', 'f-label block', 'Teams (one per line)');
    tl.htmlFor = 'set-teams';
    box.appendChild(tl);
    dat.teams = el('textarea');
    dat.teams.id = 'set-teams';
    dat.teams.rows = 8;
    dat.teams.spellcheck = false;
    dat.teams.addEventListener('input', function () { dat.dirty = true; updateTeamCount(); });
    box.appendChild(dat.teams);

    var r = el('div', 'btn-row');
    dat.teamCount = el('span', 'hint');
    r.appendChild(button('Apply team list', 'primary', applyTeams));
    r.appendChild(button('Revert', null, function () { dat.dirty = false; syncData(true); }));
    r.appendChild(dat.teamCount);
    box.appendChild(r);
  }

  function buildSaleTypes(box) {
    var sl = el('label', 'f-label block', 'Special sale types (one per line; Random = no special type, the buyer gets one random team)');
    sl.htmlFor = 'set-saletypes';
    box.appendChild(sl);
    dat.sale = el('textarea');
    dat.sale.id = 'set-saletypes';
    dat.sale.rows = 4;
    dat.sale.spellcheck = false;
    dat.sale.addEventListener('change', function () {
      var list = parseLines(dat.sale.value, 40);
      if (!list.length) list = DL.DEFAULT_SALE_TYPES.slice();
      var s = S();
      s.saleTypes = list;
      if (s.defaultSaleType && list.indexOf(s.defaultSaleType) < 0) s.defaultSaleType = '';
      DL.saveSettings();
      refreshAll();
    });
    box.appendChild(dat.sale);

    var dr = el('div', 'f f-select');
    var dl = el('label', 'f-label', 'Default sale type for new sales');
    dl.htmlFor = 'set-defsale';
    dat.defSale = el('select');
    dat.defSale.id = 'set-defsale';
    dat.defSale.addEventListener('change', function () { set('defaultSaleType', dat.defSale.value); });
    dr.appendChild(dl);
    var drc = el('div', 'f-ctl');
    drc.appendChild(dat.defSale);
    dr.appendChild(drc);
    box.appendChild(dr);
  }

  function updateTeamCount() {
    var n = parseLines(dat.teams.value, 60).length;
    var cur = DL.store.state.teams.length;
    dat.teamCount.textContent = n + ' teams' + (dat.dirty ? ' (not applied; current ' + cur + ')' : '');
  }

  function applyTeams() {
    var teams = parseLines(dat.teams.value, 60).slice(0, 200);
    if (!teams.length) { window.alert('Enter at least one team.'); return; }
    var st = DL.store.state, c = DL.counts(), oldLen = st.teams.length;
    // Assigned teams (in rows that survive) that are not in the new list.
    var orphans = DL.orphanTeamRows(teams, teams.length);
    var sizeChange = teams.length !== oldLen && (c.sold || c.assigned);
    if (sizeChange || orphans.length) {
      var msg = '';
      if (sizeChange) {
        msg = 'This changes the number of rows from ' + oldLen + ' to ' + teams.length + '.';
        if (teams.length < oldLen) {
          var lost = st.rows.slice(teams.length).filter(function (r) { return DL.hasSale(r) || r.team; }).length;
          msg += '\nRows ' + (teams.length + 1) + '–' + oldLen + ' will be removed' + (lost ? ' (' + lost + ' with data).' : '.');
        } else {
          msg += '\nNew empty rows will be added at the bottom.';
        }
      }
      if (orphans.length) {
        var ex = orphans.slice(0, 3).map(function (i) { return '#' + (i + 1) + ' ' + st.rows[i].team; }).join(', ');
        msg += (msg ? '\n\n' : '') + orphans.length + ' spot' + (orphans.length === 1 ? ' has a team' : 's have teams') +
          ' that are not in the new list (' + ex + (orphans.length > 3 ? ', …' : '') + ').' +
          '\nThose team assignments will be cleared (each clear is logged).';
      }
      if (!window.confirm(msg + '\n\nContinue?')) return;
    }
    // Remember the preset key only if the list matches it exactly.
    var key = dat.preset.value;
    var same = key !== 'custom' && DL.presetTeams(key).join('\n') === teams.join('\n');
    DL.setTeams(teams, same ? key : 'custom', { clearOrphans: true });
    dat.dirty = false;
    DL.render();
    syncData(true);
    DL.toast('Team list applied (' + teams.length + ')');
  }

  function syncData(force) {
    if (!dat.teams) return;
    var st = DL.store.state, s = S();
    if (force || (!dat.dirty && document.activeElement !== dat.teams)) {
      dat.teams.value = st.teams.join('\n');
      dat.preset.value = (window.DRAFT_PRESETS && window.DRAFT_PRESETS[st.presetKey]) ? st.presetKey : 'custom';
    }
    updateTeamCount();
    if (document.activeElement !== dat.sale) dat.sale.value = s.saleTypes.join('\n');
    dat.defSale.textContent = '';
    [''].concat(s.saleTypes).forEach(function (t) {
      var o = el('option', null, t || DL.STANDARD_LABEL);
      o.value = t;
      dat.defSale.appendChild(o);
    });
    dat.defSale.value = s.saleTypes.indexOf(s.defaultSaleType) >= 0 ? s.defaultSaleType : '';
  }

  function buildExport(box) {
    var r = el('div', 'btn-row');
    r.appendChild(button('Export CSV', null, function () {
      DL.download(DL.exportBase() + '.csv', DL.toCSV(), 'text/csv;charset=utf-8');
    }));
    r.appendChild(button('Export log (CSV)', null, function () {
      DL.download(DL.exportBase() + '_log.csv', DL.logToCSV(), 'text/csv;charset=utf-8');
    }));
    box.appendChild(r);
    dat.logInfo = el('div', 'hint');
    box.appendChild(dat.logInfo);
  }

  function buildResetLook(box) {
    var r = el('div', 'btn-row');
    r.appendChild(button('Reset look', 'danger', function () {
      if (!window.confirm('Reset the look to defaults? Breaks, list data and sale types are not touched.')) return;
      var old = S(), fresh = DL.defaultSettings();
      ['saleTypes', 'defaultSaleType', 'sortBy', 'sortByRandom', 'randomize'].forEach(function (k) { fresh[k] = old[k]; });
      DL.store.settings = fresh;
      DL.saveSettings();
      refreshAll();
      DL.toast('Look reset');
    }));
    box.appendChild(r);
  }

  function buildBackup(box) {
    var r1 = el('div', 'btn-row');
    r1.appendChild(button('Export backup', null, function () {
      DL.fullBackup().then(function (res) {
        DL.download('DraftList_backup_' + DL.stampForFile() + '.json', res.json, 'application/json');
        DL.toast('Backup: ' + res.count + ' break' + (res.count === 1 ? '' : 's') + (res.missing ? ' (' + res.missing + ' could not be read)' : ''), 3000);
      }, function (e) { window.alert('Backup failed: ' + (e && e.message || e)); });
    }));
    r1.appendChild(button('Import backup', null, function () { document.getElementById('import-file').click(); }));
    box.appendChild(r1);

    var file = document.getElementById('import-file');
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      file.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var obj;
        try { obj = JSON.parse(String(reader.result)); } catch (e) { window.alert('That file is not valid JSON.'); return; }
        var n = obj && obj.breaks && typeof obj.breaks === 'object' ? Object.keys(obj.breaks).length : 0;
        if (!window.confirm('Replace the open break, the list of breaks and all settings with "' + f.name + '"?' +
          (n ? '\n\nIt also restores ' + n + ' saved break' + (n === 1 ? '' : 's') + '.' : ''))) return;
        var err = DL.importData(obj);
        if (err) { window.alert('Import failed: ' + err); return; }
        dat.dirty = false;
        refreshAll();
        syncData(true);
        DL.restoreBreaks(obj.breaks).then(function (k) {
          DL.toast(k ? 'Imported, with ' + k + ' saved break' + (k === 1 ? '' : 's') : 'Imported');
        });
      };
      reader.readAsText(f);
    });
  }

  function buildTesting(box) {
    var row = el('div', 'btn-row');
    row.appendChild(button('Add one record', null, function () {
      if (DL.addFakeSale()) { DL.render(); DL.toast('Added a test sale'); } else DL.toast('No open spots left');
    }));
    row.appendChild(button('Auto fill', null, function () {
      var n = DL.autoFill();
      DL.render();
      DL.toast(n ? 'Filled ' + n + ' open spots' : 'No open spots left');
    }));
    box.appendChild(row);

    row.appendChild(button('Load sample break', null, function () {
      if (!window.confirm('Replace the open break with the sample break (32 spots, all sold)?')) return;
      DL.loadSample();
      dat.dirty = false;
      refreshAll();
      syncData(true);
      DL.toast('Sample break loaded');
    }));

    var row2 = el('div', 'btn-row');
    row2.appendChild(button('Reset list', null, function () {
      if (!window.confirm('Reset the list? All buyers, prices and teams are cleared. Settings and the activity log are kept.')) return;
      DL.clearList();
      DL.render();
      DL.toast('List reset');
    }));
    row2.appendChild(button('Reset everything', 'danger', function () {
      if (!window.confirm('Reset everything, as if Draft List was just installed?\n\n' +
        '• All settings go back to defaults\n• You get one empty break; the list of breaks is cleared\n• The activity log is erased\n\n' +
        'Export the list and log first if you need them. This cannot be undone.')) return;
      DL.resetEverything();
      try { window.localStorage.removeItem('draftlist.settingsTab'); } catch (e) { /* private mode */ }
      dat.dirty = false;
      showTab('This break');
      refreshAll();
      syncData(true);
      DL.toast('Everything reset');
    }));
    box.appendChild(row2);
  }

  function buildShortcuts(box) {
    var rows = [
      ['S  or  Ctrl/Cmd + ,', 'Toggle settings'],
      ['Esc', 'Close settings / cancel cell edit'],
      ['Enter  or  E', 'Edit next open spot'],
      ['Enter / Shift+Enter', 'Save cell, next / previous logical cell'],
      ['Tab / Shift+Tab', 'Save cell, next / previous cell'],
      ['↑ / ↓', 'Same column, previous / next row (buyer, price)'],
      ['P', 'Toggle phase (Filling / Assigning)'],
      ['O', 'Toggle sort: price / entry time'],
      ['Ctrl/Cmd + Z', 'Undo last edit'],
      ['Ctrl/Cmd + Shift + Z', 'Redo'],
      ['T', 'Toggle sold-time column'],
      ['G', 'Toggle safe-area guides'],
      ['D', 'Toggle light / dark']
    ];
    var dl = el('dl', 'keys');
    rows.forEach(function (r) {
      dl.appendChild(el('dt', null, r[0]));
      dl.appendChild(el('dd', null, r[1]));
    });
    box.appendChild(dl);
    box.appendChild(el('div', 'hint', 'Shortcuts work when you are not typing in a cell or field.'));
  }

  /* ---------- build ---------- */

  // Tabs: each section belongs to the group named before it.
  var tabs = {};

  // Move & size: put the team board and marquee back where they started.
  var LAYOUT_KEYS = ['boxX', 'boxY', 'boxW', 'boxH', 'teamsPanelY', 'teamsPanelH', 'teamsLogoScale', 'marqueeAttach', 'marqueeY', 'marqueeH'];
  function buildLayoutReset(box) {
    box.className = 'tab-banner layout-reset';
    box.appendChild(button('Reset', null, function () {
      var d = DL.defaultSettings(), s = S();
      LAYOUT_KEYS.forEach(function (k) { s[k] = d[k]; });
      DL.saveSettings();
      refreshAll();
      DL.toast('Buyer list, team board and marquee back to their default position and size');
    }));
  }

  var mainTab = 'This break'; // the last ordinary tab, to come back to

  function showTab(name) {
    Object.keys(tabs).forEach(function (k) {
      tabs[k].btn.classList.toggle('on', k === name);
      tabs[k].secs.forEach(function (d) { d.hidden = k !== name; });
    });
    if (tabs[name] && tabs[name].sub) return; // a sub-view is not remembered
    mainTab = name;
    try { window.localStorage.setItem('draftlist.settingsTab', name); } catch (e) { /* private mode */ }
  }

  // The panel showing only one sub-view (e.g. "Move & size"): its name as
  // the title, no tab bar. leaveSub() puts ordinary Settings back.
  function openSub(name) {
    if (!tabs[name]) return;
    document.body.classList.add('panel-sub');
    document.getElementById('panel-title').textContent = name;
    showTab(name);
    // A small dialog hanging under the button that opened it, not the full
    // Settings card: the rest of the dock stays in view.
    var panel = document.getElementById('panel'), btn = document.getElementById('layout-btn');
    if (btn) {
      var r = btn.getBoundingClientRect();
      panel.style.top = Math.round(r.bottom + 6) + 'px';
      panel.style.right = Math.max(6, Math.round(window.innerWidth - r.right)) + 'px';
    }
    DL.openingSub = true; // tells togglePanel this open is the dialog, not Settings
    DL.togglePanel(true);
    DL.openingSub = false;
  }
  function leaveSub() {
    if (!document.body.classList.contains('panel-sub')) return;
    document.body.classList.remove('panel-sub');
    var panel = document.getElementById('panel');
    panel.style.top = panel.style.right = '';
    document.getElementById('panel-title').textContent = 'Settings';
    showTab(mainTab);
  }

  function build() {
    var body = document.getElementById('panel-body');
    var bar = el('div', 'tabs');
    bar.setAttribute('role', 'tablist');
    body.parentNode.insertBefore(bar, body);
    var group = null;
    SECTIONS.forEach(function (sec) {
      if (sec.group) {
        group = sec.group;
        var b = el('button', null, sec.group);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.addEventListener('click', function () { showTab(sec.group); });
        if (!sec.sub) bar.appendChild(b);
        tabs[group] = { btn: b, secs: [], sub: !!sec.sub };
        return;
      }
      if (sec.banner) {
        // A plain heading at the top of a tab (not collapsible).
        var bn = el('div', 'tab-banner');
        tabs[group].secs.push(bn);
        sec.banner(bn);
        body.appendChild(bn);
        return;
      }
      var d = el('details', 'sec');
      if (group) tabs[group].secs.push(d);
      if (sec.onOpen) d.addEventListener('toggle', function () { if (d.open) sec.onOpen(); });
      if (sec.open) d.open = true;
      d.appendChild(el('summary', null, sec.title));
      var inner = el('div', 'sec-body');
      if (sec.hint) inner.appendChild(el('div', 'hint', sec.hint));
      if (sec.custom) sec.custom(inner);
      (sec.fields || []).forEach(function (f) { inner.appendChild(buildField(f)); });
      if (sec.after) sec.after(inner);
      d.appendChild(inner);
      body.appendChild(d);
    });
    var saved = null;
    try { saved = window.localStorage.getItem('draftlist.settingsTab'); } catch (e) { /* private mode */ }
    showTab(tabs[saved] && !tabs[saved].sub ? saved : 'This break');
  }

  DL.refreshAll = refreshAll;
  DL.settingsUI = { openSub: openSub, leaveSub: leaveSub, build: build, sync: sync, refreshSession: refreshSession, set: set, button: button, syncData: function () { dat.dirty = false; syncData(true); } };
})();
