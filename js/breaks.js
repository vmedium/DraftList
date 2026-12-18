/*
 * breaks.js: the host's workflow around a break.
 *
 *  - Step card (editor only): Setup form before selling, Wrap-up actions once
 *    every spot has a team.
 *  - Breaks list (Settings > All breaks): every saved break; start a new one or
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

  /* ---------- step guard ----------
   * Moving ahead by hand is checked: Teams needs every spot sold, Wrap up
   * needs every team assigned. The host can still go on (a break that never
   * sells out), but only after seeing what's missing. */

  function stepProblem(step) {
    var st = DL.store.state, n = st.rows.length;
    var unsold = st.rows.filter(function (r) { return !DL.isSold(r); }).length;
    var noTeam = st.rows.filter(function (r) { return !r.team; }).length;
    if ((step === 'teams' || step === 'wrap') && unsold) {
      return unsold + ' of ' + n + ' spot' + (n === 1 ? '' : 's') + (unsold === 1 ? " isn't" : " aren't") + ' sold yet (' + (DL.showPrice() ? 'buyer and price' : 'no buyer') + ').';
    }
    if (step === 'wrap' && noTeam) {
      return noTeam + ' of ' + n + ' spot' + (n === 1 ? '' : 's') + (noTeam === 1 ? " doesn't" : " don't") + ' have a team yet.';
    }
    return '';
  }

  // Step change asked for by the host (buttons, P key). Returns true if it happened.
  // A break must be named before anything else happens: true while the host
  // is still on Setup with no name. Points them at the name field.
  DL.needsName = function (quiet) {
    var st = DL.store.state;
    if (st.step !== 'setup' || (st.breakName || '').trim()) return false;
    if (!quiet) {
      DL.toast('Type a name for this break first', 2500);
      var f = document.getElementById('setup-name');
      if (f) { f.classList.add('bad'); f.focus(); }
    }
    return true;
  };

  DL.requestStep = function (step) {
    var st = DL.store.state;
    if (st.step === step) return false;
    if (DL.needsName()) return false;
    var ahead = DL.steps().indexOf(step) > DL.steps().indexOf(st.step);
    var problem = ahead ? stepProblem(step) : '';
    if (problem && !window.confirm(problem + '\n\nMove to ' + DL.STEP_LABELS[step] + ' anyway?')) return false;
    DL.setStep(step);
    DL.render();
    return true;
  };
  DL.stepProblem = stepProblem;

  /* ---------- step card ---------- */

  var cardKey = '';

  function renderCard() {
    var card = document.getElementById('stepcard');
    if (!card) return;
    var st = DL.store.state;
    if (DL.readOnly) { card.hidden = true; cardKey = ''; return; }
    card.hidden = false;
    var c = DL.counts();
    var soldFull = st.rows.filter(DL.isSold).length;
    var key = st.step + '|' + st.id + '|' + (st.step === 'setup' ? st.breakType + (st.breakName ? 'n' : 'u') + st.teams.length + st.presetKey + st.history.length
      : [c.sold, soldFull, c.assigned, c.revenue, c.total, DL.canUndo(), DL.canRedo(), DL.store.settings.randomize, DL.showPrice(), DL.showSaleType()].join(','));
    if (key === cardKey) return; // don't rebuild under the host's cursor
    cardKey = key;
    card.textContent = '';
    card.className = 'step-' + st.step;
    if (st.step === 'setup') buildSetup(card, st);
    else if (st.step === 'selling') buildSelling(card, st, c, soldFull);
    else if (st.step === 'teams') buildTeams(card, st, c);
    else buildWrap(card, st, c);
  }

  // Same top for every step: its number and name ("2. Selling"), one line on what
  // to do, and (where it applies) a progress bar.
  function cardHead(card, step, text, done, total, progressLabel) {
    // The steps themselves are the card's header: click one to go there.
    var steps = el('div', 'sc-steps');
    steps.setAttribute('role', 'group');
    steps.setAttribute('aria-label', 'Break step');
    var all = DL.steps(); // 4 for Draft Order, 3 for Random Team
    all.forEach(function (k, i) {
      var b = btn((i + 1) + '. ' + DL.STEP_LABELS[k], 'sc-step' + (k === step ? ' on' : ''), function () {
        if (DL.requestStep(k) && k === 'teams') DL.startAssigning();
      });
      var why = i > all.indexOf(step) ? stepProblem(k) : '';
      if (k !== step && DL.needsName(true)) why = 'name the break first.';
      if (why) { b.classList.add('notready'); b.title = 'Not ready: ' + why; }
      steps.appendChild(b);
    });
    card.appendChild(steps);
    var line = el('div', 'sc-line');
    line.appendChild(el('span', 'sc-text', text));
    if (progressLabel) line.appendChild(el('span', 'sc-count', progressLabel));
    card.appendChild(line);
    if (total) {
      var bar = el('div', 'sc-bar'), fill = el('div', 'sc-bar-fill');
      fill.style.width = Math.round(100 * Math.min(1, done / total)) + '%';
      if (done >= total) bar.classList.add('full');
      bar.appendChild(fill);
      card.appendChild(bar);
    }
  }

  // Undo the last edit (also Ctrl/Cmd+Z); greyed out when there's nothing to undo.
  function undoBtn() {
    var b = btn('Undo', 'sc-undo', function () {
      if (DL.undo()) { DL.render(); DL.toast('Undone'); }
    });
    b.title = 'Undo the last edit (Ctrl/Cmd+Z)';
    b.disabled = !DL.canUndo();
    var r = btn('Redo', 'sc-redo', function () {
      if (DL.redo()) { DL.render(); DL.toast('Redone'); }
    });
    r.title = 'Put back what Undo took away (Ctrl/Cmd+Shift+Z)';
    r.disabled = !DL.canRedo();
    var wrap = el('span', 'sc-undo-group');
    wrap.appendChild(b);
    wrap.appendChild(r);
    return wrap;
  }

  // Random Team: one step covers the sale and its team.
  function buildSellingRandom(card, st, c, soldFull) {
    var left = c.total - soldFull, noTeam = c.total - c.assigned;
    cardHead(card, 'selling',
      left ? (DL.showPrice() || DL.showSaleType() ? 'Add each buyer, Tab to ' +
                [DL.showSaleType() ? 'type' : '', DL.showPrice() ? 'price' : ''].filter(Boolean).join(' and ') + ', then pick their team.'
              : 'Add each buyer, then pick their team.')
           : noTeam ? 'Every spot is sold. ' + noTeam + ' still need' + (noTeam === 1 ? 's' : '') + ' a team.'
                    : 'Every spot is sold and has a team. Next: wrap up.',
      soldFull, c.total, soldFull + ' of ' + c.total + ' sold' + (DL.showPrice() ? ' · ' + DL.formatPrice(c.revenue) : ''));
    var row = el('div', 'sc-actions');
    if (left) row.appendChild(btn('Next spot', 'primary', function () { DL.editor.startAtNextOpen(); }));
    row.appendChild(btn('Go to Wrap up', left || noTeam ? null : 'primary', function () { DL.requestStep('wrap'); }));
    row.appendChild(undoBtn());
    card.appendChild(row);
  }

  function buildSelling(card, st, c, soldFull) {
    if (DL.isRandom()) return buildSellingRandom(card, st, c, soldFull);
    var left = c.total - soldFull;
    cardHead(card, 'selling',
      left ? 'Add each buyer, then press Tab to move to type and price.'
           : 'Every spot is sold. Next: give each spot a team.',
      soldFull, c.total, soldFull + ' of ' + c.total + ' sold · ' + DL.formatPrice(c.revenue));
    var row = el('div', 'sc-actions');
    if (left) row.appendChild(btn('Next spot', 'primary', function () { DL.editor.startAtNextOpen(); }));
    row.appendChild(btn('Go to Teams', left ? null : 'primary', function () {
      if (DL.requestStep('teams')) DL.startAssigning();
    }));
    row.appendChild(undoBtn());
    card.appendChild(row);
  }

  function buildTeams(card, st, c) {
    var left = c.total - c.assigned;
    cardHead(card, 'teams',
      left ? 'Give each spot a team: click its Team cell to pick one' +
               (DL.store.settings.randomize ? ', or choose Spin for a reveal on stream.' : '.')
           : 'Every spot has a team. Change any that need it, then go to Wrap up.',
      c.assigned, c.total, c.assigned + ' of ' + c.total + ' teams');
    var row = el('div', 'sc-actions');
    if (left) {
      row.appendChild(btn('Next team', 'primary', function () { DL.editor.startAtNextOpen(); }));
      if (DL.store.settings.randomize) row.appendChild(btn('Randomize the rest', null, function () {
        if (!window.confirm('Randomly assign teams to the ' + left + ' spot' + (left === 1 ? '' : 's') + ' without one?\n\nUndo (Ctrl/Cmd+Z) puts them back.')) return;
        DL.shuffleTeams();
        DL.render();
      }));
    }
    row.appendChild(btn('Go to Wrap up', left ? null : 'primary', function () { DL.requestStep('wrap'); }));
    row.appendChild(undoBtn());
    card.appendChild(row);
  }

  function field(label, control) {
    var f = el('label', 'sc-field');
    f.appendChild(el('span', 'sc-label', label));
    f.appendChild(control);
    return f;
  }

  function buildSetup(card, st) {
    cardHead(card, 'setup', 'Choose the break type, name it and pick the team list. Then start selling.');

    // Break type first: it decides how the rest of the break runs.
    var type = el('select');
    Object.keys(DL.BREAK_TYPES).forEach(function (k) {
      var o = el('option', null, DL.BREAK_TYPES[k]);
      o.value = k;
      type.appendChild(o);
    });
    type.value = st.breakType;
    type.addEventListener('change', function () { DL.setBreakType(type.value); DL.render(); });
    card.appendChild(field('Break type', type));
    card.appendChild(el('div', 'sc-note', st.breakType === 'random'
      ? 'Each buyer gets their team right after buying. Steps: Setup, Selling, Wrap up.'
      : 'Sell every spot first, then give out teams in draft order.'));


    var name = el('input');
    name.type = 'text';
    name.maxLength = 80;
    name.id = 'setup-name';
    name.placeholder = 'Type a name, e.g. Break #465 4X Hobby';
    name.value = st.breakName || '';
    var warn = el('div', 'sc-warn');
    function check() {
      var v = name.value.trim(), msg = '';
      if (!v) msg = 'Give the break a name.';
      else if (DL.breakNameTaken(v)) msg = 'Another break already has this name.';
      warn.textContent = msg;
      warn.hidden = !msg;
      name.classList.toggle('bad', !!msg);
      return !msg;
    }
    name.addEventListener('input', check);
    name.addEventListener('change', function () { if (check()) { DL.setBreakName(name.value); DL.render(); } });
    name.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    card.appendChild(field('Break name', name));
    card.appendChild(warn);
    if (st.history.length) {
      card.appendChild(el('div', 'sc-note', 'Suggested from your last break. Change it if it isn\'t right.'));
    }
    // No red warning on a brand new, still unnamed break.
    if (name.value) check(); else warn.hidden = true;
    // Brand new break: put the cursor in the name field (unless the host is
    // busy somewhere else, like Settings).
    if (!name.value && !document.body.classList.contains('panel-open')) {
      setTimeout(function () {
        var a = document.activeElement;
        if (!a || a === document.body) name.focus();
      }, 0);
    }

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
    card.appendChild(el('div', 'sc-note', st.teams.length + ' spots. Edit the list in Settings > This break.'));

    var row = el('div', 'sc-actions');
    row.appendChild(btn('Start selling', 'primary', function () {
      if (!check()) { name.focus(); return; }
      DL.setBreakName(name.value);
      DL.setStep('selling');
      DL.render();
      DL.editor.startAtNextOpen();
    }));
    card.appendChild(row);
  }

  function buildWrap(card, st, c) {
    cardHead(card, 'wrap', 'Print the packing list, then finish to start the next break.');

    // (Exports live in Settings > This break.)
    var row2 = el('div', 'sc-actions');
    row2.appendChild(btn('Packing list', 'primary', function () { packing(); }));
    row2.appendChild(btn('Finish & start new break', null, finishAndNew));
    card.appendChild(row2);
  }

  /* ---------- breaks list (Settings) ---------- */

  var listEl = null;

  function buildList(box) {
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
      if (i > 0) {
        var del = btn('Delete', 'btn-mini danger', function () {
          if (!window.confirm('Delete "' + m.name + '" for good?\n\nIts sales, teams and packing list are erased. This cannot be undone.')) return;
          DL.deleteBreak(m.id).then(function () {
            refreshList();
            DL.render();
            DL.toast('Deleted ' + m.name);
          }, fail);
        });
        acts.appendChild(del);
      }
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

  // One compact table, a line per spot, so a 32-spot break fits one page.
  //  - team:  in team-list order (matches how the cards are sorted)
  //  - buyer: A-Z by buyer, name shown once, a rule between buyers
  function renderPacking() {
    var root = document.getElementById('packing'), st = pk.st;
    root.textContent = '';
    var rows = packedRows(st);
    var head = el('div', 'pk-head');
    head.appendChild(el('h1', null, st.breakName || 'Break'));
    // Just when it was printed.
    var now = new Date();
    head.appendChild(el('span', 'pk-sub', now.toLocaleDateString() + ' · ' +
      now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    root.appendChild(head);

    var bar = el('div', 'pk-controls');
    bar.appendChild(el('span', 'pk-ctl-label', 'Sort by'));
    [['buyer', 'Buyer'], ['team', 'Team']].forEach(function (g) {
      bar.appendChild(btn(g[1], pk.group === g[0] ? 'on' : null, function () { pk.group = g[0]; renderPacking(); }));
    });
    var lab = el('label', 'pk-check');
    var cb = el('input');
    cb.type = 'checkbox';
    cb.checked = pk.prices;
    cb.addEventListener('change', function () { pk.prices = cb.checked; renderPacking(); });
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' Prices'));
    bar.appendChild(lab);
    bar.appendChild(btn('Print', 'primary', function () { window.print(); }));
    root.appendChild(bar);

    var byBuyer = pk.group === 'buyer';
    var sorted = rows.slice();
    if (byBuyer) {
      sorted.sort(function (a, b) {
        return (a.r.buyer || '').toLowerCase().localeCompare((b.r.buyer || '').toLowerCase()) || a.pick - b.pick;
      });
    } else {
      var pos = {};
      st.teams.forEach(function (t, i) { pos[t.toLowerCase()] = i; });
      sorted.sort(function (a, b) {
        var pa = pos[(a.r.team || '').toLowerCase()], pb = pos[(b.r.team || '').toLowerCase()];
        return (pa == null ? 1e9 : pa) - (pb == null ? 1e9 : pb) || a.pick - b.pick;
      });
    }

    var t = el('table', 'pk-table'), hr = el('tr');
    var heads = byBuyer ? ['', 'Buyer', 'Team', 'Pick'] : ['', 'Team', 'Buyer', 'Pick'];
    var classes = ['box', 'main', 'second', 'num pick'];
    if (pk.prices) { heads.push('Price'); classes.push('num price'); }
    heads.forEach(function (h, i) { hr.appendChild(el('th', classes[i], h)); });
    t.appendChild(hr);
    // How many spots each buyer has (the number of items to pack for them).
    var spots = {};
    sorted.forEach(function (x) {
      var k = (x.r.buyer || '(no name)').toLowerCase();
      spots[k] = (spots[k] || 0) + 1;
    });
    var prev = null;
    sorted.forEach(function (x) {
      var buyer = x.r.buyer || '(no name)', team = x.r.team || '(no team)';
      var same = byBuyer && prev === buyer.toLowerCase();
      var tr = el('tr', byBuyer && !same && prev !== null ? 'pk-newgroup' : null);
      td(tr, '', 'box');
      // Buyer view: a buyer with several spots is named once.
      td(tr, byBuyer ? (same ? '' : buyer) : team, 'main');
      if (byBuyer && !same) {
        var n = spots[buyer.toLowerCase()];
        tr.lastChild.appendChild(el('span', 'pk-count', n + (n === 1 ? ' spot' : ' spots')));
      }
      td(tr, byBuyer ? team : buyer, 'second');
      td(tr, String(x.pick), 'num pick');
      if (pk.prices) td(tr, money(x.r.price), 'num price');
      t.appendChild(tr);
      prev = buyer.toLowerCase();
    });
    root.appendChild(t);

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
