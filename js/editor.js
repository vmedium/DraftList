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
    if (s.showSaleType) f.push('saleType');
    if (s.showPrice) f.push('price');
    if (DL.teamColumnVisible()) f.push('team');
    return f;
  }

  function enterFields() {
    var s = DL.store.settings;
    if (DL.store.state.phase === 'assigning' && DL.teamColumnVisible()) return ['team'];
    return s.showPrice ? ['buyer', 'price'] : ['buyer'];
  }

  function addOpt(sel, value, label) {
    var o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    sel.appendChild(o);
  }

  function begin(row, field, opts) {
    opts = opts || {};
    if (cur) commit();
    var data = DL.store.state.rows[row];
    if (!data) return false;
    var cell = cellEl(row, field);
    if (!cell) return false;

    var input;
    if (field === 'saleType') {
      input = document.createElement('select');
      var types = DL.store.settings.saleTypes.slice();
      if (data.saleType && types.indexOf(data.saleType) < 0) types.unshift(data.saleType);
      addOpt(input, '', DL.STANDARD_LABEL);
      types.forEach(function (t) { addOpt(input, t, t); });
      input.value = data.saleType;
    } else if (field === 'team') {
      // Dropdown of the teams not yet taken by another spot (plus this row's
      // current team, so it can be kept or swapped).
      input = document.createElement('select');
      var st = DL.store.state, used = {};
      st.rows.forEach(function (r, i) { if (r.team && i !== row) used[r.team.toLowerCase()] = 1; });
      var free = st.teams.filter(function (t) { return !used[t.toLowerCase()]; });
      if (data.team && free.indexOf(data.team) < 0) free.unshift(data.team);
      addOpt(input, '', free.length ? '— Pick a team (' + (free.length - (data.team ? 1 : 0)) + ' left) —' : '— No teams left —');
      // Reveal on stream: the kind follows the row's sale type.
      if (free.length && !data.team) addOpt(input, SPIN, '↻ ' + DL.spinLabel(DL.spinKind(data.saleType)) + '…');
      free.forEach(function (t) { addOpt(input, t, t); });
      input.value = data.team || '';
    } else {
      input = document.createElement('input');
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      if (field === 'price') {
        input.inputMode = 'decimal';
        input.value = data.price == null ? '' : String(data.price);
      } else {
        input.value = data[field] || '';
        input.maxLength = 60;
      }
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
    if (input.tagName === 'SELECT') {
      input.addEventListener('change', onSelectChange);
      // Only a mouse/picker choice commits + advances on 'change'. Keyboard
      // type-ahead / arrows on a closed select also fire 'change', so those
      // just change the value; Enter / Tab / blur commit it.
      cur.picked = !!opts.openPicker;
      input.addEventListener('pointerdown', function () { if (cur) cur.picked = true; });
    }

    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    if (input.tagName !== 'SELECT') input.select();
    if (input.tagName === 'SELECT' && opts.openPicker && typeof input.showPicker === 'function') {
      try { input.showPicker(); } catch (e) { /* needs user activation; the dropdown still works */ }
    }
    return true;
  }

  function finish() {
    document.body.classList.remove('is-editing');
    DL.render(); // replaces the input with plain text
  }

  var spunJustNow = false;

  function startSpinFrom(c) {
    var err = DL.startSpin(c.row);
    if (err) DL.toast(err);
    spunJustNow = true; // stop Enter/Tab from moving on to another cell
    DL.render();        // show the reveal right away
  }

  function commit() {
    if (!cur) return;
    var c = cur;
    cur = null; // clear first so the blur fired by re-rendering is ignored
    var val = c.input.value;
    if (c.field === 'team' && val === SPIN) { finish(); startSpinFrom(c); return; }
    if (c.field === 'price' && typeof DL.parsePrice(val) === 'number' && isNaN(DL.parsePrice(val))) {
      DL.toast('Price not understood: "' + val.slice(0, 20) + '" (kept old value)');
    } else {
      DL.setField(c.row, c.field, val);
    }
    finish();
  }

  function cancel() {
    if (!cur) return;
    cur = null;
    finish();
  }

  // Find the next cell from `from` in direction `dir` (+1/-1) for a nav mode.
  // Walks rows in on-screen (sorted) order, computed after the commit, so a
  // row that just moved because of its new price is handled correctly.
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
    commit();
    if (spunJustNow) { spunJustNow = false; return; }
    // Filling + Enter on the last field of a sale (price): the row may have
    // jumped to its sorted spot, so go to the next open spot instead.
    if (mode === 'enter' && dir > 0 && filling && from.field === lastEnterField) {
      var open = firstOpenRow();
      if (open >= 0) { begin(open, 'buyer'); return; }
    }
    var next = findNext(from, dir, mode);
    if (next) begin(next.row, next.field);
  }

  function onKey(e) {
    e.stopPropagation(); // keep global shortcuts out of the way while typing
    var isSelect = cur && cur.input.tagName === 'SELECT';
    if (isSelect && e.key !== 'Enter' && e.key !== 'Tab') cur.picked = false;
    switch (e.key) {
      case 'Enter':
        e.preventDefault();
        move(e.shiftKey ? -1 : 1, 'enter');
        break;
      case 'Tab':
        e.preventDefault();
        move(e.shiftKey ? -1 : 1, 'tab');
        break;
      case 'Escape':
        e.preventDefault();
        cancel();
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        // Selects use arrows themselves; team uses them for autocomplete.
        if (!isSelect && cur && cur.field !== 'team') {
          e.preventDefault();
          move(e.key === 'ArrowUp' ? -1 : 1, 'vertical');
        }
        break;
    }
  }

  function onBlur(e) {
    if (cur && cur.input === e.target) commit();
  }

  function onSelectChange(e) {
    // Picking a sale type commits and moves on to the next cell (usually price).
    // Picking a team in Assigning goes straight down to the next team cell.
    // Only a mouse/picker choice starts a spin here; arrowing past the option
    // must not. (From the keyboard, Enter starts it via commit().)
    if (cur && cur.input === e.target && cur.picked && cur.field === 'team' && cur.input.value === SPIN) {
      var c = cur;
      cur = null;
      finish();
      startSpinFrom(c);
      return;
    }
    if (cur && cur.input === e.target && cur.picked) {
      var assigning = cur.field === 'team' && DL.store.state.phase === 'assigning';
      move(1, assigning ? 'enter' : 'tab');
    }
  }

  // Event delegation on the list. mousedown (not click) so we can stop the
  // browser from moving focus, commit the current cell ourselves, then open
  // the clicked one, even though committing re-renders the list.
  function onListMouseDown(e) {
    if (e.button !== 0) return;
    var cell = e.target.closest ? e.target.closest('.c[data-field]') : null;
    if (!cell) return;
    if (cur && cur.cell === cell) return; // clicks inside the active editor behave normally
    var rowEl = cell.closest('.row');
    if (!rowEl) return;
    e.preventDefault();
    begin(Number(rowEl.getAttribute('data-row')), cell.getAttribute('data-field'), { openPicker: true });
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
