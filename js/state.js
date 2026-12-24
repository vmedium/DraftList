/*
 * state.js: data model, persistence (localStorage), mutations with
 * timestamps + append-only event log, undo, and import/export helpers.
 *
 * Everything hangs off the global `window.DL` namespace (no ES modules),
 * so the page works when opened straight from disk via file://.
 */
(function () {
  'use strict';

  var DL = (window.DL = window.DL || {});

  DL.KEYS = {
    settings: 'draftlist.settings.v1',
    state: 'draftlist.state.v1'
  };

  // Special sale formats only. A plain sale (auction / buy it now) has no type
// and shows no chip.
  DL.DEFAULT_SALE_TYPES = ['Spin 2 Pick 1', 'Stash or Pass'];
  // Renamed types: saved data with the old name is updated on load.
  DL.RENAMED_TYPES = { 'stasher pass': 'Stash or Pass' };
  function renamedType(t) { return DL.RENAMED_TYPES[String(t || '').toLowerCase()] || t; }
  // Old v1 defaults that are no longer types; stripped from saved data on load.
  DL.LEGACY_PLAIN_TYPES = ['auction', 'buy it now'];
  // What a sale with no special type is called on screen.
  // The plain sale: the buyer gets one random team. (Internally still
  // "standard": no sale type set.)
  DL.STANDARD_LABEL = 'Random';
  function isLegacyPlain(t) { return DL.LEGACY_PLAIN_TYPES.indexOf(String(t || '').toLowerCase()) >= 0; }

  // Theme palettes. Text is deliberately not pure black/white.
  DL.THEMES = {
    light: { bg: '#ffffff', text: '#262626', secondary: '#8a8a8a', accent: '#3d6fd9', stroke: '#e3e3e3' },
    dark: { bg: '#161616', text: '#ececec', secondary: '#8e8e8e', accent: '#7ea3ff', stroke: '#2b2b2b' }
  };

  var SYS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  DL.FONTS = {
    system: { label: 'System', stack: SYS },
    inter: { label: 'Inter (if installed)', stack: 'Inter, "Inter Variable", ' + SYS },
    helvetica: { label: 'Helvetica / Arial', stack: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
    rounded: { label: 'Rounded', stack: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", ' + SYS },
    condensed: { label: 'Condensed', stack: '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", ' + SYS },
    serif: { label: 'Serif', stack: 'Georgia, "Times New Roman", serif' },
    mono: { label: 'Monospace', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
    custom: { label: 'Custom (type a name)', stack: SYS }
  };

  DL.defaultSettings = function () {
    return {
      // Canvas
      canvasW: 1080,
      canvasH: 1920,
      // Safe area (Whatnot vertical: UI on the right edge and bottom)
      safeTop: 220,
      safeRight: 140,
      safeBottom: 420,
      safeLeft: 40,
      showGuides: true,
      // Box
      // The box is placed by X/Y/W/H on the canvas. The safe area is only a
      // visual guide in the editor (it doesn't move the box).
      boxX: 40,
      boxY: 400,
      boxW: 770,   // the most the list may use, team column included
      boxH: 1100,
      // Auto size box: show sold spots + the next few open ones, box shrinks
      // to fit and text grows (up to Max font size) until the list fills.
      autoSizeBox: true,
      boxPreviewAt: 0,   // time (ms) the Max width / Max height slider was last moved; see DL.sizePreview
      earlyBoost: 50,     // percent: how much larger the list's text is when it is empty (eases to 0 as it fills)
      sizingV2: true,     // settings saved with the one-meaning Max width / Max height model
      hypeSeconds: 0,                  // how long a hyped team stays on stream; 0 = the shipped default
      hypeAnim: {},                    // the host's changes to the hype animation (see js/hype.js)
      hypeSet: '',                     // which card set hype uses (a folder in assets/sets); '' = the first there is
      logoPack: '',                    // which logo pack is in use (assets/logos); '' = the first there is
      webLogos: true,                  // a team with no logo in the pack falls back to the linked web logo
      showHype: false,                 // dock only: the hype board above the list
      showList: true,                  // the list box itself on stream (the dock always shows it)
      showMarquee: true,               // the scrolling row (also needs some Marquee text)
      marqueeAttach: true,             // sits directly under the team board
      marqueeY: 300,                   // its own Y when not attached
      marqueeH: 44,                    // row height; the text scales with it
      showTeamsPanel: true,            // on-stream bar of every team (taken ones dimmed)
      teamsPanelY: 120,                // its distance from the top of the frame
      teamsPanelV2: true,              // marks settings saved after the panel's defaults changed
      teamsPanelH: 180,                // its height; the boxes scale to fit
      marqueeSpeed: 60,                // px per second; drawn as whole pixels per frame (see render.js)
      marqueeText: 'Super Sick Break • Super Turbo Marquee • Real Super Dope • Extra Stuff Here and There', // scrolling row under the team board; empty = no row
      teamsLogoScale: 200,
      teamsPanelV5: true,             // logo size in its box, percent (over 100 grows from the center, clipped by the box)
      teamsPanelV4: true,
      teamsPanelV3: true,
      randomize: false,  // off: no Spin in the team dropdown, no "Randomize the rest" (Testing is unaffected)
      openShown: 3,
      radius: 28,
      padding: 22,
      strokeColor: '', // '' = theme default
      strokeWidth: 1,
      bgColor: '',
      bgOpacity: 100,
      blur: 0,
      shadow: false,
      // Theme
      theme: 'dark',
      textColor: '',
      secondaryColor: '',
      accentColor: '',
      // Typography
      fontFamily: 'system',
      customFont: '',
      maxFont: 40,
      minFont: 13,
      nameWeight: 600,
      tabularNums: true,
      // Header / footer
      title: 'Draft Order',
      showHeader: true,
      showProgress: true,
      showColumnLabels: false,
      footerTotal: false,
      footerOpen: false,
      // Columns
      showNum: true,
      showSaleType: true,
      showPrice: true,
      // Random Team breaks are just buyer + team by default.
      showSaleTypeRandom: false,
      showPriceRandom: false,
      showTeam: true,
      teamInFilling: 'hide', // hide | dim | show
      colGap: 0.5, // space between columns, in em of the row text
      showLogos: true, // team logo thumbnails (from presets' `logos`)
      currency: '$',
      priceDecimals: 'auto', // auto | 0 | 2
      emptyLabel: '—',
      showTimes: false,
      // Rows
      sortBy: 'price', // Draft Order breaks: price (highest first) | time (first sold first)
      sortByRandom: 'time', // Random Team breaks: entry time by default (there is no draft order)
      zebra: true,
      separators: false,
      highlightRecent: true,
      highlightSeconds: 8,
      // Data
      saleTypes: DL.DEFAULT_SALE_TYPES.slice(),
      defaultSaleType: '', // '' = plain sale, no type
      // Preview
      previewBg: 'checker' // checker | dark | light | transparent
    };
  };

  /* ---------- small utilities ---------- */

  DL.el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // always textContent: user strings are never parsed as HTML
    return e;
  };

  DL.nowISO = function () { return new Date().toISOString(); };
  DL.clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };

  DL.validHex = function (c) {
    return typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) ? c : '';
  };

  DL.hexToRgb = function (hex) {
    var h = DL.validHex(hex) ? hex.slice(1) : '000000';
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  DL.rgba = function (hex, a) {
    var c = DL.hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (+a).toFixed(3) + ')';
  };

  DL.fmtTime = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  };

  DL.fmtDateTime = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString();
  };

  function cleanText(raw, max) {
    return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, max);
  }

  /* ---------- price parsing / formatting ---------- */

  // Tolerant parser: "$45", "45.50", "45 $", " 1,200 ", "45,50" (decimal
  // comma), "1.200,50". Only a currency symbol at the start or end and outer
  // whitespace are stripped; anything else (letters, inner spaces, minus
  // signs, notes like "(2 spots)") is rejected instead of guessed at.
  // Returns a number, null for empty input, or NaN for garbage.
  DL.parsePrice = function (raw) {
    if (typeof raw === 'number') return isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : NaN;
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    var cur = (DL.store && DL.store.settings && DL.store.settings.currency) || '';
    if (cur) {
      if (s.indexOf(cur) === 0) s = s.slice(cur.length);
      else if (s.slice(-cur.length) === cur) s = s.slice(0, -cur.length);
      s = s.trim();
    }
    s = s.replace(/^[$\u20ac\u00a3\u00a5]\s*/, '').replace(/\s*[$\u20ac\u00a3\u00a5]$/, '');
    if (!/^[\d.,]+$/.test(s)) return NaN;
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      // Both present: whichever comes last is the decimal mark.
      var dec = lastDot > lastComma ? '.' : ',', thou = dec === '.' ? ',' : '.';
      var parts = s.split(dec);
      if (parts.length !== 2 || !/^\d{1,3}([.,]\d{3})*$/.test(parts[0]) || parts[0].indexOf(dec) >= 0) return NaN;
      s = parts[0].split(thou).join('') + '.' + parts[1];
    } else if (lastComma >= 0) {
      if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // decimal comma
      else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, ''); // thousands
      else return NaN;
    } else if (s.split('.').length > 2) {
      if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.200.000
      else return NaN;
    }
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    var n = parseFloat(s);
    return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  };

  DL.formatPrice = function (n) {
    if (n == null || !isFinite(n)) return '';
    var s = DL.store.settings;
    var dec = s.priceDecimals === '2' ? 2 : s.priceDecimals === '0' ? 0 : (Math.round(n) === n ? 0 : 2);
    return s.currency + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  };

  /* ---------- presets / teams ---------- */

  DL.presetTeams = function (key) {
    var p = window.DRAFT_PRESETS && window.DRAFT_PRESETS[key];
    if (p && Array.isArray(p.teams) && p.teams.length) return p.teams.slice();
    // Fallback if presets.js failed to load: generic spots.
    var out = [];
    for (var i = 1; i <= 32; i++) out.push('Team ' + i);
    return out;
  };

  // Logo to show for a team: the verified local copy (see js/logos.js), or
  // '' while it hasn't been fetched yet.
  DL.teamLogo = function (team) {
    if (!team || !DL.store.settings.showLogos) return '';
    // The host's own logo pack first (see js/assets.js)...
    var own = DL.assets ? DL.assets.logo(team) : '';
    if (own) return own;
    // ...then, unless switched off, the linked web logo's verified copy.
    if (DL.store.settings.webLogos === false) return '';
    if (DL.logos) DL.logos.start(); // in case web logos were only just switched on
    var src = DL.teamLogoSrc(team);
    return src && DL.logos ? DL.logos.ready(src) : '';
  };
  // Will this team have a logo (so room is kept for it)?
  DL.teamHasLogo = function (team) {
    if (!team || !DL.store.settings.showLogos) return false;
    if (DL.assets && DL.assets.logo(team)) return true;
    return DL.store.settings.webLogos !== false && !!DL.teamLogoSrc(team);
  };

  // Where a team's logo is hosted, from any preset that lists one. Use this
  // to know whether a team HAS a logo (e.g. to reserve room for it).
  DL.teamLogoSrc = function (team) {
    if (!team || !DL.store.settings.showLogos) return '';
    var key = String(team).toLowerCase(), presets = window.DRAFT_PRESETS || {};
    for (var p in presets) {
      var logos = presets[p] && presets[p].logos;
      if (!logos) continue;
      for (var name in logos) if (name.toLowerCase() === key) return logos[name];
    }
    return '';
  };

  // Normalize typed team text to a canonical team name when unambiguous:
  // exact (case-insensitive) match, else a unique substring match ("bears").
  DL.matchTeam = function (raw) {
    var q = String(raw || '').trim().toLowerCase();
    if (!q) return '';
    var teams = DL.store.state.teams;
    for (var i = 0; i < teams.length; i++) if (teams[i].toLowerCase() === q) return teams[i];
    if (q.length >= 2) {
      var hits = teams.filter(function (t) { return t.toLowerCase().indexOf(q) >= 0; });
      if (hits.length === 1) return hits[0];
    }
    return String(raw).trim();
  };

  /* ---------- state shape ---------- */

  DL.newRow = function () {
    return { buyer: '', price: null, saleType: '', team: '', soldAt: null, updatedAt: null, teamAssignedAt: null };
  };

  DL.hasSale = function (r) { return !!r.buyer || r.price != null; };

  DL.newId = function () {
    return 'b' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  };

  DL.STEPS = ['setup', 'selling', 'teams', 'wrap'];
  DL.STEP_LABELS = { setup: 'Setup', selling: 'Selling', teams: 'Teams', wrap: 'Wrap up' };

  // Break types.
  //  draft:  sell every spot, then give out teams in draft order (4 steps).
  //  random: each buyer gets their team right after buying, so there is no
  //          separate Teams step (Setup, Selling, Wrap up).
  DL.BREAK_TYPES = { draft: 'Draft Order', random: 'Random Team' };
  DL.isRandom = function () { return DL.store.state.breakType === 'random'; };
  DL.steps = function () { return DL.isRandom() ? ['setup', 'selling', 'wrap'] : DL.STEPS; };

  // Which columns the open break shows: each break type has its own switches.
  DL.showPrice = function () { var s = DL.store.settings; return !!(DL.isRandom() ? s.showPriceRandom : s.showPrice); };
  DL.showSaleType = function () { var s = DL.store.settings; return !!(DL.isRandom() ? s.showSaleTypeRandom : s.showSaleType); };
  // A finished sale: a buyer, plus a price when this break tracks prices.
  DL.isSold = function (r) { return !!r.buyer && (r.price != null || !DL.showPrice()); };

  DL.setBreakType = function (type) {
    var st = DL.store.state;
    if (!DL.BREAK_TYPES[type] || st.breakType === type) return;
    logEvent({ t: DL.nowISO(), row: null, field: 'breakType', from: st.breakType, to: type });
    st.breakType = type;
    if (type === 'random' && st.step === 'teams') { st.step = 'selling'; st.phase = 'filling'; }
    DL.saveState();
  };

  DL.defaultState = function (teams, presetKey) {
    return {
      version: 1,
      id: DL.newId(),    // each break has its own id (its archive file name)
      // Where the host is: setup -> selling -> teams -> wrap. `phase` follows
      // it (filling for setup/selling, assigning for teams/wrap).
      step: 'selling',
      phase: 'filling',
      breakType: 'draft', // 'draft' | 'random' (see DL.BREAK_TYPES)
      history: [],       // [{ id, name, updatedAt, spots, sold, assigned, total }] all breaks
      breakName: '', // e.g. "Break #465 4X Hobby", shown after the title
      presetKey: presetKey || 'nfl',
      teams: teams.slice(),
      rows: teams.map(DL.newRow),
      log: [],
      lastActivity: null, // { row, t } drives the "recent sale" highlight
      shuffles: [],
      spin: null, // active team reveal, see spin.js
      hype: null, // { id, team, t } a team being featured on stream right now, see hype.js
      shuffleFx: null, // { t, ms, rows } while "Randomize all" is animating
      createdAt: DL.nowISO()
    };
  };

  // What a new user (or "Reset everything") starts with: an empty break on
  // step 1, no name, the NFL team list.
  DL.blankState = function () {
    var st = DL.defaultState(DL.presetTeams('nfl'), 'nfl');
    st.step = 'setup';
    return st;
  };

  // A full sample break, loaded on request from Settings > Testing.
  DL.seedState = function () {
    var st = DL.defaultState(DL.presetTeams('nfl'), 'nfl');
    st.breakName = 'Break #465 4X Hobby';
    // A full sample break (one sale per spot) so the box shows at its full
    // size from the start. Fixed values: everyone sees the same sample.
    // Several buyers hold more than one spot, as in a real break.
    var S2 = 'Spin 2 Pick 1', SP = 'Stash or Pass';
    var seed = [
      ['cardking_mike', 85, ''], ['breakqueen22', 62, S2], ['tj.hobby', 120, ''], ['slabhunter', 48, ''],
      ['rookie.rips', 55, SP], ['waxchaser', 139, ''], ['packqueen7', 74, ''], ['gem.mint10', 96, S2],
      ['cardking_mike', 41, ''], ['refractorfan', 67, ''], ['hobbydad88', 58, SP], ['chaselord', 112, ''],
      ['cardking_mike', 37, ''], ['boxbreaker21', 81, ''], ['patchking', 104, S2], ['tj.hobby', 52, ''],
      ['mintcondition', 45, ''], ['the_collector', 93, ''], ['wax.wizard', 29, SP], ['rookiehunter', 66, ''],
      ['waxchaser', 71, ''], ['packrat99', 34, ''], ['gradedgal', 88, S2], ['hitmaker', 125, ''],
      ['breakqueen22', 43, ''], ['sealedsam', 59, ''], ['autograph_al', 77, SP], ['numbered.ned', 39, ''],
      ['prizmpaul', 101, ''], ['waxchaser', 50, ''], ['superfrac', 63, ''], ['lastspot_lou', 32, '']
    ].slice(0, st.rows.length);
    var base = Date.now() - seed.length * 45 * 1000;
    seed.forEach(function (s, i) {
      var t = new Date(base + i * 45 * 1000).toISOString();
      var r = st.rows[i];
      r.buyer = s[0]; r.price = s[1]; r.saleType = s[2];
      r.soldAt = t; r.updatedAt = t;
      st.log.push({ t: t, row: i + 1, field: 'buyer', from: '', to: s[0] });
      st.log.push({ t: t, row: i + 1, field: 'price', from: null, to: s[1] });
      if (s[2]) st.log.push({ t: t, row: i + 1, field: 'saleType', from: '', to: s[2] });
    });
    // Highlight the newest seeded sale on first load.
    st.lastActivity = { row: seed.length - 1, t: DL.nowISO() };
    return st;
  };

  /* ---------- sanitizing (used for load + import) ---------- */

  DL.sanitizeSettings = function (obj) {
    var d = DL.defaultSettings();
    if (!obj || typeof obj !== 'object') return d;
    Object.keys(d).forEach(function (k) {
      var v = obj[k];
      if (v === undefined) return;
      if (Array.isArray(d[k])) {
        if (Array.isArray(v)) {
          var arr = v.filter(function (x) { return typeof x === 'string'; })
            .map(function (x) { return cleanText(x, 40); }).filter(Boolean);
          if (arr.length) d[k] = arr;
        }
      } else if (typeof v === typeof d[k]) {
        if (typeof v === 'number' && !isFinite(v)) return;
        d[k] = v;
      }
    });
    // Migration: "Auction" / "Buy It Now" used to be types; now a plain sale has no type.
    if (!obj.settingsV2) {
      d.saleTypes = d.saleTypes.filter(function (t) { return !isLegacyPlain(t); });
      if (!d.saleTypes.length) d.saleTypes = DL.DEFAULT_SALE_TYPES.slice();
      if (isLegacyPlain(d.defaultSaleType)) d.defaultSaleType = '';
    }
    d.saleTypes = d.saleTypes.map(renamedType).filter(function (t, i, a) { return a.indexOf(t) === i; });
    d.defaultSaleType = renamedType(d.defaultSaleType);
    if (d.sortBy !== 'time') d.sortBy = 'price';
    if (d.sortByRandom !== 'price') d.sortByRandom = 'time';
    d.settingsV2 = true;
    // Migration: the teams panel first shipped off, at Y 1560. It is now on
    // by default at Y 120; move settings saved with the old defaults over once.
    if (!obj.teamsPanelV2) {
      d.showTeamsPanel = true;
      if (obj.teamsPanelY === undefined || obj.teamsPanelY === 1560) d.teamsPanelY = 120;
    }
    d.teamsPanelV2 = true;
    // Migration: the default height went from 210 to 220. Move a saved old
    // default over once; a height the host chose is kept.
    if (!obj.teamsPanelV3 && (obj.teamsPanelH === undefined || obj.teamsPanelH === 210)) d.teamsPanelH = 220;
    d.teamsPanelV3 = true;
    // Migration: default height is now 180 (was 210, then 220).
    if (!obj.teamsPanelV4 && (obj.teamsPanelH === undefined || obj.teamsPanelH === 210 || obj.teamsPanelH === 220)) d.teamsPanelH = 180;
    d.teamsPanelV4 = true;
    // Migration: default logo size went from 100% to 200%.
    if (!obj.teamsPanelV5 && (obj.teamsLogoScale === undefined || obj.teamsLogoScale === 100)) d.teamsLogoScale = 200;
    d.teamsPanelV5 = true;
    // Migration: Max width used to exclude the team column (the box grew past
    // it in Teams when "widen" was on). It now includes it, so a width saved
    // under the old meaning is raised by about one team column to keep the
    // same footprint and text size.
    if (!obj.sizingV2 && typeof obj.boxW === 'number' && obj.widenForTeam !== false) {
      d.boxW = Math.min(Math.max(100, d.canvasW - Math.max(0, d.boxX)), d.boxW + 170);
    }
    d.sizingV2 = true;
    // Migration: before boxX existed the box was derived from the safe area
    // (fill / alignment). Convert so the box stays exactly where it was.
    if (typeof obj.boxX !== 'number') {
      var W = d.canvasW, H = d.canvasH;
      var sx = d.safeLeft, sy = d.safeTop;
      var sw = Math.max(0, W - d.safeLeft - d.safeRight), sh = Math.max(0, H - d.safeTop - d.safeBottom);
      var fill = obj.boxFill !== false;
      var bw = fill ? sw : Math.min(typeof obj.boxW === 'number' ? obj.boxW : sw, sw);
      var bh = fill ? sh : Math.min(typeof obj.boxH === 'number' ? obj.boxH : sh, sh);
      var ax = obj.boxAlignX, ay = obj.boxAlignY;
      d.boxX = Math.round(sx + (ax === 'left' ? 0 : ax === 'right' ? sw - bw : (sw - bw) / 2));
      d.boxY = Math.round(sy + (ay === 'bottom' ? sh - bh : ay === 'center' ? (sh - bh) / 2 : 0));
      d.boxW = Math.round(bw);
      d.boxH = Math.round(bh);
    }
    return d;
  };

  function isoOrNull(v) {
    return typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null;
  }

  function sanitizeRow(r) {
    var row = DL.newRow();
    if (!r || typeof r !== 'object') return row;
    row.buyer = cleanText(r.buyer, 60);
    row.saleType = cleanText(r.saleType, 40);
    if (isLegacyPlain(row.saleType)) row.saleType = ''; // migration, see DEFAULT_SALE_TYPES
    row.saleType = renamedType(row.saleType);
    row.team = cleanText(r.team, 60);
    row.price = typeof r.price === 'number' && isFinite(r.price) && r.price >= 0 ? r.price : null;
    row.soldAt = isoOrNull(r.soldAt);
    row.updatedAt = isoOrNull(r.updatedAt);
    row.teamAssignedAt = isoOrNull(r.teamAssignedAt);
    return row;
  }

  function sanitizeSpin(sp, nRows) {
    if (!sp || typeof sp !== 'object' || typeof sp.row !== 'number' || sp.row < 0 || sp.row >= nRows) return null;
    if (['single', 's2p1', 'stash'].indexOf(sp.kind) < 0 || !Array.isArray(sp.reels) || !sp.reels.length) return null;
    var reels = sp.reels.filter(function (r) { return r && typeof r.team === 'string' && isoOrNull(r.t); })
      .map(function (r) { return { team: cleanText(r.team, 60), t: r.t }; });
    if (!reels.length) return null;
    return {
      id: cleanText(sp.id, 40) || 'spin',
      row: sp.row,
      buyer: cleanText(sp.buyer, 60),
      kind: sp.kind,
      reels: reels,
      passes: Array.isArray(sp.passes) ? sp.passes.filter(function (x) { return typeof x === 'string'; }) : [],
      status: ['spinning', 'choose', 'done'].indexOf(sp.status) >= 0 ? sp.status : 'spinning',
      choice: cleanText(sp.choice, 60),
      doneAt: isoOrNull(sp.doneAt)
    };
  }

  DL.sanitizeState = function (o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.teams)) return null;
    var teams = o.teams.filter(function (t) { return typeof t === 'string'; })
      .map(function (t) { return cleanText(t, 60); }).filter(Boolean);
    if (!teams.length) return null;
    var st = DL.defaultState(teams, typeof o.presetKey === 'string' ? o.presetKey : 'custom');
    var rows = Array.isArray(o.rows) ? o.rows : [];
    st.rows = teams.map(function (_, i) { return sanitizeRow(rows[i]); });
    st.breakType = o.breakType === 'random' ? 'random' : 'draft';
    st.phase = o.phase === 'assigning' ? 'assigning' : 'filling';
    st.step = DL.STEPS.indexOf(o.step) >= 0 ? o.step : (st.phase === 'assigning' ? 'teams' : 'selling');
    if (st.breakType === 'random' && st.step === 'teams') st.step = 'selling';
    st.phase = st.step === 'teams' || st.step === 'wrap' ? 'assigning' : 'filling';
    if (typeof o.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(o.id)) st.id = o.id;
    st.history = Array.isArray(o.history) ? o.history.filter(function (h) {
      return h && typeof h.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(h.id);
    }).map(function (h) {
      return {
        id: h.id, name: cleanText(h.name, 80), updatedAt: isoOrNull(h.updatedAt),
        spots: +h.spots || 0, sold: +h.sold || 0, assigned: +h.assigned || 0, total: +h.total || 0
      };
    }) : [];
    st.breakName = cleanText(o.breakName, 80);
    st.log = Array.isArray(o.log) ? o.log.filter(function (e) { return e && typeof e === 'object' && typeof e.t === 'string'; }) : [];
    st.shuffles = Array.isArray(o.shuffles) ? o.shuffles.filter(function (e) { return e && typeof e.t === 'string'; }) : [];
    if (o.lastActivity && typeof o.lastActivity.row === 'number' && isoOrNull(o.lastActivity.t)) {
      st.lastActivity = { row: o.lastActivity.row, t: o.lastActivity.t };
    }
    if (isoOrNull(o.createdAt)) st.createdAt = o.createdAt;
    st.spin = sanitizeSpin(o.spin, st.rows.length);
    if (o.hype && typeof o.hype.team === 'string' && isoOrNull(o.hype.t)) {
      st.hype = { id: cleanText(o.hype.id, 40) || 'hype', team: cleanText(o.hype.team, 60), t: o.hype.t };
    }
    if (o.shuffleFx && isoOrNull(o.shuffleFx.t) && Array.isArray(o.shuffleFx.rows)) {
      st.shuffleFx = {
        t: o.shuffleFx.t,
        ms: DL.clamp(+o.shuffleFx.ms || DL.SHUFFLE_FX_MS, 0, 10000),
        rows: o.shuffleFx.rows.filter(function (i) { return typeof i === 'number' && i >= 0 && i < st.rows.length; })
      };
    }
    return st;
  };

  /* ---------- persistence ---------- */

  DL.store = { settings: DL.defaultSettings(), state: null };

  function readRaw(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function readJSON(key) {
    try {
      var raw = readRaw(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeJSON(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
      DL.storageError = false;
      return true;
    } catch (e) {
      DL.storageError = true; // private mode / quota / file:// restrictions
      return false;
    }
  }

  DL.loadSettings = function () {
    DL.store.settings = DL.sanitizeSettings(readJSON(DL.KEYS.settings));
  };

  // Message for the UI when saved data could not be read (shown once by app.js).
  DL.loadWarning = '';

  DL.loadState = function () {
    undoStack.length = 0; redoStack.length = 0; // undo entries refer to the state being replaced
    var raw = readRaw(DL.KEYS.state);
    if (raw == null) {
      // Truly first load: an empty break on step 1.
      DL.store.state = DL.blankState();
      DL.saveState();
      return;
    }
    var st = DL.sanitizeState(readJSON(DL.KEYS.state));
    if (st) { DL.store.state = st; return; }
    // Saved data exists but is unreadable: never overwrite it with the demo.
    // Keep a copy under a backup key, then start from an empty list.
    var backupKey = DL.KEYS.state + '.corrupt-' + Date.now();
    try { window.localStorage.setItem(backupKey, raw); } catch (e) { backupKey = ''; }
    DL.store.state = DL.defaultState(DL.presetTeams('nfl'), 'nfl');
    DL.saveState();
    DL.loadWarning = 'Saved list could not be read, so an empty list was started.' +
      (backupKey ? ' The old data was kept in localStorage key "' + backupKey + '".' : '');
  };

  DL.loadAll = function () { DL.loadSettings(); DL.loadState(); };

  // Replace settings + state wholesale (used by sync.js for the server copy).
  DL.replaceAll = function (settingsObj, stateObj) {
    undoStack.length = 0; redoStack.length = 0;
    DL.store.settings = DL.sanitizeSettings(settingsObj);
    var st = stateObj ? DL.sanitizeState(stateObj) : null;
    DL.store.state = st || DL.defaultState(DL.presetTeams('nfl'), 'nfl');
  };
  DL.saveSettings = function () { return writeJSON(DL.KEYS.settings, DL.store.settings); };
  DL.saveState = function () { return writeJSON(DL.KEYS.state, DL.store.state); };

  /* ---------- derived ---------- */

  DL.teamColumnVisible = function () {
    var s = DL.store.settings;
    // Random Team: the team is given at the sale, so the column is always there.
    if (DL.isRandom()) return !!s.showTeam;
    return !!s.showTeam && (DL.store.state.phase === 'assigning' || s.teamInFilling !== 'hide');
  };

  DL.counts = function () {
    var rows = DL.store.state.rows, sold = 0, assigned = 0, revenue = 0;
    rows.forEach(function (r) {
      if (DL.hasSale(r)) sold++;
      if (r.team) assigned++;
      if (r.price != null) revenue += r.price;
    });
    return { total: rows.length, sold: sold, assigned: assigned, open: rows.length - sold, revenue: Math.round(revenue * 100) / 100 };
  };

  /*
   * Display order (array of row indexes). Sold rows first, sorted by the
   * "sortBy" setting; open spots follow in their original order.
   *  - price: highest first; same price -> sold earlier first; no price yet last.
   *  - time:  soldAt ascending (entry order).
   * The # column shows the position in this order.
   */
  // Each break type remembers its own sort: Draft Order starts on price,
  // Random Team on entry time.
  DL.sortKey = function () { return DL.isRandom() ? 'sortByRandom' : 'sortBy'; };
  DL.sortBy = function () { return DL.store.settings[DL.sortKey()] === 'time' ? 'time' : 'price'; };

  // While the Max width / Max height slider is being dragged, every view
  // draws the list at its FULL size (all spots, the whole box) so the host
  // sees the real limits they are setting, not the smaller auto sized list.
  // The dock stamps the time on each move; the stamp goes stale by itself a
  // few seconds later, so a missed "let go" can never leave it stuck.
  DL.SIZE_PREVIEW_MS = 2500;
  DL.sizePreview = function () {
    var at = Number(DL.store.settings.boxPreviewAt) || 0;
    return at > 0 && Math.abs(Date.now() - at) < DL.SIZE_PREVIEW_MS;
  };
  // Auto size as it should be drawn right now.
  DL.autoSize = function () { return !!DL.store.settings.autoSizeBox && !DL.sizePreview(); };

  /* ---------- hype: feature a team that is still available ----------
   * The auctioneer clicks a team on the hype board; every view then shows
   * it on stream for a few seconds ("Las Vegas Raiders, still on the board") and
   * it goes away by itself. state.hype carries the start time, so all views
   * (and a page that loads halfway through) stay in step. */
  DL.hypeMs = function () {
    var shipped = (typeof window !== 'undefined' && window.DRAFT_HYPE_DEFAULTS && Number(window.DRAFT_HYPE_DEFAULTS.seconds)) || 8;
    return DL.clamp(Number(DL.store.settings.hypeSeconds) || shipped, 2, 30) * 1000;
  };
  DL.hypeNow = function () {
    var h = DL.store.state.hype;
    if (!h) return null;
    var age = Date.now() - Date.parse(h.t);
    return age >= -1000 && age < DL.hypeMs() ? h : null;
  };
  DL.teamTaken = function (team) {
    var k = String(team || '').toLowerCase();
    return DL.store.state.rows.some(function (r) { return r.team && r.team.toLowerCase() === k; });
  };
  // opts.preview: a test run from the animation editor (any team, not logged).
  DL.startHype = function (team, opts) {
    var st = DL.store.state;
    opts = opts || {};
    if (!team || st.teams.indexOf(team) < 0 || (!opts.preview && DL.teamTaken(team))) return false;
    st.hype = { id: 'h' + Date.now().toString(36), team: team, t: DL.nowISO() };
    if (!opts.preview) logEvent({ t: st.hype.t, row: null, field: 'hype', from: null, to: team });
    DL.saveState();
    return true;
  };
  DL.stopHype = function () {
    if (!DL.store.state.hype) return false;
    DL.store.state.hype = null;
    DL.saveState();
    return true;
  };
  // File name a team's own hype picture would have ("las-vegas-raiders").
  DL.hypeKey = function (team) {
    return String(team || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  };

  // Where the marquee row goes and whether it shows at all.
  DL.marqueeGeom = function () {
    var s = DL.store.settings;
    var text = String(s.marqueeText || '').replace(/\s+/g, ' ').trim();
    var h = DL.clamp(Number(s.marqueeH) || 44, 16, 400);
    var top = s.marqueeAttach
      ? Math.max(0, s.teamsPanelY) + (s.showTeamsPanel ? Math.max(60, s.teamsPanelH) : 0)
      : Math.max(0, Number(s.marqueeY) || 0);
    return { on: !!s.showMarquee && !!text, text: text, h: h, top: top };
  };

  DL.displayOrder = function (sortBy) {
    var rows = DL.store.state.rows, by = sortBy || DL.sortBy();
    // While a row is being typed into, the editor holds the order steady.
    if (!sortBy && DL.orderHold && DL.orderHold.length === rows.length) return DL.orderHold.slice();
    var sold = [], open = [];
    rows.forEach(function (r, i) { (DL.hasSale(r) ? sold : open).push(i); });
    function ts(i) { var t = Date.parse(rows[i].soldAt); return isNaN(t) ? Infinity : t; }
    sold.sort(function (a, b) {
      if (by !== 'time') {
        var pa = rows[a].price, pb = rows[b].price;
        if (pa == null && pb != null) return 1;
        if (pb == null && pa != null) return -1;
        if (pa !== pb) return pb - pa;
      }
      return (ts(a) - ts(b)) || (a - b);
    });
    return sold.concat(open);
  };

  // Rows on screen: everything, or (collapse setting) sold rows + the next
  // few open spots. Returns { order: [row indexes], hiddenOpen: n }.
  DL.visibleRows = function () {
    var s = DL.store.settings, rows = DL.store.state.rows, order = DL.displayOrder();
    // The dock (compact editor) always lists every spot; only the on-stream
    // view (and the full-size preview of it) is shortened.
    var dock = typeof document !== 'undefined' && document.body && document.body.classList.contains('compact');
    if (!DL.autoSize() || dock) return { order: order, hiddenOpen: 0 };
    var keep = Math.max(0, Math.round(s.openShown)), shown = 0, out = [], hidden = 0;
    order.forEach(function (i) {
      if (DL.hasSale(rows[i])) out.push(i);
      else if (shown < keep) { out.push(i); shown++; }
      else hidden++;
    });
    return { order: out, hiddenOpen: hidden };
  };

  // Draft pick number per row index (1-based): position in price order.
  // The # column always shows this, whichever sort is on screen, so sorting
  // by entry time moves rows but each keeps its pick number.
  DL.pickNumbers = function () {
    var picks = [];
    // Random Team has no draft order: the numbers simply count down the list.
    DL.displayOrder(DL.isRandom() ? DL.sortBy() : 'price').forEach(function (i, pos) { picks[i] = pos + 1; });
    return picks;
  };

  DL.setBreakName = function (raw) {
    var st = DL.store.state, to = cleanText(raw, 80);
    if (st.breakName === to) return false;
    // Two breaks with the same name would be impossible to tell apart later.
    if (DL.breakNameTaken(to)) {
      if (DL.toast) DL.toast('Another break is already called "' + to + '". Pick a different name.', 4000);
      return false;
    }
    logEvent({ t: DL.nowISO(), row: null, field: 'breakName', from: st.breakName, to: to });
    st.breakName = to;
    DL.saveState();
    return true;
  };

  /* ---------- mutations ---------- */

  var undoStack = []; // in-memory only: batches of {row, field, from, to, meta}
  var UNDO_MAX = 100;

  var redoStack = []; // batches taken back by Undo, until the next new edit
  DL.canUndo = function () { return undoStack.length > 0; };
  DL.canRedo = function () { return redoStack.length > 0; };

  function logEvent(e) { DL.store.state.log.push(e); }
  DL.logEvent = logEvent;

  // Settings changes go in the same log. Rapid changes to one setting (a
  // slider drag, typing) are merged into one entry.
  DL.logSetting = function (key, from, to) {
    if (from === to) return;
    var log = DL.store.state.log, last = log[log.length - 1], now = DL.nowISO();
    if (last && last.field === 'setting' && last.key === key && Date.parse(now) - Date.parse(last.t) < 4000) {
      last.to = to;
      last.t = now;
      if (last.from === to) log.pop(); // changed and changed back
    } else {
      log.push({ t: now, row: null, field: 'setting', key: key, from: from, to: to });
    }
    DL.saveState();
  };

  /*
   * Set one cell. `raw` is user input (normalized here).
   * Timestamp rules:
   *  - soldAt: set the first time buyer or price becomes non-empty; never
   *    overwritten afterwards, even if the row is emptied and refilled (use
   *    DL.hasSale() for open/sold status). Undo restores the previous value.
   *  - updatedAt: every change.
   *  - teamAssignedAt: when a team is set; cleared if the team is cleared.
   * opts: { undo, raw (skip team matching), noSave, noUndo, collect: [] , source }
   * Returns the list of applied changes.
   */
  DL.setField = function (i, field, raw, opts) {
    opts = opts || {};
    var st = DL.store.state, s = DL.store.settings;
    var row = st.rows[i];
    if (!row) return [];
    var to;
    if (field === 'price') {
      to = DL.parsePrice(raw);
      if (typeof to === 'number' && isNaN(to)) return []; // unparseable: keep old value
    } else if (field === 'buyer') {
      to = cleanText(raw, 60);
    } else if (field === 'saleType') {
      to = cleanText(raw, 40);
    } else if (field === 'team') {
      to = cleanText(raw, 60);
      if (to && !opts.raw) to = DL.matchTeam(to);
    } else {
      return [];
    }
    if (row[field] === to) return [];

    var t = DL.nowISO();
    var changes = [];
    var wasSale = DL.hasSale(row);
    // Auto-advance only at the moment the list becomes complete, not on a
    // later correction to an already complete list.
    var wasAllSold = allSold(st), wasAllTeams = st.rows.every(function (r) { return r.team; });
    // Timestamps before this edit, so undo can put them back exactly.
    var meta = { soldAt: row.soldAt, teamAssignedAt: row.teamAssignedAt };
    function apply(f, from, val) {
      row[f] = val;
      row.updatedAt = t;
      var ev = { t: t, row: i + 1, field: f, from: from, to: val };
      if (opts.source) ev.source = opts.source;
      logEvent(ev);
      changes.push({ row: i, field: f, from: from, to: val, meta: meta });
    }
    apply(field, row[field], to);

    if (field === 'buyer' || field === 'price') {
      var isSale = DL.hasSale(row);
      if (!wasSale && isSale) {
        if (!row.soldAt) row.soldAt = t; // first sale time is kept forever
        st.lastActivity = { row: i, t: t };
        // New sale with no sale type yet: use the configured default.
        if (!opts.undo && !row.saleType && s.defaultSaleType) apply('saleType', '', s.defaultSaleType);
      } else if (wasSale && !isSale) {
        if (st.lastActivity && st.lastActivity.row === i) st.lastActivity = null;
      }
    }
    if ((field === 'buyer' || field === 'price') && !opts.undo && !wasAllSold) soldOutCheck();
    if (field === 'team' && to && !opts.undo && !wasAllTeams) teamsDoneCheck();
    if (field === 'team') {
      row.teamAssignedAt = to ? t : null;
      if (to) st.lastActivity = { row: i, t: t };
      else if (st.lastActivity && st.lastActivity.row === i) st.lastActivity = null;
    }

    if (opts.collect) Array.prototype.push.apply(opts.collect, changes);
    else if (!opts.undo && !opts.noUndo) pushUndo(changes);
    if (!opts.noSave) DL.saveState();
    return changes;
  };

  // Empty one spot (buyer, price, sale type, team) as a single undo step, so
  // it can be sold again. Returns false if there was nothing to clear.
  DL.clearRow = function (i) {
    var st = DL.store.state, row = st.rows[i];
    if (!row || (st.spin && st.spin.row === i)) return false;
    var batch = [];
    ['team', 'saleType', 'price', 'buyer'].forEach(function (f) {
      DL.setField(i, f, '', { collect: batch, raw: true, noSave: true, source: 'clear-row' });
    });
    if (!batch.length) return false;
    row.soldAt = null; // a resale gets its own time (undo puts the old one back)
    pushUndo(batch);
    DL.saveState();
    return true;
  };

  // Buyer names already used in this break, most spots first.
  DL.buyerNames = function (exceptRow) {
    var count = {}, name = {};
    DL.store.state.rows.forEach(function (r, i) {
      if (!r.buyer || i === exceptRow) return;
      var k = r.buyer.toLowerCase();
      count[k] = (count[k] || 0) + 1;
      name[k] = name[k] || r.buyer;
    });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); })
      .map(function (k) { return name[k]; });
  };

  // Redo puts back the edit that Undo just took away.
  DL.redo = function () {
    var e = redoStack.pop();
    if (!e) return false;
    e.batch.forEach(function (c) {
      DL.setField(c.row, c.field, c.to, { undo: true, raw: true, noSave: true, source: 'redo' });
    });
    Object.keys(e.after).forEach(function (i) {
      var row = DL.store.state.rows[i];
      if (row) { row.soldAt = e.after[i].soldAt; row.teamAssignedAt = e.after[i].teamAssignedAt; }
    });
    undoStack.push(e.batch);
    DL.saveState();
    return true;
  };

  function pushUndo(batch) {
    if (!batch.length) return;
    undoStack.push(batch);
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0; // a new edit ends the redo trail
  }

  // Undo applies the previous values as new (logged) edits; the log stays append-only.
  DL.undo = function () {
    var batch = undoStack.pop();
    if (!batch) return false;
    // Timestamps as they are now (after the edit), so Redo can put them back.
    var after = {};
    batch.forEach(function (c) {
      var r = DL.store.state.rows[c.row];
      if (r) after[c.row] = { soldAt: r.soldAt, teamAssignedAt: r.teamAssignedAt };
    });
    redoStack.push({ batch: batch, after: after });
    for (var k = batch.length - 1; k >= 0; k--) {
      var c = batch[k];
      DL.setField(c.row, c.field, c.from, { undo: true, raw: true, noSave: true, source: 'undo' });
      // Restore timestamps as they were before the undone edit (entries are
      // walked newest-first, so the oldest snapshot for a row wins).
      var row = DL.store.state.rows[c.row];
      if (row && c.meta) {
        row.soldAt = c.meta.soldAt;
        row.teamAssignedAt = c.meta.teamAssignedAt;
      }
    }
    DL.saveState();
    return true;
  };

  DL.setPhase = function (p) {
    DL.setStep(p === 'assigning' ? 'teams' : 'selling');
  };

  DL.setStep = function (step) {
    var st = DL.store.state;
    if (DL.steps().indexOf(step) < 0 || st.step === step) return;
    logEvent({ t: DL.nowISO(), row: null, field: 'step', from: st.step, to: step });
    st.step = step;
    st.phase = step === 'teams' || step === 'wrap' ? 'assigning' : 'filling';
    DL.saveState();
  };

  /* ---------- breaks: archive, new, reopen ---------- */

  DL.breakMeta = function (st) {
    var sold = 0, assigned = 0, total = 0;
    st.rows.forEach(function (r) {
      if (DL.hasSale(r)) sold++;
      if (r.team) assigned++;
      if (r.price != null) total += r.price;
    });
    return {
      id: st.id, name: st.breakName || 'Untitled break', updatedAt: DL.nowISO(),
      spots: st.rows.length, sold: sold, assigned: assigned, total: Math.round(total * 100) / 100
    };
  };

  // What gets written to a break's own file (everything but the history index).
  DL.breakSnapshot = function () {
    var st = DL.store.state, copy = {};
    Object.keys(st).forEach(function (k) { if (k !== 'history' && k !== 'spin' && k !== 'shuffleFx' && k !== 'hype') copy[k] = st[k]; });
    return {
      app: 'draftlist-break', id: st.id, savedAt: DL.nowISO(),
      title: DL.store.settings.title, currency: DL.store.settings.currency, state: copy
    };
  };

  function upsertHistory(meta) {
    var h = DL.store.state.history, i = -1;
    h.forEach(function (x, k) { if (x.id === meta.id) i = k; });
    if (i >= 0) h[i] = meta; else h.unshift(meta);
  }

  // Save the current break to its own file and refresh its line in the index.
  DL.archiveCurrent = function () {
    var st = DL.store.state;
    return DL.archive.put(st.id, DL.breakSnapshot()).then(function () {
      upsertHistory(DL.breakMeta(st));
      DL.saveState();
    });
  };

  // Remove a saved break for good: its file and its line in the index. The
  // open break can't be deleted (start or open another one first).
  DL.deleteBreak = function (id) {
    var st = DL.store.state;
    if (!id || id === st.id) return Promise.reject(new Error('The open break cannot be deleted.'));
    return DL.archive.remove(id).then(function () {
      st.history = st.history.filter(function (h) { return h.id !== id; });
      DL.saveState();
    });
  };

  // "Break #465 4X Hobby" -> "Break #466 4X Hobby" (first number after a #,
  // else the first number); unchanged if there is no number.
  // Is this name already used by another saved break? (case-insensitive)
  DL.breakNameTaken = function (name) {
    var st = DL.store.state, key = cleanText(name, 80).toLowerCase();
    if (!key) return false;
    return st.history.some(function (h) { return h.id !== st.id && (h.name || '').toLowerCase() === key; });
  };

  // One step on from a name. Only a number that is clearly the break's own
  // counts: one right after "#", or one at the very end. Numbers inside the
  // product ("4X Hobby") are left alone; with no break number, " 2" is added.
  //   "Break #465 4X Hobby" -> "Break #466 4X Hobby"
  //   "Friday Night 12"     -> "Friday Night 13"
  //   "4X Hobby Mega Box"   -> "4X Hobby Mega Box 2"
  function bumpName(name) {
    var m = /#(\d+)/.exec(name) || /(\d+)\s*$/.exec(name);
    if (!m) return name ? name + ' 2' : '';
    var n = String(parseInt(m[1], 10) + 1);
    while (n.length < m[1].length) n = '0' + n;
    var at = m.index + m[0].indexOf(m[1]);
    return name.slice(0, at) + n + name.slice(at + m[1].length);
  }

  // Suggested name for the next break: bumped until no saved break has it.
  DL.nextBreakName = function (name) {
    var next = bumpName(name), guard = 0;
    while (next && DL.breakNameTaken(next) && guard++ < 500) next = bumpName(next);
    return next;
  };

  // Archive this break, then start an empty one (same team list) in Setup.
  DL.newBreak = function () {
    return DL.archiveCurrent().then(function () {
      var old = DL.store.state;
      var st = DL.defaultState(old.teams, old.presetKey);
      st.step = 'setup';
      st.breakType = old.breakType; // the next break is usually the same kind
      st.breakName = DL.nextBreakName(old.breakName || '');
      st.history = old.history;
      st.log.push({ t: DL.nowISO(), row: null, field: 'newBreak', from: old.breakName, to: st.breakName });
      DL.store.state = st;
      undoStack.length = 0; redoStack.length = 0;
      DL.saveState();
    });
  };

  // Archive this break, then make an earlier one the current break again.
  DL.openBreak = function (id) {
    if (id === DL.store.state.id) return Promise.resolve();
    return DL.archiveCurrent().then(function () { return DL.archive.get(id); }).then(function (snap) {
      var st = snap && snap.state ? DL.sanitizeState(snap.state) : null;
      if (!st) throw new Error('That break could not be read.');
      st.id = id;
      st.history = DL.store.state.history;
      st.log.push({ t: DL.nowISO(), row: null, field: 'reopen', from: null, to: st.breakName });
      DL.store.state = st;
      undoStack.length = 0; redoStack.length = 0;
      DL.saveState();
    });
  };

  // Back to a fresh install: default settings, the sample list, empty log.
  // Replace the open break with the sample one (keeps the index of breaks).
  DL.loadSample = function () {
    var old = DL.store.state, st = DL.seedState();
    st.id = old.id;
    st.history = old.history;
    undoStack.length = 0; redoStack.length = 0;
    DL.store.state = st;
    DL.saveState();
  };

  DL.resetEverything = function () {
    DL.store.settings = DL.defaultSettings();
    DL.store.settings.settingsV2 = true;
    DL.store.state = DL.blankState();
    undoStack.length = 0; redoStack.length = 0;
    DL.saveSettings();
    DL.saveState();
  };

    DL.clearList = function () {
    var st = DL.store.state;
    logEvent({ t: DL.nowISO(), row: null, field: 'clear', from: DL.counts().sold, to: 0 });
    st.rows = st.teams.map(DL.newRow);
    st.phase = 'filling';
    st.step = 'selling';
    st.lastActivity = null;
    st.shuffles = [];
    st.spin = null;
    undoStack.length = 0; redoStack.length = 0;
    DL.saveState();
  };

  // Rows (0-based indexes) whose assigned team is not in `teams`
  // (case-insensitive). Used to warn before switching team lists.
  DL.orphanTeamRows = function (teams, rowCount) {
    var inList = {};
    teams.forEach(function (t) { inList[t.toLowerCase()] = 1; });
    var out = [];
    DL.store.state.rows.forEach(function (r, i) {
      if (rowCount != null && i >= rowCount) return;
      if (r.team && !inList[r.team.toLowerCase()]) out.push(i);
    });
    return out;
  };

  // Replace the team list. Rows are kept by index; extra rows are dropped,
  // missing rows are added empty (the UI confirms before dropping data).
  // opts.clearOrphans: clear (and log) teams that are not in the new list.
  DL.setTeams = function (teams, presetKey, opts) {
    opts = opts || {};
    var st = DL.store.state;
    var oldLen = st.teams.length;
    st.teams = teams.slice();
    st.presetKey = presetKey || 'custom';
    if (teams.length < st.rows.length) st.rows = st.rows.slice(0, teams.length);
    while (st.rows.length < teams.length) st.rows.push(DL.newRow());
    if (st.lastActivity && st.lastActivity.row >= teams.length) st.lastActivity = null;
    logEvent({ t: DL.nowISO(), row: null, field: 'teams', from: oldLen, to: teams.length });
    if (opts.clearOrphans) {
      DL.orphanTeamRows(teams).forEach(function (i) {
        DL.setField(i, 'team', '', { raw: true, noSave: true, noUndo: true, source: 'teams' });
      });
    }
    undoStack.length = 0; redoStack.length = 0;
    DL.saveState();
  };

  // Unbiased random int in [0, n) using crypto when available.
  function randInt(n) {
    var c = window.crypto || window.msCrypto;
    if (c && c.getRandomValues) {
      var buf = new Uint32Array(1), lim = Math.floor(0x100000000 / n) * n;
      do { c.getRandomValues(buf); } while (buf[0] >= lim);
      return buf[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  DL.SHUFFLE_FX_MS = 2000; // ~10 visible reshuffles, then stop

  DL.shuffleFxActive = function () {
    var fx = DL.store.state && DL.store.state.shuffleFx;
    return !!fx && Date.now() < Date.parse(fx.t) + fx.ms;
  };

  // Which teams are free, which rows lack a team. Used by the confirm dialog too.
  DL.shufflePlan = function () {
    var st = DL.store.state, used = {};
    st.rows.forEach(function (r) { if (r.team) used[r.team.toLowerCase()] = 1; });
    var pool = st.teams.filter(function (t) { return !used[t.toLowerCase()]; });
    var targets = [];
    st.rows.forEach(function (r, i) { if (!r.team) targets.push(i); });
    return { pool: pool, targets: targets, openTargets: targets.filter(function (i) { return !DL.hasSale(st.rows[i]); }).length };
  };

  DL.shuffleTeams = function () {
    var st = DL.store.state, plan = DL.shufflePlan();
    var pool = plan.pool.slice();
    for (var i = pool.length - 1; i > 0; i--) { // Fisher-Yates
      var j = randInt(i + 1), tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    var n = Math.min(pool.length, plan.targets.length), batch = [], t = DL.nowISO();
    for (var k = 0; k < n; k++) {
      DL.setField(plan.targets[k], 'team', pool[k], { raw: true, noSave: true, collect: batch, source: 'shuffle' });
    }
    st.lastActivity = null; // don't single out one row after a bulk shuffle
    st.shuffles.push({ t: t, count: n });
    // Every view flicks these rows' team cells through random teams for a
    // moment, then shows the real result (see DL.shuffleFxActive / app.js).
    st.shuffleFx = { t: t, ms: DL.SHUFFLE_FX_MS, rows: plan.targets.slice(0, n) };
    logEvent({ t: t, row: null, field: 'shuffle', from: null, to: n });
    if (st.phase !== 'assigning') DL.setPhase('assigning');
    pushUndo(batch);
    DL.saveState();
    return n;
  };

  /* ---------- test data (Settings -> Testing) ---------- */

  var FAKE_A = ['card', 'slab', 'rip', 'break', 'hobby', 'rookie', 'chase', 'pack', 'wax', 'gem', 'mint', 'auto', 'patch', 'refractor', 'box'];
  var FAKE_B = ['king', 'queen', 'hunter', 'daddy', 'fiend', 'lord', 'nerd', 'collector', 'guy', 'gal', 'master', 'chaser', 'boss'];

  function fakeHandle() {
    var a = FAKE_A[Math.floor(Math.random() * FAKE_A.length)];
    var b = FAKE_B[Math.floor(Math.random() * FAKE_B.length)];
    var sep = ['', '_', '.', ''][Math.floor(Math.random() * 4)];
    return a + sep + b + (Math.random() < 0.6 ? Math.floor(Math.random() * 99 + 1) : '');
  }

  function fakeSaleType() {
    var types = DL.store.settings.saleTypes;
    return types.length && Math.random() < 0.2 ? types[Math.floor(Math.random() * types.length)] : '';
  }

  // Fill one open row with a random sale. `t` = soldAt (ISO), default now.
  function fakeInto(i, t) {
    var st = DL.store.state, r = st.rows[i];
    t = t || DL.nowISO();
    // About a third of test sales go to someone who already bought a spot:
    // repeat buyers are common and need testing (packing list, sorting).
    var existing = st.rows.filter(function (x) { return x.buyer; }).map(function (x) { return x.buyer; });
    r.buyer = existing.length >= 2 && Math.random() < 0.35
      ? existing[Math.floor(Math.random() * existing.length)]
      : fakeHandle();
    r.price = Math.round(20 + Math.random() * 130);
    r.saleType = fakeSaleType();
    r.soldAt = t; r.updatedAt = t;
    logEvent({ t: t, row: i + 1, field: 'buyer', from: '', to: r.buyer, source: 'test' });
    logEvent({ t: t, row: i + 1, field: 'price', from: null, to: r.price, source: 'test' });
    if (r.saleType) logEvent({ t: t, row: i + 1, field: 'saleType', from: '', to: r.saleType, source: 'test' });
  }

  function openRows() {
    var out = [];
    DL.store.state.rows.forEach(function (r, i) { if (!DL.hasSale(r)) out.push(i); });
    return out;
  }

  // Add one random sale to the next open spot. Returns false when sold out.
  function allSold(st) { return st.rows.every(DL.isSold); }

  // The last open spot just sold while filling: move on to assigning teams.
  function soldOutCheck() {
    var st = DL.store.state;
    // Every spot needs a buyer and a price (not just the name typed so far).
    if (st.phase !== 'filling' || !st.rows.every(DL.isSold)) return;
    if (st.breakType === 'random') return; // no Teams step to move to
    logEvent({ t: DL.nowISO(), row: null, field: 'step', from: st.step, to: 'teams', source: 'sold out' });
    st.phase = 'assigning';
    st.step = 'teams';
    DL.autoFlipped = true; // the editor shows a note and opens the first team
  }

  // Every spot has a team while assigning: move on to Wrap up.
  function teamsDoneCheck() {
    var st = DL.store.state;
    if (st.step !== 'teams' || !st.rows.every(function (r) { return r.team; })) return;
    // No automatic move to Wrap up: people may still trade or swap teams.
    // The host goes there when ready; this only triggers a heads-up.
    DL.autoWrapped = true;
  }

  DL.addFakeSale = function () {
    var open = openRows();
    if (!open.length) return false;
    fakeInto(open[0]);
    soldOutCheck();
    DL.autoFlipped = false; // only the list editor reacts to this
    DL.store.state.lastActivity = { row: open[0], t: DL.nowISO() };
    undoStack.length = 0; redoStack.length = 0;
    DL.saveState();
    return true;
  };

  // Fill every open spot; sale times are spaced ~45s apart ending now so the
  // "entry time" sort has something to show. Returns how many were added.
  DL.autoFill = function () {
    var open = openRows(), now = Date.now();
    open.forEach(function (i, k) {
      fakeInto(i, new Date(now - (open.length - 1 - k) * 45000).toISOString());
    });
    DL.store.state.lastActivity = null;
    undoStack.length = 0; redoStack.length = 0;
    DL.saveState();
    return open.length;
  };

  /* ---------- import / export ---------- */

  function csvCell(v) {
    if (v == null) return '';
    v = String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // avoid spreadsheet formula injection
    if (/[",\r\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
    return v;
  }

  // File name base: "Break-465-4X-Hobby_2026-12-07_19-30" (or "draft-list_...").
  DL.exportBase = function () {
    var name = String(DL.store.state.breakName || '').replace(/[^A-Za-z0-9#]+/g, '-').replace(/#/g, '').replace(/^-+|-+$/g, '');
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    var stamp = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + '-' + p(d.getMinutes());
    return (name || 'draft-list') + '_' + stamp;
  };

  DL.toCSV = function () {
    var head = ['break', 'pick', 'spot', 'buyer', 'sale_type', 'price', 'team', 'sold_at', 'updated_at', 'team_assigned_at'];
    var lines = [head.join(',')];
    var rows = DL.store.state.rows;
    var picks = DL.pickNumbers();
    DL.displayOrder().forEach(function (i) {
      var pos = picks[i] - 1;
      var r = rows[i];
      lines.push([csvCell(DL.store.state.breakName || ''), pos + 1, i + 1, csvCell(r.buyer), csvCell(r.saleType), r.price == null ? '' : r.price,
        csvCell(r.team), r.soldAt || '', r.updatedAt || '', r.teamAssignedAt || ''].join(','));
    });
    return lines.join('\r\n') + '\r\n';
  };

  DL.toJSON = function () {
    return JSON.stringify({
      app: 'draft-list',
      version: 1,
      breakName: DL.store.state.breakName || '',
      exportedAt: DL.nowISO(),
      settings: DL.store.settings,
      state: DL.store.state
    }, null, 2);
  };

  // Everything in one file: settings, the open break (with the index of all
  // breaks) and every other saved break. Resolves { json, count, missing }.
  DL.fullBackup = function () {
    var st = DL.store.state;
    return DL.archiveCurrent().then(function () {
      var ids = st.history.map(function (h) { return h.id; }).filter(function (id) { return id !== st.id; });
      var breaks = {}, missing = 0;
      return Promise.all(ids.map(function (id) {
        return DL.archive.get(id).then(function (snap) { breaks[id] = snap; }, function () { missing++; });
      })).then(function () {
        return {
          count: Object.keys(breaks).length + 1, missing: missing,
          json: JSON.stringify({
            app: 'draft-list', version: 2, kind: 'full-backup', exportedAt: DL.nowISO(),
            settings: DL.store.settings, state: st, breaks: breaks
          }, null, 2)
        };
      });
    });
  };

  // Put a backup's saved breaks back (after importData). Resolves how many.
  DL.restoreBreaks = function (breaks) {
    if (!breaks || typeof breaks !== 'object') return Promise.resolve(0);
    var n = 0;
    return Promise.all(Object.keys(breaks).map(function (id) {
      var snap = breaks[id];
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !snap || typeof snap !== 'object' || !snap.state) return null;
      return DL.archive.put(id, snap).then(function () { n++; }, function () {});
    })).then(function () { return n; });
  };

  // Returns an error string, or '' on success.
  DL.importData = function (obj) {
    if (!obj || typeof obj !== 'object') return 'Not a JSON object.';
    var st = obj.state ? DL.sanitizeState(obj.state) : null;
    if (obj.state && !st) return 'The file has no valid team list / rows.';
    if (!st && !obj.settings) return 'No "state" or "settings" found in the file.';
    if (obj.settings) DL.store.settings = DL.sanitizeSettings(obj.settings);
    if (st) {
      st.log.push({ t: DL.nowISO(), row: null, field: 'import', from: null, to: st.rows.length });
      DL.store.state = st;
    }
    undoStack.length = 0; redoStack.length = 0;
    DL.saveSettings();
    DL.saveState();
    return '';
  };

  DL.stampForFile = function () {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  };

  DL.download = function (name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  };
})();
