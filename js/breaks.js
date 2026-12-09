/*
 * breaks.js: the host's workflow around a break.
 *
 *  - Step card (editor only): Setup form before selling, Wrap-up actions once
 *    every spot has a team.
 *  - Breaks list (Settings > Show): every saved break; start a new one or
 *    reopen an earlier one.
 *  - Packing list (?view=packing[&break=<id>]): a print-ready page.
 *
 * The data side (archive, newBreak, openBreak) lives in state.js / sync.js.
 */
(function () {
  'use strict';

  var DL = window.DL;
  var el = DL.el;

  function btn(label, cls, onClick) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function fail(err) { DL.toast((err && err.message) || 'Something went wrong.', 4000); }

  // After the whole state was swapped (new / reopened break).
  function afterSwap() {
    cardKey = '';
    DL.applyStyles();
    DL.render();
    DL.settingsUI.sync();
    DL.settingsUI.syncData();
  }

  /* ---------- actions ---------- */

  function finishAndNew() {
    var st = DL.store.state, c = DL.counts();
    var msg = 'Finish "' + (st.breakName || 'this break') + '" and start a new one?\n\n' +
      'This break is saved and stays in Settings > Breaks.';
    if (c.sold < c.total || c.assigned < c.total) {
      msg += '\n\nNote: ' + (c.total - c.sold) + ' spot(s) unsold, ' + (c.total - c.assigned) + ' without a team.';
    }
    if (!window.confirm(msg)) return;
    DL.newBreak().then(function () {
      afterSwap();
      DL.toast('New break started');
    }, fail);
  }

  function reopen(meta) {
    if (!window.confirm('Open "' + meta.name + '"?\n\nIt becomes the break on stream. The current break is saved first.')) return;
    DL.openBreak(meta.id).then(function () {
      afterSwap();
      DL.toast('Opened ' + meta.name);
    }, fail);
  }

  // Packing list for the current break (saved first so the page is up to
  // date) or for an archived one.
  function packing(id) {
    var cur = DL.store.state.id;
    var go = function () { return DL.openInBrowser('view=packing&break=' + (id || cur)); };
    if (!id || id === cur) DL.archiveCurrent().then(go, fail);
    else go();
  }

  /* ---------- step card ---------- */

  var cardKey = '';

  function renderCard() {
    var card = document.getElementById('stepcard');
    if (!card) return;
    var st = DL.store.state;
    if (DL.readOnly || (st.step !== 'setup' && st.step !== 'wrap')) { card.hidden = true; cardKey = ''; return; }
    card.hidden = false;
    var c = DL.counts();
    var key = st.step + '|' + st.id + '|' + (st.step === 'wrap' ? [c.sold, c.assigned, c.revenue].join(',') : st.teams.length + st.presetKey);
    if (key === cardKey) return; // don't rebuild under the host's cursor
    cardKey = key;
    card.textContent = '';
    if (st.step === 'setup') buildSetup(card, st); else buildWrap(card, st, c);
  }

  function field(label, control) {
    var f = el('label', 'sc-field');
    f.appendChild(el('span', 'sc-label', label));
    f.appendChild(control);
    return f;
  }

  function buildSetup(card, st) {
    card.appendChild(el('div', 'sc-title', 'Set up the break'));

    var name = el('input');
    name.type = 'text';
    name.maxLength = 80;
    name.placeholder = 'Break #465 4X Hobby';
    name.value = st.breakName || '';
    name.addEventListener('change', function () { DL.setBreakName(name.value); DL.render(); });
    name.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    card.appendChild(field('Break name', name));

    var presets = window.DRAFT_PRESETS || {};
    var sel = el('select');
    Object.keys(presets).forEach(function (k) {
      var o = el('option', null, presets[k].name || k);
      o.value = k;
      sel.appendChild(o);
    });
    var custom = el('option', null, 'Custom list (' + st.teams.length + ')');
    custom.value = 'custom';
    if (!presets[st.presetKey]) sel.appendChild(custom);
    sel.value = presets[st.presetKey] ? st.presetKey : 'custom';
    sel.addEventListener('change', function () {
      if (sel.value === 'custom') return;
      if (DL.counts().sold && !window.confirm('Change the team list? Spots already entered are kept by position.')) {
        sel.value = st.presetKey;
        return;
      }
      DL.setTeams(DL.presetTeams(sel.value), sel.value, { clearOrphans: true });
      afterSwap();
    });
    card.appendChild(field('Teams', sel));
    card.appendChild(el('div', 'sc-note', st.teams.length + ' spots. Edit the list in Settings > Auction data.'));

    var row = el('div', 'sc-actions');
    row.appendChild(btn('Start selling', 'primary', function () {
      if (document.activeElement === name) DL.setBreakName(name.value);
      DL.setStep('selling');
      DL.render();
      DL.editor.startAtNextOpen();
    }));
    card.appendChild(row);
  }

  function buildWrap(card, st, c) {
    card.appendChild(el('div', 'sc-title', 'Wrap up'));
    var bits = [c.sold + ' of ' + c.total + ' sold', c.assigned + ' teams assigned', DL.formatPrice(c.revenue) + ' total'];
    card.appendChild(el('div', 'sc-note', bits.join(' · ')));

    var row = el('div', 'sc-actions');
    row.appendChild(btn('Packing list', 'primary', function () { packing(); }));
    row.appendChild(btn('Export CSV', null, function () {
      DL.download(DL.exportBase() + '.csv', DL.toCSV(), 'text/csv;charset=utf-8');
    }));
    row.appendChild(btn('Export log', null, function () {
      DL.download(DL.exportBase() + '_log.csv', DL.logToCSV(), 'text/csv;charset=utf-8');
    }));
    card.appendChild(row);

    var row2 = el('div', 'sc-actions');
    row2.appendChild(btn('Finish & start new break', null, finishAndNew));
    card.appendChild(row2);
  }

  /* ---------- breaks list (Settings) ---------- */

  var listEl = null;

  function buildList(box) {
    var row = el('div', 'btn-row');
    row.appendChild(btn('Finish & start new break', null, finishAndNew));
    box.appendChild(row);
    listEl = el('div', 'breaks');
    box.appendChild(listEl);
  }

  function refreshList() {
    if (!listEl || !listEl.closest('details').open) return;
    var st = DL.store.state;
    var items = [DL.breakMeta(st)].concat(st.history.filter(function (h) { return h.id !== st.id; }));
    listEl.textContent = '';
    items.forEach(function (m, i) {
      var item = el('div', 'break-item' + (i === 0 ? ' current' : ''));
      var info = el('div', 'break-info');
      info.appendChild(el('div', 'break-name', m.name + (i === 0 ? '  (current)' : '')));
      var when = i === 0 ? DL.STEP_LABELS[st.step] : (m.updatedAt ? new Date(m.updatedAt).toLocaleDateString() : '');
      info.appendChild(el('div', 'break-meta', [when, m.sold + '/' + m.spots + ' sold', DL.formatPrice(m.total)].filter(Boolean).join(' · ')));
      item.appendChild(info);
      var acts = el('div', 'break-acts');
      acts.appendChild(btn('Packing list', 'btn-mini', function () { packing(m.id); }));
      if (i > 0) acts.appendChild(btn('Open', 'btn-mini', function () { reopen(m); }));
      item.appendChild(acts);
      listEl.appendChild(item);
    });
  }

  /* ---------- break switcher (top left of the toolbar) ---------- */

  var menuEl = null;

  function closeBreakMenu() {
    if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    menuEl = null;
    document.removeEventListener('mousedown', outsideMenu, true);
    document.removeEventListener('keydown', escMenu, true);
  }
  function outsideMenu(e) {
    if (menuEl && !menuEl.contains(e.target) && !(e.target.closest && e.target.closest('#break-btn'))) closeBreakMenu();
  }
  function escMenu(e) { if (e.key === 'Escape') { e.stopPropagation(); closeBreakMenu(); } }

  function openBreakMenu() {
    if (menuEl) { closeBreakMenu(); return; }
    var st = DL.store.state, anchor = document.getElementById('break-btn').getBoundingClientRect();
    menuEl = el('div', 'dl-menu');
    menuEl.setAttribute('role', 'listbox');
    var items = [DL.breakMeta(st)].concat(st.history.filter(function (h) { return h.id !== st.id; }));
    items.forEach(function (m, i) {
      var it = el('div', 'mi nomark' + (i === 0 ? ' current' : ''));
      it.appendChild(el('span', 'mi-label', m.name));
      it.appendChild(el('span', 'mi-meta', m.sold + '/' + m.spots));
      it.addEventListener('click', function () { closeBreakMenu(); if (i > 0) reopen(m); });
      menuEl.appendChild(it);
    });
    var add = el('div', 'mi mi-new mi-spin');
    add.appendChild(el('span', 'mi-label', '+ New break'));
    add.addEventListener('click', function () { closeBreakMenu(); finishAndNew(); });
    menuEl.appendChild(add);
    document.body.appendChild(menuEl);
    var w = Math.max(anchor.width, 260);
    menuEl.style.width = w + 'px';
    menuEl.style.left = Math.max(8, Math.min(anchor.left, window.innerWidth - w - 8)) + 'px';
    menuEl.style.top = (anchor.bottom + 4) + 'px';
    menuEl.style.maxHeight = Math.max(160, window.innerHeight - anchor.bottom - 16) + 'px';
    document.addEventListener('mousedown', outsideMenu, true);
    document.addEventListener('keydown', escMenu, true);
  }

  function refreshBreakButton() {
    var n = document.getElementById('break-btn-name');
    if (n) n.textContent = DL.store.state.breakName || 'Untitled break';
  }

  function initToolbar() {
    var b = document.getElementById('break-btn');
    if (b) b.addEventListener('click', openBreakMenu);
  }

  DL.breaksUI = {
    renderCard: function () { renderCard(); refreshBreakButton(); },
    buildList: buildList, refreshList: refreshList, initToolbar: initToolbar
  };

  /* ---------- packing list page ---------- */

  var pk = { st: null, title: '', currency: '$', group: 'buyer', prices: true };

  function money(n) {
    if (n == null) return '';
    var whole = Math.round(n) === n;
    return pk.currency + n.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  }

  // Sold rows with their draft pick (price high to low, earlier sale first).
  function packedRows(st) {
    var sold = [];
    st.rows.forEach(function (r, i) { if (DL.hasSale(r)) sold.push({ r: r, i: i }); });
    sold.sort(function (a, b) {
      var pa = a.r.price, pb = b.r.price;
      if (pa == null && pb != null) return 1;
      if (pb == null && pa != null) return -1;
      if (pa !== pb) return pb - pa;
      return (Date.parse(a.r.soldAt) || 0) - (Date.parse(b.r.soldAt) || 0) || a.i - b.i;
    });
    sold.forEach(function (x, k) { x.pick = k + 1; });
    return sold;
  }

  function td(tr, text, cls) { tr.appendChild(el('td', cls || null, text)); }

  function tableOf(rows, cols) {
    var t = el('table', 'pk-table'), head = el('tr');
    cols.forEach(function (c) { head.appendChild(el('th', c.cls || null, c.label)); });
    t.appendChild(head);
    rows.forEach(function (x) {
      var tr = el('tr');
      cols.forEach(function (c) { td(tr, c.get(x), c.cls); });
      t.appendChild(tr);
    });
    return t;
  }

  function renderPacking() {
    var root = document.getElementById('packing'), st = pk.st;
    root.textContent = '';
    var rows = packedRows(st);
    var total = 0;
    rows.forEach(function (x) { if (x.r.price != null) total += x.r.price; });

    var head = el('div', 'pk-head');
    head.appendChild(el('h1', null, st.breakName || 'Break'));
    var sub = [pk.title, new Date().toLocaleString(), rows.length + ' of ' + st.rows.length + ' spots sold'];
    if (pk.prices) sub.push(money(Math.round(total * 100) / 100) + ' total');
    head.appendChild(el('div', 'pk-sub', sub.filter(Boolean).join(' · ')));
    root.appendChild(head);

    var bar = el('div', 'pk-controls');
    bar.appendChild(el('span', 'pk-ctl-label', 'Group by'));
    [['buyer', 'Buyer'], ['team', 'Team'], ['pick', 'Pick order']].forEach(function (g) {
      var b = btn(g[1], pk.group === g[0] ? 'on' : null, function () { pk.group = g[0]; renderPacking(); });
      bar.appendChild(b);
    });
    var lab = el('label', 'pk-check');
    var cb = el('input');
    cb.type = 'checkbox';
    cb.checked = pk.prices;
    cb.addEventListener('change', function () { pk.prices = cb.checked; renderPacking(); });
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' Show prices'));
    bar.appendChild(lab);
    bar.appendChild(btn('Print', 'primary', function () { window.print(); }));
    root.appendChild(bar);

    var priceCol = { label: 'Price', cls: 'num', get: function (x) { return money(x.r.price); } };
    var typeCol = { label: 'Type', get: function (x) { return x.r.saleType || ''; } };
    var pickCol = { label: 'Pick', cls: 'num', get: function (x) { return String(x.pick); } };
    var teamCol = { label: 'Team', get: function (x) { return x.r.team || '(no team)'; } };
    var buyerCol = { label: 'Buyer', get: function (x) { return x.r.buyer || '(no name)'; } };
    var boxCol = { label: '', cls: 'box', get: function () { return ''; } };

    if (pk.group === 'buyer') {
      // One block per buyer: everything that goes in their box.
      var by = {}, order = [];
      rows.forEach(function (x) {
        var k = (x.r.buyer || '(no name)').toLowerCase();
        if (!by[k]) { by[k] = { name: x.r.buyer || '(no name)', rows: [] }; order.push(k); }
        by[k].rows.push(x);
      });
      order.sort();
      order.forEach(function (k) {
        var g = by[k], sum = 0;
        g.rows.forEach(function (x) { if (x.r.price != null) sum += x.r.price; });
        var blk = el('div', 'pk-block');
        var h = el('div', 'pk-buyer');
        h.appendChild(el('span', 'pk-box'));
        h.appendChild(el('span', 'pk-buyer-name', g.name));
        h.appendChild(el('span', 'pk-buyer-meta', g.rows.length + (g.rows.length === 1 ? ' spot' : ' spots') + (pk.prices ? ' · ' + money(Math.round(sum * 100) / 100) : '')));
        blk.appendChild(h);
        var cols = [teamCol, pickCol, typeCol];
        if (pk.prices) cols.push(priceCol);
        blk.appendChild(tableOf(g.rows, cols));
        root.appendChild(blk);
      });
    } else {
      var sorted = rows.slice();
      if (pk.group === 'team') {
        var pos = {};
        st.teams.forEach(function (t, i) { pos[t.toLowerCase()] = i; });
        sorted.sort(function (a, b) {
          var pa = pos[(a.r.team || '').toLowerCase()], pb = pos[(b.r.team || '').toLowerCase()];
          return (pa == null ? 1e9 : pa) - (pb == null ? 1e9 : pb) || a.pick - b.pick;
        });
      }
      var cols2 = pk.group === 'team' ? [boxCol, teamCol, buyerCol, pickCol, typeCol] : [boxCol, pickCol, buyerCol, teamCol, typeCol];
      if (pk.prices) cols2.push(priceCol);
      root.appendChild(tableOf(sorted, cols2));
    }

    var open = st.rows.length - rows.length;
    if (open) root.appendChild(el('div', 'pk-note', open + ' spot' + (open === 1 ? '' : 's') + ' not sold.'));
    document.title = (st.breakName || 'Break') + ' packing list';
  }

  DL.packing = {
    start: function () {
      document.documentElement.className = 'view-packing';
      document.body.classList.add('view-packing');
      var root = document.getElementById('packing');
      root.hidden = false;
      var m = /[?&]break=([A-Za-z0-9_-]{1,40})/.exec(window.location.search);
      var cur = DL.store.state;
      var show = function (st, title, currency) {
        pk.st = st;
        pk.title = title || DL.store.settings.title;
        pk.currency = currency || DL.store.settings.currency;
        renderPacking();
      };
      if (!m || (cur && m[1] === cur.id)) { show(cur); return; }
      DL.archive.get(m[1]).then(function (snap) {
        var st = snap && snap.state ? DL.sanitizeState(snap.state) : null;
        if (!st) throw new Error('That break could not be read.');
        show(st, snap.title, snap.currency);
      }).catch(function (e) {
        root.appendChild(el('p', null, (e && e.message) || 'That break was not found.'));
      });
    }
  };
})();
