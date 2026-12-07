/*
 * render.js: canvas scaling, theme variables, box geometry, and the list itself.
 * All user strings go through textContent (via DL.el); no innerHTML with user data.
 */
(function () {
  'use strict';

  var DL = window.DL;
  var el = DL.el;
  var pending = false; // a render was requested while a cell was being edited

  function $(id) { return document.getElementById(id); }

  DL.effectiveColors = function () {
    var s = DL.store.settings;
    var th = DL.THEMES[s.theme] || DL.THEMES.light;
    return {
      bg: DL.validHex(s.bgColor) || th.bg,
      text: DL.validHex(s.textColor) || th.text,
      secondary: DL.validHex(s.secondaryColor) || th.secondary,
      accent: DL.validHex(s.accentColor) || th.accent,
      stroke: DL.validHex(s.strokeColor) || th.stroke
    };
  };

  DL.fontStack = function () {
    var s = DL.store.settings;
    if (s.fontFamily === 'custom') {
      // Strip characters that could break out of the CSS value.
      var name = String(s.customFont || '').replace(/["'`;{}\\<>()]/g, '').trim();
      return name ? '"' + name + '", ' + DL.FONTS.system.stack : DL.FONTS.system.stack;
    }
    return (DL.FONTS[s.fontFamily] || DL.FONTS.system).stack;
  };

  // Canvas, safe area and box rectangles in canvas pixels.
  DL.geometry = function () {
    var s = DL.store.settings;
    var W = s.canvasW, H = s.canvasH;
    var safe = {
      x: s.safeLeft,
      y: s.safeTop,
      w: Math.max(0, W - s.safeLeft - s.safeRight),
      h: Math.max(0, H - s.safeTop - s.safeBottom)
    };
    var bw = s.boxFill ? safe.w : Math.min(s.boxW, safe.w);
    var bh = s.boxFill ? safe.h : Math.min(s.boxH, safe.h);
    var bx = safe.x + (s.boxAlignX === 'left' ? 0 : s.boxAlignX === 'right' ? safe.w - bw : (safe.w - bw) / 2);
    var by = safe.y + (s.boxAlignY === 'top' ? 0 : s.boxAlignY === 'bottom' ? safe.h - bh : (safe.h - bh) / 2);
    return { W: W, H: H, safe: safe, box: { x: bx, y: by, w: bw, h: bh } };
  };

  function place(node, r) {
    node.style.left = r.x + 'px';
    node.style.top = r.y + 'px';
    node.style.width = r.w + 'px';
    node.style.height = r.h + 'px';
  }

  // Apply settings that affect styling/geometry (not the row content).
  DL.applyStyles = function () {
    var s = DL.store.settings, c = DL.effectiveColors(), g = DL.geometry();
    var dark = s.theme === 'dark';
    var bg = DL.runtimeBg || s.previewBg;
    document.documentElement.className = 'bg-' + bg + ' theme-' + (dark ? 'dark' : 'light');

    var stage = $('stage');
    stage.style.width = g.W + 'px';
    stage.style.height = g.H + 'px';
    var vars = {
      '--text': c.text,
      '--muted': c.secondary,
      '--accent': c.accent,
      '--accent-soft': DL.rgba(c.accent, dark ? 0.22 : 0.13),
      '--chip-bg': DL.rgba(c.text, dark ? 0.09 : 0.06),
      '--line': DL.rgba(c.text, dark ? 0.1 : 0.08),
      '--zebra': DL.rgba(c.text, dark ? 0.045 : 0.035),
      '--box-bg': DL.rgba(c.bg, DL.clamp(s.bgOpacity, 0, 100) / 100),
      '--stroke': c.stroke,
      '--stroke-w': Math.max(0, s.strokeWidth) + 'px',
      '--radius': Math.max(0, s.radius) + 'px',
      '--pad': Math.max(0, s.padding) + 'px',
      '--blur': Math.max(0, s.blur) + 'px',
      '--font': DL.fontStack(),
      '--name-weight': String(s.nameWeight),
      '--hl-dur': Math.max(1, s.highlightSeconds) + 's'
    };
    Object.keys(vars).forEach(function (k) { stage.style.setProperty(k, vars[k]); });

    place($('guides'), g.safe);
    document.body.classList.toggle('guides-on', !!s.showGuides);

    var box = $('box');
    place(box, g.box);
    box.hidden = g.box.w <= 0 || g.box.h <= 0;
    box.classList.toggle('zebra', !!s.zebra);
    box.classList.toggle('separators', !!s.separators);
    box.classList.toggle('tnum', !!s.tabularNums);
    box.classList.toggle('shadow', !!s.shadow);
    box.classList.toggle('blur', s.blur > 0);

    DL.layoutViewport();
  };

  // Scale the fixed-size canvas to fit the window (1:1 at 1080x1920).
  DL.COMPACT_WIDTH = 640;
  DL.isCompact = function () {
    if (DL.view === 'overlay') return false;
    if (window.innerWidth < DL.COMPACT_WIDTH) return true; // OBS dock, narrow window
    // Phones: the fixed-size canvas can widen the layout viewport, so also
    // look at the physical screen on touch devices.
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return !!touch && Math.min(window.screen.width, window.screen.height) < DL.COMPACT_WIDTH;
  };

  DL.layoutViewport = function () {
    var s = DL.store.settings, stage = $('stage');
    var compact = DL.isCompact();
    if (compact !== document.body.classList.contains('compact')) {
      document.body.classList.toggle('compact', compact);
      if (DL.booted) DL.render(); // font sizes / layout change
    }
    if (compact) {
      stage.style.transform = 'none';
      stage.style.left = stage.style.top = '';
      return;
    }
    var panelW = 0;
    if (document.body.classList.contains('panel-open')) {
      panelW = $('panel').offsetWidth;
      if (window.innerWidth - panelW < 240) panelW = 0; // narrow window: just overlay
    }
    var vw = window.innerWidth - panelW, vh = window.innerHeight;
    var sc = Math.min(vw / s.canvasW, vh / s.canvasH);
    if (!(sc > 0) || !isFinite(sc)) sc = 1;
    stage.style.transform = Math.abs(sc - 1) < 1e-4 ? 'none' : 'scale(' + sc + ')';
    stage.style.left = Math.max(0, (vw - s.canvasW * sc) / 2) + 'px';
    stage.style.top = Math.max(0, (vh - s.canvasH * sc) / 2) + 'px';
  };

  /* ---------- list ---------- */

  function columnSpec(s, st, teamVis) {
    var cols = [];
    var n = st.rows.length;
    if (s.showNum) cols.push({ key: 'num', w: (String(n).length * 0.62 + 0.15).toFixed(2) + 'em', label: '#' });
    // Buyer and team share the flexible space; when teams are showing they
    // get the bigger share (team names are longer than most handles).
    cols.push({ key: 'buyer', w: teamVis ? 'minmax(0, 1fr)' : 'minmax(0, 1.35fr)', label: 'Buyer' });
    if (s.showSaleType) {
      // Size the chip column from the longest type actually used (chip text
      // is 0.72em). With no specials sold yet it stays a narrow click target.
      var maxLen = 0;
      st.rows.forEach(function (r) { if (r.saleType && r.saleType.length > maxLen) maxLen = r.saleType.length; });
      var tw = maxLen ? Math.min(11, maxLen * 0.42 + 1.1) : 1.5;
      cols.push({ key: 'saleType', w: tw.toFixed(2) + 'em', label: maxLen ? 'Type' : '' });
    }
    if (s.showPrice) {
      var maxP = 5;
      st.rows.forEach(function (r) { var f = DL.formatPrice(r.price); if (f.length > maxP) maxP = f.length; });
      cols.push({ key: 'price', w: (maxP * 0.6 + 0.3).toFixed(2) + 'em', label: 'Price' });
    }
    if (teamVis) cols.push({ key: 'team', w: 'minmax(0, 1.7fr)', label: 'Team' });
    if (s.showTimes) cols.push({ key: 'time', w: '4.8em', label: 'Sold' });
    return cols;
  }

  function rowTitle(r, i, pos) {
    return 'Pick ' + (pos + 1) + ' (entry slot ' + (i + 1) + ')' +
      '\nSold: ' + (DL.fmtDateTime(r.soldAt) || '—') +
      '\nUpdated: ' + (DL.fmtDateTime(r.updatedAt) || '—') +
      '\nTeam assigned: ' + (DL.fmtDateTime(r.teamAssignedAt) || '—');
  }

  function textSpan(cell, text) { cell.appendChild(el('span', 'v', text)); }

  function editable(field) {
    var c = el('div', 'c c-' + field + ' editable');
    c.setAttribute('data-field', field);
    return c;
  }

  function buildRow(r, i, pos, cols, ctx) {
    var s = ctx.s;
    var row = el('div', 'row ' + (DL.hasSale(r) ? 'sold' : 'open'));
    row.setAttribute('data-row', String(i));
    row.setAttribute('role', 'listitem');
    row.title = rowTitle(r, i, pos);
    if (ctx.recent && ctx.recent.row === i) {
      row.classList.add('recent');
      // Negative delay keeps the fade continuous across re-renders.
      row.style.setProperty('--hl-delay', (-ctx.recent.elapsed).toFixed(2) + 's');
    }
    cols.forEach(function (col) {
      var cell;
      switch (col.key) {
        case 'num':
          cell = el('div', 'c c-num');
          textSpan(cell, String(pos + 1));
          break;
        case 'buyer':
          cell = editable('buyer');
          if (r.buyer) textSpan(cell, r.buyer);
          else { cell.classList.add('empty'); textSpan(cell, s.emptyLabel); }
          break;
        case 'saleType':
          cell = editable('saleType');
          if (r.saleType) {
            var chip = el('span', 'chip', r.saleType);
            if (s.defaultSaleType && r.saleType === s.defaultSaleType) chip.classList.add('default');
            cell.appendChild(chip);
          } else {
            cell.classList.add('empty');
          }
          break;
        case 'price':
          cell = editable('price');
          if (r.price != null) textSpan(cell, DL.formatPrice(r.price));
          else cell.classList.add('empty');
          break;
        case 'team':
          cell = editable('team');
          if (r.team) {
            textSpan(cell, r.team);
            if (ctx.dupes[r.team.toLowerCase()] > 1) {
              cell.classList.add('dup');
              cell.title = 'This team is assigned to more than one spot';
            } else if (!ctx.inList[r.team.toLowerCase()]) {
              cell.classList.add('dup');
              cell.title = 'This team is not in the active team list';
            }
          } else {
            cell.classList.add('empty');
            if (ctx.assigning) textSpan(cell, '—');
          }
          break;
        case 'time':
          cell = el('div', 'c c-time');
          if (r.soldAt && DL.hasSale(r)) textSpan(cell, DL.fmtTime(r.soldAt));
          break;
      }
      row.appendChild(cell);
    });
    return row;
  }

  function recentInfo(s, st) {
    if (!s.highlightRecent || !st.lastActivity) return null;
    var elapsed = (Date.now() - Date.parse(st.lastActivity.t)) / 1000;
    if (!(elapsed >= 0)) elapsed = 0;
    if (elapsed >= s.highlightSeconds) return null;
    return { row: st.lastActivity.row, elapsed: elapsed };
  }

  // Shrink-to-fit: rows split the list height evenly; font follows row height.
  function fit(s, n, hasFooter) {
    var box = $('box');
    n = Math.max(1, n);
    var minF = Math.max(6, s.minFont), maxF = Math.max(minF, s.maxFont);
    var inner = box.clientHeight - 2 * Math.max(0, s.padding);
    var extra = (s.showHeader ? 1.9 : 0) + (s.showColumnLabels ? 0.8 : 0) + (hasFooter ? 1.3 : 0);
    var est = inner / (n + extra);
    box.style.setProperty('--hfont', DL.clamp(est * 0.72, minF, maxF * 1.2).toFixed(2) + 'px');
    box.style.setProperty('--rfont', DL.clamp(est * 0.55, minF, maxF).toFixed(2) + 'px');
    // Measure the real list height (header/footer now sized) and refine.
    var listH = $('list').clientHeight;
    if (listH > 0) box.style.setProperty('--rfont', DL.clamp((listH / n) * 0.55, minF, maxF).toFixed(2) + 'px');
  }

  DL.render = function () {
    if (DL.editor && DL.editor.isEditing()) { pending = true; return; }
    pending = false;
    var s = DL.store.settings, st = DL.store.state, c = DL.counts();
    var assigning = st.phase === 'assigning';
    var teamVis = DL.teamColumnVisible();
    var box = $('box');
    box.classList.toggle('team-dim', teamVis && !assigning && s.teamInFilling === 'dim');

    // Header
    $('hdr').hidden = !s.showHeader;
    $('title').textContent = s.title;
    var bn = st.breakName || '';
    $('break-name').textContent = bn;
    $('break-name').classList.toggle('empty', !bn);
    $('title-sep').classList.toggle('empty', !bn);
    var prog = $('progress');
    prog.hidden = !s.showProgress;
    prog.textContent = assigning
      ? 'Assigning teams · ' + c.assigned + '/' + c.total
      : 'Filling · ' + c.sold + '/' + c.total;

    // Columns
    var cols = columnSpec(s, st, teamVis);
    box.style.setProperty('--cols', cols.map(function (x) { return x.w; }).join(' '));
    var ch = $('colhead');
    ch.textContent = '';
    ch.hidden = !s.showColumnLabels;
    cols.forEach(function (col) { ch.appendChild(el('div', 'h h-' + col.key, col.label)); });

    // Rows
    var dupes = {};
    st.rows.forEach(function (r) { if (r.team) { var k = r.team.toLowerCase(); dupes[k] = (dupes[k] || 0) + 1; } });
    var inList = {};
    st.teams.forEach(function (t) { inList[t.toLowerCase()] = 1; });
    var ctx = { s: s, assigning: assigning, dupes: dupes, inList: inList, recent: recentInfo(s, st) };
    var frag = document.createDocumentFragment();
    DL.displayOrder().forEach(function (i, pos) { frag.appendChild(buildRow(st.rows[i], i, pos, cols, ctx)); });
    var list = $('list');
    list.textContent = '';
    list.appendChild(frag);

    // Footer
    var showF = !!(s.footerTotal || s.footerOpen);
    $('ftr').hidden = !showF;
    $('ftr-total').textContent = s.footerTotal ? 'Total ' + DL.formatPrice(c.revenue) : '';
    $('ftr-open').textContent = !s.footerOpen ? '' :
      c.open === 0 ? 'Sold out' : c.open + ' spot' + (c.open === 1 ? '' : 's') + ' open';

    fit(s, st.rows.length, showF);
    if (DL.settingsUI) DL.settingsUI.refreshSession();
  };

  // Run a render that was deferred during editing.
  DL.flushRender = function () { if (pending) DL.render(); };

  // Team autocomplete: only teams not yet used by other rows.
  DL.buildDatalist = function (exceptRow) {
    var dl = $('team-options'), st = DL.store.state, used = {};
    dl.textContent = '';
    st.rows.forEach(function (r, i) { if (r.team && i !== exceptRow) used[r.team.toLowerCase()] = 1; });
    st.teams.forEach(function (t) {
      if (used[t.toLowerCase()]) return;
      var o = document.createElement('option');
      o.value = t;
      dl.appendChild(o);
    });
  };
})();
