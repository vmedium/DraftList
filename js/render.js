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
  // The least height the buyer list can have and still show every spot at
  // the smallest font size (Look > Typography > Min font size): one row per
  // spot plus the header, column labels and footer when they are on, plus the
  // padding. Below this the rows could not fit, so the Height setting is
  // never allowed under it. (Same arithmetic as fit() below.)
  DL.minBoxH = function () {
    var s = DL.store.settings, n = Math.max(1, DL.store.state.rows.length);
    var extra = (s.showHeader ? 1.9 : 0) + (s.showColumnLabels ? 0.8 : 0) + ((s.footerTotal || s.footerOpen) ? 1.3 : 0);
    var inner = (n + extra) * Math.max(6, s.minFont) / 0.55;
    var h = Math.ceil((inner + 2 * Math.max(0, s.padding)) / 2) * 2; // even, like the slider's steps
    return Math.min(h, s.canvasH);
  };

  // How wide a full row is, in em of the row text plus a few fixed pixels,
  // counting every column this break will ever show (the team column too,
  // even before it appears) and the widest things that can turn up in them:
  // a buyer name at the longest length the text is sized for, the widest
  // sale type on the list, a four-figure price. Using the worst case up
  // front is what lets the list have ONE final text size for the whole break.
  //
  // It is also the same for every break type: the columns counted are the
  // ones ANY type shows (a Draft Order break has sale type and price, a
  // Random Team break may not). So one Size gives the same text size whether
  // the next break is Draft Order or Random Team; a type with fewer columns
  // simply draws a narrower list.
  function fullRowEm() {
    var s = DL.store.settings, st = DL.store.state;
    var em = 0, px = 0, cols = 0;
    var anySaleType = !!(s.showSaleType || s.showSaleTypeRandom), anyPrice = !!(s.showPrice || s.showPriceRandom);
    if (s.showNum) { em += String(st.rows.length).length * 0.62 + 0.15; cols++; }
    em += fitEm(BUYER_FIT_EM) + 0.4; cols++;
    if (anySaleType) {
      var chip = 0;
      [DL.STANDARD_LABEL].concat(s.saleTypes || []).forEach(function (t) {
        chip = Math.max(chip, 0.72 * (textEm(t, 600) * 1.06 + 1.5));
      });
      em += Math.min(12, chip); px += 6; cols++;
    }
    if (anyPrice) { em += fitEm(textEm(DL.formatPrice(8888), 600)) + 0.1; px += 3; cols++; }
    if (s.showTeam) {
      em += fitEm(teamNameEm(st.teams)) + (st.teams.some(function (t) { return DL.teamLogoSrc(t); }) ? 2.15 : 0);
      px += 6; cols++;
    }
    if (s.showTimes) { em += 4.8; cols++; }
    em += 1.1 + Math.max(0, cols - 1) * DL.clamp(s.colGap, 0, 3); // row padding + gaps between columns
    // + the box's own padding and outline, and a hair for rounding.
    px += 2 + 2 * Math.max(0, s.padding) + 2 * Math.max(0, s.strokeWidth);
    return { em: em, px: px };
  }

  // The least width the list can have: a full row at the smallest font size.
  DL.minBoxW = function () {
    var s = DL.store.settings, r = fullRowEm();
    return Math.min(Math.ceil((r.em * Math.max(6, s.minFont) + r.px) / 2) * 2, s.canvasW);
  };

  // The list's FINAL text size: what fits a full row across the Size
  // (width), within the Min / Max font sizes, and held back only if the
  // full list would then run off the bottom of the frame. Auto size only ever adds a little to this early on (see fit()).
  DL.baseFont = function () {
    var s = DL.store.settings, g = DL.geometry().box, r = fullRowEm();
    var minF = Math.max(6, s.minFont), maxF = Math.max(minF, s.maxFont);
    var n = Math.max(1, DL.store.state.rows.length);
    var extra = (s.showHeader ? 1.9 : 0) + (s.showColumnLabels ? 0.8 : 0) + ((s.footerTotal || s.footerOpen) ? 1.3 : 0);
    var byHeight = ((g.h - 2 * Math.max(0, s.padding)) / (n + extra)) * 0.55;
    var byWidth = (g.w - r.px) / r.em;
    return DL.clamp(Math.min(byHeight, byWidth), minF, maxF);
  };
  // How much bigger than that the text is when the list is empty: the
  // "How much larger" setting, as a fraction (0.5 = 50% larger).
  DL.earlyBoost = function () { return DL.clamp(Number(DL.store.settings.earlyBoost) || 0, 0, 150) / 100; };

  DL.geometry = function () {
    var s = DL.store.settings;
    var W = s.canvasW, H = s.canvasH;
    var safe = {
      x: s.safeLeft,
      y: s.safeTop,
      w: Math.max(0, W - s.safeLeft - s.safeRight),
      h: Math.max(0, H - s.safeTop - s.safeBottom)
    };
    // Box: explicit rect, kept on the canvas. The safe area doesn't move it.
    // Width and height are the MOST the list may use; it is drawn to fit
    // its content inside them (see fit()).
    // The host sets one thing, the width ("Size"). There is no height
    // setting: every spot has to fit eventually, so the height follows from
    // the width's text size. The only height limit is the room there is
    // below the list's Y position (and never less than the full list needs
    // at the smallest font size, in which case the list sits higher).
    var bw = DL.clamp(Math.max(s.boxW, DL.minBoxW()), 0, W);
    var bh = DL.clamp(Math.max(H - Math.max(0, s.boxY), DL.minBoxH()), 0, H);
    var bx = DL.clamp(s.boxX, 0, Math.max(0, W - bw)), by = DL.clamp(s.boxY, 0, Math.max(0, H - bh));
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
      '--box-bg-solid': DL.rgba(c.bg, 0.97), // reveal card: always readable
      '--box-bg-opaque': DL.rgba(c.bg, 1),    // hype window: nothing shows through
      '--stroke': c.stroke,
      '--stroke-w': Math.max(0, s.strokeWidth) + 'px',
      '--radius': Math.max(0, s.radius) + 'px',
      '--pad': Math.max(0, s.padding) + 'px',
      '--blur': Math.max(0, s.blur) + 'px',
      '--font': DL.fontStack(),
      '--name-weight': String(s.nameWeight),
      '--hl-dur': Math.max(1, s.highlightSeconds) + 's',
      '--col-gap': DL.clamp(s.colGap, 0, 3) + 'em'
    };
    Object.keys(vars).forEach(function (k) { stage.style.setProperty(k, vars[k]); });
    var strip = $('mqstrip'); // lives outside the stage, needs the same colors and font
    if (strip) Object.keys(vars).forEach(function (k) { strip.style.setProperty(k, vars[k]); });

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
    if (DL.view === 'overlay' || DL.view === 'marquee') return false;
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
      panelW = $('panel').offsetWidth + 32; // + its 16px margins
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

  // Text width in em of the row font, measured with the real font. Columns
  // are sized from these so they're no wider than their contents.
  var measureCtx = null, measureCache = {};
  function textEm(text, weight) {
    var font = DL.fontStack(), key = weight + '|' + font + '|' + text;
    if (measureCache[key] != null) return measureCache[key];
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = weight + ' 100px ' + font;
    return (measureCache[key] = measureCtx.measureText(text).width / 100);
  }
  // Rendered text runs ~3% wider than canvas measures; a hair of slack too.
  function fitEm(em) { return em * 1.03 + 0.08; }

  // Width of the longest team name (team cells are weight 500).
  function teamNameEm(teams) {
    var em = 4;
    teams.forEach(function (t) { em = Math.max(em, textEm(t, 500)); });
    return em;
  }

  // The text only shrinks to fit a buyer name up to about this wide (roughly
  // 18 characters). A longer name is cut with "…" instead, so one very long
  // name can't make the whole list tiny.
  var BUYER_FIT_EM = 10;

  function columnSpec(s, st, teamVis) {
    var cols = [];
    var n = st.rows.length;
    if (s.showNum) cols.push({ key: 'num', w: (String(n).length * 0.62 + 0.15).toFixed(2) + 'em', label: '#' });
    // Buyer and team share the flexible space; when teams are showing they
    // get the bigger share (team names are longer than most handles).
    // Room the buyer column needs: the longest handle in the list.
    var buyerEm = 4;
    st.rows.forEach(function (r) { if (r.buyer) buyerEm = Math.max(buyerEm, textEm(r.buyer, s.nameWeight)); });
    // + the space kept after the name when the box hugs its content
    // (#box.hug .c-buyer has padding-right: 0.35em). Without it the font is
    // sized a touch too big and the longest names get cut off.
    cols.push({ key: 'buyer', w: 'minmax(0, 1fr)', need: fitEm(Math.min(buyerEm, BUYER_FIT_EM)) + 0.4, label: 'Buyer' });
    if (DL.showSaleType()) {
      // Size the chip column from the longest type actually used (chip text
      // is 0.72em). With no specials sold yet it stays a narrow click target.
      // Chip = text at 0.72em (weight 600) + 0.6em padding each side, in
      // chip em; sized from the widest chip actually shown.
      var chipEm = 0;
      var overlay = DL.view === 'overlay';
      function chipW(label) { return 0.72 * (textEm(label, 600) * 1.06 + 1.5); }
      st.rows.forEach(function (r) {
        if (overlay && r.price == null) return; // not shown to viewers yet
        var label = r.saleType || (DL.hasSale(r) ? DL.STANDARD_LABEL : '');
        if (label) chipEm = Math.max(chipEm, chipW(label));
      });
      // Dock, while selling: room for the Standard chip on the next open spot.
      if (!overlay && document.body.classList.contains('compact') && st.phase !== 'assigning' && st.step !== 'setup' &&
          st.rows.some(function (r) { return !DL.hasSale(r); })) {
        chipEm = Math.max(chipEm, chipW(DL.STANDARD_LABEL));
      }
      var tw = chipEm ? Math.min(12, chipEm) : 1.5;
      // One fixed width for every row (rows are separate grids, so content-
      // sized columns wouldn't line up), from the measured widest chip.
      // + a few px: small text renders a touch wider than it measures.
      cols.push({ key: 'saleType', w: chipEm ? 'calc(' + tw.toFixed(2) + 'em + 6px)' : tw.toFixed(2) + 'em', em: tw, label: chipEm ? 'Type' : '' });
    }
    if (DL.showPrice()) {
      // Prices are weight 600 with tabular figures: measure the widest one.
      var priceEm = textEm('$000', 600);
      st.rows.forEach(function (r) {
        if (r.price != null) priceEm = Math.max(priceEm, textEm(DL.formatPrice(r.price), 600));
      });
      var pw = fitEm(priceEm) + 0.1;
      cols.push({ key: 'price', w: 'calc(' + pw.toFixed(2) + 'em + 3px)', em: pw, label: 'Price' });
    }
    // Team column: exactly as wide as the longest team name in the list.
    if (teamVis) {
      // Sized for the longest team name in the list (not just those assigned
      // so far), so the column doesn't jump as teams fill in.
      var tEm = fitEm(teamNameEm(st.teams));
      // Room for the logo in front of the name (1.15em + 0.35em gap).
      if (st.teams.some(function (t) { return DL.teamLogoSrc(t); })) tEm += 2.15;
      // In the narrow dock a fixed team column would squeeze the buyer down
      // to a letter, so there the two share the space (long names shorten).
      var dock = DL.view !== 'overlay' && document.body.classList.contains('compact');
      cols.push({ key: 'team', w: dock ? 'minmax(0, 1.3fr)' : 'calc(' + tEm.toFixed(2) + 'em + 6px)', em: tEm, label: 'Team' });
    }
    if (s.showTimes) cols.push({ key: 'time', w: '4.8em', label: 'Sold' });
    return cols;
  }

  function textSpan(cell, text) { cell.appendChild(el('span', 'v', text)); }

  // Team logo <img>; hidden (space kept) if it can't load, e.g. offline.
  function logoImg(src, cls) {
    var img = document.createElement('img');
    img.className = cls;
    img.alt = '';
    img.src = src;
    img.onerror = function () { this.style.visibility = 'hidden'; };
    return img;
  }

  // Fetch every logo once up front so nothing pops in on stream.
  var preloaded = {};
  DL.preloadLogos = function () {
    (DL.store.state.teams || []).forEach(function (t) {
      var u = DL.teamLogo(t);
      if (u && !preloaded[u]) { preloaded[u] = new Image(); preloaded[u].src = u; }
    });
  };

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
          else if (i === ctx.nextOpen) { cell.classList.add('empty', 'hint'); textSpan(cell, 'click to add buyer name'); }
          else { cell.classList.add('empty'); textSpan(cell, s.emptyLabel); }
          break;
        case 'saleType':
          cell = editable('saleType');
          // Viewers only see a type once the sale has its price.
          var showType = DL.view !== 'overlay' || r.price != null;
          if (r.saleType && showType) {
            // Specials stand out: Spin 2 Pick 1 purple, Stash or Pass blue.
            var chip = el('span', 'chip kind-' + DL.spinKind(r.saleType), r.saleType);
            cell.appendChild(chip);
          } else if (DL.hasSale(r) && showType) {
            // A sold spot with no special type still shows something.
            cell.appendChild(el('span', 'chip standard', DL.STANDARD_LABEL));
          } else if (i === ctx.nextOpen) {
            // Next open spot in the dock: Standard from the start (it's what
            // the sale will be unless another type is picked).
            cell.classList.add('hint');
            cell.appendChild(el('span', 'chip standard', DL.STANDARD_LABEL));
          } else {
            cell.classList.add('empty');
          }
          break;
        case 'price':
          cell = editable('price');
          if (r.price != null) textSpan(cell, DL.formatPrice(r.price));
          else {
            cell.classList.add('empty');
            // Next open spot in the dock: a placeholder price, so the whole
            // row reads as something to fill in.
            if (i === ctx.nextOpen) { cell.classList.add('hint'); textSpan(cell, '$$'); }
          }
          break;
        case 'team':
          cell = editable('team');
          if (ctx.fxRows && ctx.fxRows[i]) cell.classList.add('shuffling');
          if (r.team) {
            var logo = DL.teamLogo(r.team);
            if (logo) {
              // Fixed-size box that clips an oversized logo: legible without
              // ever changing the row height.
              var lb = el('span', 'team-logo-box');
              lb.appendChild(logoImg(logo, 'team-logo'));
              cell.appendChild(lb);
            }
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
            if (ctx.assigning || (DL.isRandom() && DL.hasSale(r))) textSpan(cell, '—');
          }
          break;
        case 'time':
          cell = el('div', 'c c-time');
          if (r.soldAt && DL.hasSale(r)) textSpan(cell, DL.fmtTime(r.soldAt));
          break;
      }
      row.appendChild(cell);
    });
    // Editor only: an X at the end of a row that has anything in it.
    if (DL.view !== 'overlay' && (r.buyer || r.price != null || r.saleType || r.team)) {
      var x = el('button', 'row-x', '×');
      x.type = 'button';
      x.tabIndex = -1;
      x.title = 'Clear this spot (Undo brings it back)';
      x.setAttribute('aria-label', 'Clear spot ' + (pos + 1));
      row.appendChild(x);
    }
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
  // Largest row font (px) at which every column fits the box width: fixed
  // columns are sized in em, and buyer / team need room for a name.
  // Room (in em) a name column needs: ~12-14 character handles, team names.
  var NAME_EM = { buyer: 8, team: 9.5 };
  function widthCapFont(cols, s) {
    var g = DL.geometry().box;
    var innerW = g.w - 2 * Math.max(0, s.padding) - 2 * Math.max(0, s.strokeWidth);
    var fixed = 1.1 + Math.max(0, cols.length - 1) * s.colGap; // row padding + column gaps
    var flex = [], totalFr = 0;
    cols.forEach(function (c) {
      // Fixed pixels inside a column width, e.g. "calc(4.18em + 6px)".
      var px = /\+\s*([\d.]+)px/.exec(c.w);
      if (px) innerW -= +px[1];
      var fr = /([\d.]+)fr/.exec(c.w);
      if (fr) { flex.push({ need: c.need || NAME_EM[c.key] || 6, fr: +fr[1] }); totalFr += +fr[1]; }
      else if (c.em != null) fixed += c.em;
      else if (/em$/.test(c.w)) fixed += parseFloat(c.w) || 0;
    });
    // The grid shares spare width by fr, so the flexible part must be big
    // enough that every name column gets its share.
    var flexEm = 0;
    flex.forEach(function (c) { flexEm = Math.max(flexEm, c.need * totalFr / c.fr); });
    var em = fixed + flexEm;
    // A hair under, so rounding never costs the last letter.
    return em > 0 ? (innerW - 2) / em : Infinity;
  }

  // Shrink the header until the title line fits (it scales with its font).
  function fitHeader(box, minF) {
    var title = box.querySelector('.hdr .title');
    if (!title || box.querySelector('.hdr').hidden) return;
    for (var k = 0; k < 3 && title.scrollWidth > title.clientWidth + 1; k++) {
      var hf = parseFloat(box.style.getPropertyValue('--hfont')) || 24;
      var next = Math.max(minF, hf * (title.clientWidth / title.scrollWidth) * 0.98);
      if (next >= hf) break;
      box.style.setProperty('--hfont', next.toFixed(2) + 'px');
    }
  }

  // Assigning adds a team column. Instead of squeezing the text, widen the
  // box by one team name at the size the text has without that column.
  // Size the list's text and let the box fit its content.
  //
  //  - The text's final size is DL.baseFont(): what fits the full list.
  //  - With "Larger text while the list is short" on, the text starts larger
  //    (by the "How much larger at the start" setting)
  //    and eases down evenly to the final size as the list fills. (Only sold
  //    spots plus a few open ones are listed meanwhile, so the box is short.) With it off, every spot shows at the final
  //    size from the start.
  //  - Either way the box is as wide and as tall as its content, never more
  //    than Max width x Max height.
  function fit(s, n, hasFooter, collapsed, cols) {
    var box = $('box');
    n = Math.max(1, n);
    var minF = Math.max(6, s.minFont), maxF = Math.max(minF, s.maxFont);
    var compactEditor = document.body.classList.contains('compact');
    box.classList.toggle('collapsed', !compactEditor);
    if (compactEditor) {
      // The dock has its own fixed text sizes (styles.css); nothing to fit.
      box.style.setProperty('--rfont', '12px');
      box.style.setProperty('--hfont', '13.5px');
      return;
    }
    var total = Math.max(1, DL.store.state.rows.length);
    var base = DL.baseFont();
    var early = collapsed ? DL.earlyBoost() * (1 - Math.min(1, n / total)) : 0;
    // Bigger early on, but never past Max font size or the width the
    // columns showing right now can take.
    var f = Math.min(base * (1 + early), maxF, Math.max(base, widthCapFont(cols, s)));
    f = Math.max(minF, f);
    box.style.setProperty('--rfont', f.toFixed(2) + 'px');
    box.style.setProperty('--row-h', (f / 0.55).toFixed(2) + 'px');
    box.style.setProperty('--hfont', DL.clamp(f * 1.31, minF, maxF * 1.2).toFixed(2) + 'px');
    box.style.height = 'auto';
    box.style.maxHeight = DL.geometry().box.h + 'px';
    hugWidth(box, s);
    fitHeader(box, minF);
  }

  // Auto size: the box is only as wide as its contents need (longest name,
  // chips, prices, header), up to its Width setting, so there's no dead gap.
  function hugWidth(box, s) {
    var w = DL.geometry().box.w;
    // Always: as wide as the content needs, never wider than Max width.
    box.classList.add('hug');
    if (true) {
      box.style.width = 'max-content';
      box.style.maxWidth = w + 'px';
      box.style.minWidth = '';
      // The header may shrink to fit the rows, but not below ~90% of the row
      // text: if it needs more room at that size, the box widens for it.
      var hdr = box.querySelector('.hdr'), title = box.querySelector('.hdr .title'), prog = $('progress');
      if (hdr && !hdr.hidden && title) {
        var rf = parseFloat(box.style.getPropertyValue('--rfont')) || 20;
        var hf = parseFloat(box.style.getPropertyValue('--hfont')) || rf;
        // (It used to be allowed down to 90% of the row text, which left a
        // short list with a title smaller than its rows.)
        var floor = Math.min(hf, rf * 1.15);
        box.style.setProperty('--hfont', floor.toFixed(2) + 'px');
        var cs = getComputedStyle(hdr);
        var need = title.scrollWidth + (prog && !prog.hidden ? prog.offsetWidth : 0) +
          parseFloat(cs.columnGap || 0) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) +
          2 * (Math.max(0, s.padding) + Math.max(0, s.strokeWidth)) + 2;
        box.style.minWidth = Math.min(need, w) + 'px';
        box.style.setProperty('--hfont', hf.toFixed(2) + 'px'); // fitHeader shrinks from here
      }
    } else {
      box.style.width = w + 'px';
      box.style.maxWidth = '';
      box.style.minWidth = '';
    }
  }

  // Teams bar: a full-width grid with a box for every team, 16 per row, in
  // team-list order. Available teams are in full color; taken ones are
  // dimmed. Uses the same cached logo files as the list (a team without a
  // logo shows its name).
  var TEAMS_PER_ROW = 16;
  function renderTeamsPanel() {
    var node = $('teamsleft');
    if (!node) return;
    var s = DL.store.settings, st = DL.store.state, taken = {};
    node.hidden = !s.showTeamsPanel || !st.teams.length;
    if (node.hidden) { node.textContent = ''; return; }
    st.rows.forEach(function (r) { if (r.team) taken[r.team.toLowerCase()] = 1; });

    var box = $('box');
    node.style.top = Math.max(0, s.teamsPanelY) + 'px';
    node.style.height = Math.max(60, s.teamsPanelH) + 'px';
    node.style.setProperty('--tl-cols', String(TEAMS_PER_ROW));
    node.style.setProperty('--tl-scale', String(DL.clamp(s.teamsLogoScale, 10, 500) / 100));
    node.style.setProperty('--tl-rows', String(Math.ceil(st.teams.length / TEAMS_PER_ROW)));
    node.classList.toggle('blur', box.classList.contains('blur'));
    node.classList.toggle('shadow', box.classList.contains('shadow'));

    // No title or count: just the grid, one box per team.
    node.textContent = '';
    var grid = el('div', 'tl-grid');
    st.teams.forEach(function (t) {
      var item = el('div', 'tl-item' + (taken[t.toLowerCase()] ? ' taken' : ''));
      item.title = t;
      var logo = DL.teamLogo(t);
      if (logo) item.appendChild(logoImg(logo, 'tl-logo'));
      else item.appendChild(el('span', 'tl-name', t.length <= 8 ? t : t.split(' ').pop())); // "Team 12", "Bears"
      grid.appendChild(item);
    });
    node.appendChild(grid);
  }

  // Marquee: one line of text that scrolls right to left in a thin row
  // under the team board, looping with no visible seam. Empty text = no row.
  //
  // It moves a WHOLE number of pixels every frame. A speed that works out to
  // a fraction of a pixel per frame (45 px/s at 30 fps = 1.5) lands the text
  // between pixels on every other frame, which shows as a shimmer / jitter.
  // So the speed setting is rounded to whole pixels per frame at the frame
  // rate the page is actually drawn at (OBS at 30 fps: 30, 60, 90... px/s).
  //
  // The row is only rebuilt when the text or width changes, so the scroll
  // never restarts because something else on the page was redrawn.
  var marqueeKey = '', mq = null; // mq: { track, half, x, last, dts, fps, vote, voteN, skip }
  var MQ_RATES = [24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144];
  // Exactly one frame loop, ever. (Starting another each time the text was
  // rebuilt stacked them up: the text then moved several steps per frame.)
  var mqLoop = false;
  function marqueeFrame(now) {
    if (!mq || !mq.track.isConnected) { mq = null; mqLoop = false; return; }
    var m = mq;
    var dt = m.last ? now - m.last : 0;
    m.last = now;
    // Work out the frame rate from the middle value of recent frame times
    // (one slow frame can't sway it), and only change our mind after the new
    // rate has held for 90 frames. A flickering estimate would change the
    // step size and read as a jump.
    if (dt > 2 && dt < 250) {
      m.dts.push(dt);
      if (m.dts.length > 61) m.dts.shift();
      if (m.dts.length >= 15) {
        var mid = m.dts.slice().sort(function (a, b) { return a - b; })[m.dts.length >> 1];
        var est = MQ_RATES.reduce(function (best, f) { return Math.abs(1000 / mid - f) < Math.abs(1000 / mid - best) ? f : best; }, 30);
        if (!m.fps) m.fps = est;
        else if (est === m.fps) m.voteN = 0;
        else if (est === m.vote) { if (++m.voteN >= 90) { m.fps = est; m.voteN = 0; } }
        else { m.vote = est; m.voteN = 1; }
      }
    }
    // Exactly the same move on every frame: never a catch-up after a slow
    // frame (that is a visible jump). Fast enough for a pixel or more per
    // frame: that many whole pixels. Slower: one pixel every few frames.
    var fps = m.fps || 30;
    var speed = DL.clamp(Number(DL.store.settings.marqueeSpeed) || 60, 5, 600);
    var perFrame = speed / fps, step = 0;
    if (perFrame >= 0.75) step = Math.max(1, Math.round(perFrame));
    else if (++m.skip >= Math.round(1 / perFrame)) { step = 1; m.skip = 0; }
    if (step) {
      m.x = (m.x + step) % m.half;
      m.track.style.transform = 'translate3d(' + (-m.x) + 'px,0,0)';
    }
    window.requestAnimationFrame(marqueeFrame);
  }

  // ?view=marquee: one still copy of the text (plus its separator), as wide
  // as it needs. This page never moves anything. It tells the plugin how big
  // the picture is, where it goes and how fast to slide it; the plugin tiles
  // and scrolls it inside OBS's own frame, so there is no browser-to-OBS
  // hand-off to miss.
  var stripKey = null;
  function renderMarqueeStrip() {
    var node = $('mqstrip');
    if (!node) return;
    var s = DL.store.settings, mg = DL.marqueeGeom(), text = mg.text;
    node.hidden = !mg.on;
    node.style.setProperty('--mq-h', mg.h + 'px');
    var info = { on: 0, w: 0, h: 0, top: 0, speed: 0 };
    if (mg.on) {
      var tkey = text + '|' + DL.fontStack() + '|' + mg.h;
      if (node.getAttribute('data-text') !== tkey) {
        node.textContent = '';
        node.style.width = '';
        var unit = el('span', 'mq-unit', text + '  \u2022  ');
        node.appendChild(unit);
        node.style.width = Math.ceil(unit.getBoundingClientRect().width) + 'px';
        node.setAttribute('data-text', tkey);
      }
      info = {
        on: 1, w: parseInt(node.style.width, 10) || 0, h: node.offsetHeight,
        top: mg.top,
        speed: DL.clamp(Number(s.marqueeSpeed) || 60, 5, 600)
      };
      if (!info.w || !info.h) info.on = 0;
    }
    var key = JSON.stringify(info);
    if (key === stripKey) return;
    stripKey = key;
    fetch('api/marquee', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: key })
      .catch(function () { stripKey = null; }); // try again on the next redraw
  }

  function renderMarquee() {
    var node = $('marquee');
    if (!node) return;
    if (DL.nativeMarquee) { node.hidden = true; return; } // the plugin draws it
    var mg = DL.marqueeGeom(), text = mg.text;
    var g = DL.geometry();
    node.hidden = !mg.on;
    if (!mg.on) { node.textContent = ''; marqueeKey = ''; mq = null; return; }
    node.style.top = mg.top + 'px';
    node.style.setProperty('--mq-h', mg.h + 'px');
    node.classList.toggle('blur', $('box').classList.contains('blur'));
    var key = text + '|' + g.W + '|' + DL.fontStack() + '|' + mg.h;
    if (key === marqueeKey && node.firstChild) return;

    var prev = mq;
    node.textContent = '';
    var track = el('div', 'mq-track');
    var unit = el('span', 'mq-unit', text + '  \u2022  ');
    track.appendChild(unit);
    node.appendChild(track);
    var unitW = Math.ceil(unit.getBoundingClientRect().width / (node.getBoundingClientRect().width / g.W || 1));
    if (!unitW || !isFinite(unitW)) { node.textContent = ''; marqueeKey = ''; return; } // not laid out (hidden view): try next render
    // Every copy gets the same whole-pixel width, so the loop point is exact.
    unit.style.width = unitW + 'px';
    // One "half" is the text repeated until it is wider than the frame; the
    // track is two halves, and sliding by exactly one half loops seamlessly.
    var reps = Math.ceil(g.W / unitW) + 1;
    for (var i = 1; i < reps * 2; i++) track.appendChild(unit.cloneNode(true));
    marqueeKey = key;
    // Keep what we already know about the frame rate across a rebuild.
    mq = { track: track, half: unitW * reps, x: 0, last: 0, dts: prev ? prev.dts : [], fps: prev ? prev.fps : 0, vote: 0, voteN: 0, skip: 0 };
    if (!mqLoop) { mqLoop = true; window.requestAnimationFrame(marqueeFrame); }
  }

  var previewTimer = null;
  DL.render = function () {
    if (DL.view === 'marquee') { renderMarqueeStrip(); return; }
    // Setup: the list is there to look at, not to type in, until Start selling.
    document.body.classList.toggle('locked', DL.view !== 'overlay' && DL.store.state.step === 'setup');
    // Full-size preview while a size slider is dragged: redraw when it ends.
    clearTimeout(previewTimer);
    if (DL.sizePreview()) {
      previewTimer = setTimeout(function () { if (DL.booted) DL.render(); },
        DL.SIZE_PREVIEW_MS - Math.abs(Date.now() - DL.store.settings.boxPreviewAt) + 60);
    }
    document.body.classList.toggle('size-preview', DL.sizePreview());
    // "Team List" off: the list leaves the stream (the dock keeps it, to work in).
    document.body.classList.toggle('list-off', !DL.store.settings.showList);
    renderReveal();
    renderTeamsPanel();
    renderMarquee();
    if (DL.editor && DL.editor.isEditing()) { pending = true; return; }
    pending = false;
    var s = DL.store.settings, st = DL.store.state, c = DL.counts();
    var assigning = st.phase === 'assigning';
    var teamVis = DL.teamColumnVisible();
    var box = $('box');
    box.classList.toggle('team-dim', teamVis && !assigning && s.teamInFilling === 'dim' && !DL.isRandom());

    // Header
    $('hdr').hidden = !s.showHeader;
    // A Random Team break shows its own title unless the host set a custom one.
    $('title').textContent = DL.isRandom() && s.title === DL.BREAK_TYPES.draft ? DL.BREAK_TYPES.random : s.title;
    var bn = st.breakName || '';
    $('break-name').textContent = bn;
    $('break-name').classList.toggle('empty', !bn);
    $('title-sep').classList.toggle('empty', !bn);
    var prog = $('progress');
    prog.hidden = !s.showProgress;
    prog.textContent = assigning
      ? 'Teams ' + c.assigned + ' of ' + c.total
      : c.sold + ' of ' + c.total;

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
    var ctx = { s: s, assigning: assigning, dupes: dupes, inList: inList, recent: recentInfo(s, st), fxRows: null, nextOpen: -1 };
    // Dock only, while selling: the next open spot says what to do there.
    if (!assigning && st.step !== 'setup' && DL.view !== 'overlay' && document.body.classList.contains('compact')) {
      var ord0 = DL.displayOrder();
      for (var q = 0; q < ord0.length; q++) if (!DL.hasSale(st.rows[ord0[q]])) { ctx.nextOpen = ord0[q]; break; }
    }
    if (DL.shuffleFxActive()) {
      ctx.fxRows = {};
      st.shuffleFx.rows.forEach(function (r) { ctx.fxRows[r] = 1; });
    }
    var frag = document.createDocumentFragment();
    var picks = DL.pickNumbers(), vis = DL.visibleRows();
    vis.order.forEach(function (i) { frag.appendChild(buildRow(st.rows[i], i, picks[i] - 1, cols, ctx)); });
    if (vis.hiddenOpen > 0) {
      // Collapsed: one quiet line stands in for the open spots not shown.
      var more = el('div', 'row more');
      more.appendChild(el('div', 'c c-more', '+ ' + vis.hiddenOpen + ' open spot' + (vis.hiddenOpen === 1 ? '' : 's')));
      frag.appendChild(more);
    }
    var list = $('list');
    list.textContent = '';
    list.appendChild(frag);

    // Footer
    var showF = !!(s.footerTotal || s.footerOpen);
    $('ftr').hidden = !showF;
    $('ftr-total').textContent = s.footerTotal ? 'Total ' + DL.formatPrice(c.revenue) : '';
    $('ftr-open').textContent = !s.footerOpen ? '' :
      c.open === 0 ? 'Sold out' : c.open + ' spot' + (c.open === 1 ? '' : 's') + ' open';

    fit(s, vis.order.length + (vis.hiddenOpen > 0 ? 1 : 0), showF, DL.autoSize(), cols);
    // Toolbar sort buttons show the current order.
    var sb = document.querySelectorAll('[data-sort]');
    for (var k = 0; k < sb.length; k++) {
      var on = sb[k].getAttribute('data-sort') === DL.sortBy();
      sb[k].classList.toggle('on', on);
      sb[k].setAttribute('aria-pressed', String(on));
    }
    var ph = document.querySelectorAll('#toolbar [data-step]');
    for (var p = 0; p < ph.length; p++) {
      var onP = ph[p].getAttribute('data-step') === st.step;
      ph[p].classList.toggle('on', onP);
      // Dim a later step that isn't ready yet (unsold spots / missing teams).
      var ahead = DL.STEPS.indexOf(ph[p].getAttribute('data-step')) > DL.STEPS.indexOf(st.step);
      var why = ahead && DL.stepProblem ? DL.stepProblem(ph[p].getAttribute('data-step')) : '';
      ph[p].classList.toggle('notready', !!why);
      if (!ph[p].getAttribute('data-title')) ph[p].setAttribute('data-title', ph[p].title);
      ph[p].title = why ? 'Not ready: ' + why : ph[p].getAttribute('data-title');
      ph[p].setAttribute('aria-pressed', String(onP));
    }
    var tg = document.querySelectorAll('[data-toggle]');
    for (var t = 0; t < tg.length; t++) {
      var v = !!s[tg[t].getAttribute('data-toggle')];
      tg[t].classList.toggle('on', v);
      tg[t].setAttribute('aria-pressed', String(v));
    }
    if (DL.settingsUI) DL.settingsUI.refreshSession();
    if (DL.breaksUI) DL.breaksUI.renderCard();
    if (DL.hypeUI) DL.hypeUI.render();
    if (DL.autoWrapped) {
      DL.autoWrapped = false;
      if (!DL.readOnly && DL.toast) DL.toast('Every spot has a team. Go to Wrap up when you are ready.', 3500);
    }
  };

  /* ---------- reveal: "Assigning spot for <buyer>" ---------- */

  // Small seeded PRNG so every view shows the same names scrolling by.
  function seeded(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }

  var revealKey = '';

  function buildReel(sp, reel, idx) {
    var win = el('div', 'rv-window');
    var strip = el('div', 'rv-strip');
    // Only teams this buyer could still get scroll past: not ones other spots
    // hold, not ones this buyer passed on, not the other reel's team.
    var st = DL.store.state, out = {};
    st.rows.forEach(function (r, i) { if (r.team && i !== sp.row) out[r.team.toLowerCase()] = 1; });
    (sp.passes || []).forEach(function (t) { out[t.toLowerCase()] = 1; });
    sp.reels.forEach(function (r, i) { if (i !== idx) out[r.team.toLowerCase()] = 1; });
    var teams = st.teams.filter(function (t) { return !out[t.toLowerCase()] || t === reel.team; });
    if (!teams.length) teams = [reel.team];
    var rnd = seeded(sp.id + ':' + idx + ':' + reel.team);
    var N = 16, names = []; // fewer, bigger steps: smoother at 30 fps
    for (var i = 0; i < N - 1; i++) {
      // Avoid the same name twice in a row so the reel visibly moves.
      var pick = teams[Math.floor(rnd() * teams.length)];
      if (teams.length > 1 && pick === names[names.length - 1]) pick = teams[(teams.indexOf(pick) + 1) % teams.length];
      names.push(pick);
    }
    names.push(reel.team);
    // Two copies moving together: a vertically blurred one for the fast part
    // and the sharp one it fades into as the reel slows. Fast text at 30 fps
    // strobes without the blur.
    var blur = el('div', 'rv-strip rv-blur');
    blur.setAttribute('aria-hidden', 'true');
    var elapsed = (Date.now() - Date.parse(reel.t)) / 1000;
    [strip, blur].forEach(function (sEl) {
      names.forEach(function (n) {
        var item = el('div', 'rv-item');
        var logo = DL.teamLogo(n);
        if (logo) item.appendChild(logoImg(logo, 'rv-logo'));
        item.appendChild(el('span', 'rv-name', n));
        sEl.appendChild(item);
      });
      sEl.style.setProperty('--rv-end', 'calc(var(--rv-h) * -' + (N - 1) + ')');
      sEl.style.setProperty('--rv-ms', (DL.SPIN_MS / 1000) + 's');
      sEl.style.setProperty('--rv-delay', (-elapsed).toFixed(3) + 's');
    });
    win.appendChild(strip);
    win.appendChild(blur);
    return win;
  }

  function revealButton(label, cls, fn) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(); DL.render(); });
    return b;
  }

  function renderReveal() {
    var box = $('reveal'), st = DL.store.state, sp = st.spin;
    if (!box) return;
    if (!sp) { box.hidden = true; revealKey = ''; return; }
    var key = [sp.id, sp.status, sp.choice, sp.reels.map(function (r) { return r.team + r.t; }).join('|')].join('#');
    // Position over the list box (canvas pixels); compact editor uses CSS instead.
    var g = DL.geometry();
    box.style.left = (g.box.x + g.box.w / 2) + 'px';
    box.style.top = (g.box.y + g.box.h * 0.45) + 'px';
    box.style.width = Math.min(g.box.w * 0.9, 940) + 'px';
    box.style.setProperty('--rv-font', DL.clamp(g.box.w / 17, 22, 56).toFixed(1) + 'px');
    box.hidden = false;
    if (key === revealKey) return; // keep running animations untouched
    revealKey = key;

    box.className = 'reveal kind-' + sp.kind + ' st-' + sp.status;
    box.textContent = '';
    var title = el('div', 'rv-title');
    title.appendChild(document.createTextNode('Assigning spot for '));
    title.appendChild(el('b', null, sp.buyer || ('spot ' + (sp.row + 1))));
    box.appendChild(title);

    var reels = el('div', 'rv-reels');
    sp.reels.forEach(function (r, i) {
      if (i > 0) reels.appendChild(el('div', 'rv-or', 'or'));
      var w = buildReel(sp, r, i);
      if (sp.status === 'done' && sp.choice && r.team !== sp.choice) w.classList.add('rv-dim');
      reels.appendChild(w);
    });
    if (sp.kind === 's2p1' && sp.reels.length === 1) {
      // Spin 2 Pick 1 shows both rows from the start; the second waits its turn.
      reels.appendChild(el('div', 'rv-or', 'or'));
      reels.appendChild(el('div', 'rv-window rv-wait'));
    }
    box.appendChild(reels);

    var msg = '';
    if (sp.status === 'spinning') msg = sp.kind === 's2p1' ? 'Spin ' + sp.reels.length + ' of 2' : (sp.passes.length ? 'Passed · this spin is final' : 'Spinning…');
    else if (sp.status === 'choose') msg = sp.kind === 's2p1' ? 'Pick one' : sp.kind === 'stash' ? 'Stash or pass?' : '';
    // Done: the reel already shows the team; no need to repeat it.
    box.appendChild(el('div', 'rv-status', msg));

    if (!DL.readOnly) {
      var act = el('div', 'rv-actions');
      if (sp.status === 'choose' && sp.kind === 's2p1') {
        sp.reels.forEach(function (r) { act.appendChild(revealButton(r.team, 'primary', function () { DL.spinPick(r.team); })); });
      } else if (sp.status === 'choose' && sp.kind === 'stash') {
        act.appendChild(revealButton('Stash', 'primary', function () { DL.spinStash(); }));
        act.appendChild(revealButton('Pass', null, function () {
          var err = DL.spinPass(); if (err) DL.toast(err);
        }));
      }
      if (sp.status !== 'done') act.appendChild(revealButton('Cancel', 'quiet', function () { DL.spinCancel(); }));
      else act.appendChild(revealButton('Close', 'quiet', function () { DL.spinCancel(); }));
      box.appendChild(act);
    }
  }

  // "Randomize all" flicker: swap the shuffling cells' text to random teams.
  // Runs in every view (overlay included) from a timer in app.js.
  var fxWas = false;
  DL.shuffleFxTick = function () {
    var on = DL.shuffleFxActive();
    if (!on) {
      if (fxWas) { fxWas = false; DL.render(); } // land on the real teams
      return;
    }
    if (!fxWas) { fxWas = true; DL.render(); } // mark the cells
    var teams = DL.store.state.teams, cells = document.querySelectorAll('#list .c-team.shuffling');
    for (var k = 0; k < cells.length; k++) {
      var v = cells[k].querySelector('.v') || cells[k].appendChild(el('span', 'v'));
      v.textContent = teams[Math.floor(Math.random() * teams.length)];
    }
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
