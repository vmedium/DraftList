/*
 * editor.js: inline editing directly in the list.
 *
 * Click a cell -> it becomes an <input> (or <select> for sale type) with focus.
 * Enter / Tab / blur commit, Escape reverts. After committing the list is
 * re-rendered, so no input-box styling lingers on stream.
 *
 * Navigation:
 *  - Tab / Shift+Tab: every editable cell in order.
 *  - Enter / Shift+Enter: "logical" cells only. Filling: buyer -> price -> next
 *    row's buyer (sale type is auto-filled with the default). Assigning: team
 *    column straight down.
 *  - ArrowUp / ArrowDown in buyer or price: same column, previous/next row.
 */
(function () {
  'use strict';

  var DL = window.DL;
  var cur = null; // { row, field, cell, input }
  var SPIN = '__spin__'; // team dropdown value that starts a reveal

  function listEl() { return document.getElementById('list'); }

  function cellEl(row, field) {
    var r = listEl().querySelector('.row[data-row="' + Number(row) + '"]');
    return r ? r.querySelector('.c[data-field="' + field + '"]') : null;
  }

  function navFields() {
    var s = DL.store.settings, f = ['buyer'];
    if (DL.showSaleType()) f.push('saleType');
    if (DL.showPrice()) f.push('price');
    if (DL.teamColumnVisible()) f.push('team');
    return f;
  }

  function enterFields() {
    var s = DL.store.settings;
    if (DL.store.state.phase === 'assigning' && DL.teamColumnVisible()) return ['team'];
    var f = DL.showPrice() ? ['buyer', 'price'] : ['buyer'];
    // Random Team: the team is picked right after the price.
    if (DL.isRandom() && DL.teamColumnVisible()) f.push('team');
    return f;
  }

  function begin(row, field, opts) {
    opts = opts || {};
    if (DL.needsName && DL.needsName()) return false; // name the break before logging sales
    if (DL.store.state.step === 'setup') { DL.toast('Press Start selling to unlock the list', 2500); return false; }
    if (cur) commit();
    var data = DL.store.state.rows[row];
    if (!data) return false;
    var cell = cellEl(row, field);
    if (!cell) return false;

    var input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    var items = null; // menu fields: [{ value, label, cls }]

    if (field === 'saleType') {
      var types = DL.store.settings.saleTypes.slice();
      if (data.saleType && types.indexOf(data.saleType) < 0) types.unshift(data.saleType);
      items = [{ value: '', label: DL.STANDARD_LABEL, cls: 'mi-standard' }].concat(types.map(function (t) {
        return { value: t, label: t, cls: 'mi-kind-' + DL.spinKind(t) };
      }));
      input.placeholder = 'Sale type';
    } else if (field === 'team') {
      // Teams not yet taken by another spot (plus this row's own team, so it
      // can be kept or swapped). Typing filters the list.
      var st = DL.store.state, used = {};
      st.rows.forEach(function (r, i) { if (r.team && i !== row) used[r.team.toLowerCase()] = 1; });
      var free = st.teams.filter(function (t) { return !used[t.toLowerCase()]; });
      if (data.team && free.indexOf(data.team) < 0) free.unshift(data.team);
      var left = free.length - (data.team ? 1 : 0);
      items = [];
      // Reveal on stream: the kind follows the row's sale type.
      if (DL.store.settings.randomize && free.length && !data.team) items.push({ value: SPIN, label: '↻ ' + DL.spinLabel(DL.spinKind(data.saleType)) + '…', cls: 'mi-spin', always: true });
      if (data.team) items.push({ value: '', label: 'No team', cls: 'mi-none', always: true });
      free.forEach(function (t) { items.push({ value: t, label: t, logo: DL.teamLogo(t) }); });
      input.placeholder = left ? 'Pick a team · ' + left + ' left · type to filter' : 'No teams left';
    } else if (field === 'price') {
      input.inputMode = 'decimal';
      input.value = data.price == null ? '' : String(data.price);
    } else {
      input.value = data[field] || '';
      input.maxLength = 60;
      if (field === 'buyer') autocompleteBuyer(input, row);
    }
    input.className = 'cell-input';
    input.setAttribute('aria-label', field + ' for spot ' + (row + 1));

    cell.textContent = '';
    cell.classList.remove('empty');
    cell.classList.add('editing');
    cell.appendChild(input);
    cur = { row: row, field: field, cell: cell, input: input };
    document.body.classList.add('is-editing');

    input.addEventListener('keydown', onKey);
    input.addEventListener('blur', onBlur);
    if (items) openMenu(items, field === 'team' ? data.team : data.saleType);

    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    if (!items) input.select();
    return true;
  }

  /* ---------- dropdown menu (team, sale type) ----------
   * Our own list instead of a native <select>: styled like the dock, no
   * checkmark gutter, and the team list filters as you type. */

  // Typing the start of a buyer already in this break fills in the rest,
  // selected, so Enter keeps it and more typing (or Backspace) replaces it.
  // Only when exactly one name matches, so it never guesses between two.
  function autocompleteBuyer(input, row) {
    var names = DL.buyerNames(row);
    if (!names.length) return;
    input.addEventListener('input', function (e) {
      if (!e.inputType || e.inputType.indexOf('insert') !== 0) return; // not while deleting
      var typed = input.value;
      if (!typed || input.selectionStart !== typed.length) return;
      var q = typed.toLowerCase();
      var hits = names.filter(function (n) { return n.length > q.length && n.toLowerCase().indexOf(q) === 0; });
      if (hits.length !== 1) return;
      input.value = hits[0];
      input.setSelectionRange(typed.length, hits[0].length);
    });
  }

  function openMenu(items, currentValue) {
    var menu = document.createElement('div');
    menu.className = 'dl-menu';
    menu.setAttribute('role', 'listbox');
    document.body.appendChild(menu);
    cur.menu = { el: menu, items: items, shown: [], hi: 0, current: currentValue || '' };
    // Picking with the mouse: mousedown so the input never loses focus.
    menu.addEventListener('mousedown', function (e) {
      e.preventDefault();
      var it = e.target.closest ? e.target.closest('.mi') : null;
      if (it && cur && cur.menu) pickItem(cur.menu.shown[Number(it.getAttribute('data-i'))]);
    });
    cur.input.addEventListener('input', function () { if (cur && cur.menu) renderMenu(); });
    renderMenu(true);
    placeMenu();
  }

  function renderMenu(first) {
    var m = cur.menu, q = cur.input.value.trim().toLowerCase();
    m.shown = m.items.filter(function (it) {
      return !q ? true : !it.always && it.label.toLowerCase().indexOf(q) >= 0;
    });
    if (first) {
      var ci = -1;
      m.shown.forEach(function (it, i) { if (it.value === m.current && ci < 0 && !it.always) ci = i; });
      m.hi = ci >= 0 ? ci : 0;
    } else {
      m.hi = 0;
    }
    m.el.textContent = '';
    if (!m.shown.length) {
      m.el.appendChild(DL.el('div', 'mi-empty', 'No match'));
      return;
    }
    m.shown.forEach(function (it, i) {
      var d = DL.el('div', 'mi' + (it.cls ? ' ' + it.cls : '') + (i === m.hi ? ' hi' : '') +
        (!it.always && it.value === m.current ? ' current' : ''));
      if (it.logo) {
        var img = document.createElement('img');
        img.className = 'mi-logo';
        img.alt = '';
        img.src = it.logo;
        img.onerror = function () { this.style.visibility = 'hidden'; }; // offline: keep alignment
        d.appendChild(img);
      }
      d.appendChild(DL.el('span', 'mi-label', it.label));
      d.setAttribute('data-i', String(i));
      d.setAttribute('role', 'option');
      m.el.appendChild(d);
    });
  }

  function moveHi(d) {
    var m = cur.menu;
    if (!m.shown.length) return;
    m.hi = (m.hi + d + m.shown.length) % m.shown.length;
    var kids = m.el.querySelectorAll('.mi');
    for (var k = 0; k < kids.length; k++) kids[k].classList.toggle('hi', k === m.hi);
    if (kids[m.hi]) kids[m.hi].scrollIntoView({ block: 'nearest' });
  }

  // Under the cell (or above it near the bottom), at least as wide as the cell.
  function placeMenu() {
    if (!cur || !cur.menu) return;
    var r = cur.cell.getBoundingClientRect(), el = cur.menu.el;
    var w = Math.max(r.width, 220);
    var left = Math.min(r.left, window.innerWidth - w - 8);
    el.style.width = w + 'px';
    el.style.left = Math.max(8, left) + 'px';
    var below = window.innerHeight - r.bottom - 8, above = r.top - 8;
    var h = Math.min(320, Math.max(below, above));
    el.style.maxHeight = h + 'px';
    if (below >= Math.min(200, el.scrollHeight) || below >= above) {
      el.style.top = (r.bottom + 4) + 'px';
      el.style.bottom = '';
    } else {
      el.style.top = '';
      el.style.bottom = (window.innerHeight - r.top + 4) + 'px';
    }
  }
  window.addEventListener('scroll', placeMenu, true);
  window.addEventListener('resize', placeMenu);

  function closeMenu(c) {
    if (c && c.menu && c.menu.el.parentNode) c.menu.el.parentNode.removeChild(c.menu.el);
  }

  // A choice was made: save it and move on like Enter would.
  function pickItem(it) {
    if (!cur || !it) return;
    cur.pickValue = it.value;
    var assigning = cur.field === 'team' && (DL.store.state.phase === 'assigning' || DL.isRandom());
    move(1, assigning ? 'enter' : 'tab');
  }

  function finish() {
    document.body.classList.remove('is-editing');
    DL.render(); // replaces the input with plain text
  }

  var spunJustNow = false;
  var justFlipped = false; // the last commit sold the final spot

  function startSpinFrom(c) {
    var err = DL.startSpin(c.row);
    if (err) DL.toast(err);
    spunJustNow = true; // stop Enter/Tab from moving on to another cell
    DL.render();        // show the reveal right away
  }

  // True only while move() saves a cell and stays in the same row.
  var keepHold = false;

  function commit() {
    if (!cur) return;
    if (!keepHold) DL.orderHold = null;
    var c = cur;
    cur = null; // clear first so the blur fired by re-rendering is ignored
    closeMenu(c);
    var val = c.input.value;
    if (c.menu) {
      // Menu fields only change when something was picked.
      if (c.pickValue === undefined) { finish(); return; }
      val = c.pickValue;
    }
    if (c.field === 'team' && val === SPIN) { finish(); startSpinFrom(c); return; }
    if (c.field === 'price' && typeof DL.parsePrice(val) === 'number' && isNaN(DL.parsePrice(val))) {
      DL.toast('Price not understood: "' + val.slice(0, 20) + '" (kept old value)');
    } else {
      DL.setField(c.row, c.field, val);
    }
    justFlipped = !!DL.autoFlipped; // however the edit ended (Enter, Tab, click away)
    DL.autoFlipped = false;
    if (justFlipped) DL.toast('All spots sold: now assigning teams', 2500);
    finish();
  }

  function cancel() {
    if (!cur) return;
    DL.orderHold = null;
    var c = cur;
    cur = null;
    closeMenu(c);
    finish();
  }

  // Find the next cell from `from` in direction `dir` (+1/-1) for a nav mode.
  // Walks rows in on-screen (sorted) order.
  function findNext(from, dir, mode) {
    var fields = navFields(), order = DL.visibleRows().order, n = order.length;
    var allow = mode === 'enter' ? enterFields() : mode === 'vertical' ? [from.field] : fields;
    var fi = fields.indexOf(from.field), pos = order.indexOf(from.row);
    if (fi < 0 || pos < 0) return null;
    var idx = pos * fields.length + fi, total = n * fields.length;
    for (idx += dir; idx >= 0 && idx < total; idx += dir) {
      var f = fields[idx % fields.length];
      if (allow.indexOf(f) >= 0) return { row: order[Math.floor(idx / fields.length)], field: f };
    }
    return null;
  }

  function firstOpenRow() {
    var rows = DL.store.state.rows, order = DL.visibleRows().order;
    for (var k = 0; k < order.length; k++) if (!DL.hasSale(rows[order[k]])) return order[k];
    return -1;
  }

  function move(dir, mode) {
    if (!cur) return;
    var from = { row: cur.row, field: cur.field };
    var filling = DL.store.state.phase !== 'assigning' || !DL.teamColumnVisible();
    var lastEnterField = enterFields().slice(-1)[0];
    spunJustNow = false;
    justFlipped = false;
    // Decide where to go BEFORE saving: saving can re-sort the list, and the
    // next cell should be the one that was next when the key was pressed.
    // (If it's in the same row, the cursor follows that row to its new place.)
    var planned = findNext(from, dir, mode);
    // Still in the same row: keep the list in its current order until the
    // cursor leaves the row, so the row doesn't jump away mid-entry.
    var sameRow = !!planned && planned.row === from.row;
    DL.orderHold = sameRow ? DL.displayOrder() : null;
    keepHold = sameRow;
    commit();
    keepHold = false;
    if (spunJustNow || justFlipped) DL.orderHold = null;
    if (spunJustNow) { spunJustNow = false; DL.render(); return; }
    if (justFlipped) {
      // That was the last open spot: we're now assigning teams.
      justFlipped = false;
      if (mode === 'enter' || mode === 'tab') startAtNextOpen();
      return;
    }
    // Teams + Enter: go to the next spot that still needs a team (below
    // first, then from the top). If none is left, stop: no picker opens.
    if (mode === 'enter' && dir > 0 && !filling && from.field === 'team') {
      DL.orderHold = null;
      var rowsT = DL.store.state.rows, ord = DL.visibleRows().order, at = ord.indexOf(from.row);
      for (var k = 1; k <= ord.length; k++) {
        var cand = ord[(at + k) % ord.length];
        if (!rowsT[cand].team) { begin(cand, 'team'); return; }
      }
      return;
    }
    // Filling + Enter on the last field of a sale (price): the row may have
    // jumped to its sorted spot, so go to the next open spot instead.
    if (mode === 'enter' && dir > 0 && filling && from.field === lastEnterField) {
      var open = firstOpenRow();
      if (open >= 0) { begin(open, 'buyer'); return; }
    }
    if (planned && begin(planned.row, planned.field)) return;
    if (DL.orderHold) { DL.orderHold = null; DL.render(); }
    var next = findNext(from, dir, mode);
    if (next) begin(next.row, next.field);
  }

  function onKey(e) {
    e.stopPropagation(); // keep global shortcuts out of the way while typing
    var menu = cur && cur.menu;
    switch (e.key) {
      case 'Enter':
        e.preventDefault();
        if (menu) { if (menu.shown.length) pickItem(menu.shown[menu.hi]); return; }
        move(e.shiftKey ? -1 : 1, 'enter');
        break;
      case 'Tab':
        e.preventDefault();
        if (menu && menu.shown.length && !e.shiftKey) {
          // Tab keeps the highlighted choice (unchanged if you didn't move).
          cur.pickValue = menu.shown[menu.hi].value === SPIN ? undefined : menu.shown[menu.hi].value;
        }
        move(e.shiftKey ? -1 : 1, 'tab');
        break;
      case 'Escape':
        e.preventDefault();
        cancel();
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        e.preventDefault();
        if (menu) { moveHi(e.key === 'ArrowUp' ? -1 : 1); return; }
        move(e.key === 'ArrowUp' ? -1 : 1, 'vertical');
        break;
    }
  }

  function onBlur(e) {
    if (cur && cur.input === e.target) commit();
  }

  // Event delegation on the list. mousedown (not click) so we can stop the
  // browser from moving focus, commit the current cell ourselves, then open
  // the clicked one, even though committing re-renders the list.
  function onListMouseDown(e) {
    if (e.button !== 0) return;
    var x = e.target.closest ? e.target.closest('.row-x') : null;
    if (x) {
      // Clear the spot. Done on mousedown: a re-render would eat the click.
      e.preventDefault();
      if (DL.store.state.step === 'setup') return; // list is locked
      var xr = Number(x.closest('.row').getAttribute('data-row'));
      if (cur) commit();
      if (DL.clearRow(xr)) { DL.render(); DL.toast('Spot cleared. Undo brings it back.', 2500); }
      return;
    }
    var cell = e.target.closest ? e.target.closest('.c[data-field]') : null;
    if (!cell) return;
    if (cur && cur.cell === cell) return; // clicks inside the active editor behave normally
    var rowEl = cell.closest('.row');
    if (!rowEl) return;
    e.preventDefault();
    begin(Number(rowEl.getAttribute('data-row')), cell.getAttribute('data-field'));
  }

  // Start editing at the next open spot (keyboard: Enter or E).
  function startAtNextOpen() {
    var st = DL.store.state, order = DL.visibleRows().order;
    var assigning = st.phase === 'assigning' && DL.teamColumnVisible();
    var field = assigning ? 'team' : 'buyer';
    for (var k = 0; k < order.length; k++) {
      var r = st.rows[order[k]];
      if (assigning ? !r.team : !DL.hasSale(r)) return begin(order[k], field);
    }
    return begin(order[0], field);
  }

  /* ---------- header: title and break name, edited in place ---------- */

  var hdr = null; // { field, span, input }

  function beginHeader(span) {
    if (cur) commit();
    if (hdr) return;
    var field = span.getAttribute('data-hfield');
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'hdr-input';
    input.spellcheck = false;
    input.maxLength = field === 'title' ? 60 : 80;
    input.value = field === 'title' ? DL.store.settings.title : (DL.store.state.breakName || '');
    input.placeholder = field === 'title' ? 'Title' : 'Break #465 4X Hobby';
    input.setAttribute('aria-label', field === 'title' ? 'Title' : 'Break name');
    span.textContent = '';
    span.classList.remove('empty');
    span.classList.add('editing');
    document.getElementById('title-sep').classList.remove('empty');
    span.appendChild(input);
    hdr = { field: field, span: span, input: input };
    document.body.classList.add('is-editing');
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); endHeader(true); }
      else if (e.key === 'Escape') { e.preventDefault(); endHeader(false); }
    });
    input.addEventListener('blur', function () { endHeader(true); });
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    input.select();
  }

  function endHeader(save) {
    if (!hdr) return;
    var h = hdr;
    hdr = null;
    h.span.classList.remove('editing');
    if (save) {
      if (h.field === 'title') {
        DL.store.settings.title = h.input.value.replace(/\s+/g, ' ').trim() || 'Draft Order';
        DL.saveSettings();
      } else {
        DL.setBreakName(h.input.value);
      }
    }
    document.body.classList.remove('is-editing');
    DL.render();
    if (DL.settingsUI) DL.settingsUI.sync();
  }

  function onHeaderMouseDown(e) {
    if (e.button !== 0) return;
    var span = e.target.closest ? e.target.closest('.hdr-edit') : null;
    if (!span || (hdr && hdr.span === span)) return;
    e.preventDefault();
    if (hdr) endHeader(true);
    // render() rebuilt nothing in the header, so the span is still live.
    beginHeader(span);
  }

  DL.editor = {
    begin: begin,
    commit: commit,
    cancel: cancel,
    isEditing: function () { return !!cur || !!hdr; },
    onHeaderMouseDown: onHeaderMouseDown,
    startAtNextOpen: startAtNextOpen,
    onListMouseDown: onListMouseDown
  };
})();
