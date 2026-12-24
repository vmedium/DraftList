/* Draft List - image manager (?view=pictures)
 *
 * Where a host adds every picture Draft List shows: team logos and the
 * cards used by hype. It opens in the normal browser (the Images button
 * beside Settings), because an OBS dock cannot open a file picker or take a
 * dropped file.
 *
 * The plugin ships with no pictures. Here a host can:
 *   - import an asset pack (a .zip someone made with Export), or
 *   - start from scratch: make a logo pack or a card set and add pictures
 *     team by team (click a spot, or drop a picture on it);
 *   - have several card sets and several logo packs, and choose which is
 *     used on stream;
 *   - export everything (every logo pack and card set) as one .zip to
 *     keep or pass on. A pack is all or nothing: there is no exporting
 *     one set on its own.
 *
 * Pictures are scaled down in the page before they are sent, and kept by
 * the plugin (see js/assets.js for the folders), so they never leave this
 * computer unless the host exports them.
 *
 * A pack is a plain zip of those same folders:
 *   logos/<pack>/<team>.png, logos/<pack>/meta.json
 *   sets/<set>/<team>-1.jpg ... -3.jpg, sets/<set>/meta.json
 */
(function () {
  'use strict';
  var DL = window.DL;
  var el = DL.el;
  var A = null;                 // DL.assets
  var CARD_SIDE = 1400;         // plenty for a card shown about 410 px wide
  var LOGO_SIDE = 512;
  var KIND = {
    sets: { one: 'card set', many: 'card sets', tab: 'Hype cards', setting: 'hypeSet' },
    logos: { one: 'logo pack', many: 'logo packs', tab: 'Team logos', setting: 'logoPack' }
  };

  var tab = 'sets';
  var sel = { sets: '', logos: '' }; // the folder being edited in each tab
  var working = '';             // progress line while importing / exporting
  var note = '';                // result of the last import
  var dragging = null;          // a card being dragged to another spot: { set, key, n }

  /* ---------- talking to the plugin ---------- */

  function put(kind, id, file, body, type) {
    return fetch('api/assets/' + kind + '/' + id + '/' + file, { method: 'PUT', headers: { 'Content-Type': type }, body: body })
      .then(function (r) { if (!r.ok) throw new Error('The plugin did not accept ' + file + ' (HTTP ' + r.status + ').'); });
  }
  function del(path) {
    return fetch('api/assets/' + path, { method: 'DELETE' })
      .then(function (r) { if (!r.ok) throw new Error('Could not remove it (HTTP ' + r.status + ').'); });
  }
  function reload() { return A.load().then(draw, draw); }
  function fail(e) { working = ''; window.alert((e && e.message) || String(e)); reload(); }

  /* ---------- pictures ---------- */

  // Open a chosen file as a picture and scale it down. Anything the browser
  // can display works (JPEG, PNG, WebP, AVIF, GIF...): it is simply tried.
  function scaled(file, maxSide, fill) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var g = c.getContext('2d');
        if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('"' + file.name + '" could not be opened as a picture.')); };
      img.src = url;
    });
  }
  function blobOf(canvas, type, q) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('Could not read that picture.')); }, type, q);
    });
  }
  // Cards: JPEG. Logos: PNG, so see-through backgrounds stay see-through.
  function cardBlob(file) { return scaled(file, CARD_SIDE, '#000').then(function (c) { return blobOf(c, 'image/jpeg', 0.92); }); }
  function logoBlob(file) { return scaled(file, LOGO_SIDE, '').then(function (c) { return blobOf(c, 'image/png'); }); }

  var EXTS = ['png', 'jpg', 'jpeg', 'webp'];
  function filesOf(kind, id) { return (A.index()[kind] || {})[id] || {}; }
  // Remove the same picture saved under another file type (or, for card 1,
  // under the plain "<team>.jpg" name), so there is only ever one.
  function clearOthers(kind, id, stem, keep, alsoStem) {
    var have = filesOf(kind, id), jobs = [];
    [stem, alsoStem].forEach(function (s) {
      if (!s) return;
      EXTS.forEach(function (x) {
        var f = s + '.' + x;
        if (have[f] && f !== keep) jobs.push(del(kind + '/' + id + '/' + f));
      });
    });
    return Promise.all(jobs);
  }

  function addCards(setId, key, slot, files) {
    // Several pictures at once fill this spot and the next ones.
    var list = Array.prototype.slice.call(files, 0, 4 - slot), chain = Promise.resolve();
    list.forEach(function (file, i) {
      var n = slot + i, name = key + '-' + n + '.jpg';
      chain = chain.then(function () { return cardBlob(file); })
        .then(function (b) { return put('sets', setId, name, b, 'image/jpeg'); })
        .then(function () { return clearOthers('sets', setId, key + '-' + n, name, n === 1 ? key : ''); });
    });
    return chain.then(reload, fail);
  }
  // Move a card to another spot (the order of the spots is the order the
  // cards take their turn at the front). If that spot has a card, the two
  // change places. The plugin has no "rename", so the pictures are read
  // and saved again under their new names.
  var TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
  function moveCard(setId, key, from, to) {
    var slots = A.slots(setId, key), fa = slots[from], fb = slots[to];
    if (!fa || from === to) return Promise.resolve();
    function read(file) {
      return fetch(A.url('sets', setId, file), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('Could not read ' + file + '.');
        return r.arrayBuffer();
      });
    }
    function ext(file) { return file.split('.').pop(); }
    var na = key + '-' + to + '.' + ext(fa), nb = fb ? key + '-' + from + '.' + ext(fb) : '';
    return Promise.all([read(fa), fb ? read(fb) : null]).then(function (bytes) {
      return put('sets', setId, na, bytes[0], TYPES[ext(fa)]).then(function () {
        return fb ? put('sets', setId, nb, bytes[1], TYPES[ext(fb)]) : null;
      });
    }).then(function () {
      // Take away the old names that were not just written over.
      var jobs = [];
      [fa, fb].forEach(function (old) {
        if (old && old !== na && old !== nb) jobs.push(del('sets/' + setId + '/' + old));
      });
      return Promise.all(jobs);
    }).then(reload, fail);
  }
  function addLogo(packId, key, file) {
    var name = key + '.png';
    return logoBlob(file).then(function (b) { return put('logos', packId, name, b, 'image/png'); })
      .then(function () { return clearOthers('logos', packId, key, name); })
      .then(reload, fail);
  }
  function removeFile(kind, id, file, what) {
    if (!window.confirm('Remove ' + what + '?')) return;
    del(kind + '/' + id + '/' + file).then(reload, fail);
  }

  /* ---------- sets and packs ---------- */

  function ids(kind) { return Object.keys(A.index()[kind] || {}).sort(function (a, b) { return A.name(kind, a).localeCompare(A.name(kind, b)); }); }
  function current(kind) {
    var all = A.index()[kind] || {};
    if (sel[kind] && all[sel[kind]]) return sel[kind];
    return A.active(kind);
  }
  function freeId(kind, name) {
    var base = A.slug(name).slice(0, 50) || (kind === 'sets' ? 'set' : 'pack'), id = base, n = 2;
    while ((A.index()[kind] || {})[id]) id = base + '-' + n++;
    return id;
  }
  function meta(name) { return JSON.stringify({ name: String(name).slice(0, 80) }); }

  function create(kind) {
    var name = window.prompt('Name for the new ' + KIND[kind].one + ':', kind === 'sets' ? '' : 'NFL');
    name = name && name.trim();
    if (!name) return;
    var id = freeId(kind, name);
    put(kind, id, 'meta.json', meta(name), 'application/json').then(function () {
      sel[kind] = id; tab = kind;
      return reload();
    }, fail);
  }
  function rename(kind, id) {
    var name = window.prompt('New name:', A.name(kind, id));
    name = name && name.trim();
    if (!name) return;
    put(kind, id, 'meta.json', meta(name), 'application/json').then(reload, fail);
  }
  function destroy(kind, id) {
    var count = Object.keys(filesOf(kind, id)).filter(function (f) { return f !== 'meta.json'; }).length;
    if (!window.confirm('Delete the ' + KIND[kind].one + ' "' + A.name(kind, id) + '" and its ' + count + ' picture' + (count === 1 ? '' : 's') +
      '?\n\nThis cannot be undone. Use Export asset pack first if you may want it back.')) return;
    del(kind + '/' + id).then(function () {
      var s = DL.store.settings;
      if (s[KIND[kind].setting] === id) { s[KIND[kind].setting] = ''; DL.saveSettings(); }
      sel[kind] = '';
      return reload();
    }, fail);
  }
  // Until the host chooses, the first set / pack there is gets used. Write
  // that choice down as soon as there is one, so adding another later (one
  // that happens to sort first) never changes what is on stream.
  function pin() {
    var s = DL.store.settings, changed = false;
    ['sets', 'logos'].forEach(function (k) {
      var all = A.index()[k] || {}, key = KIND[k].setting;
      if (s[key] && all[s[key]]) return;
      var a = A.active(k);
      if (a && s[key] !== a) { s[key] = a; changed = true; }
    });
    if (changed) DL.saveSettings();
  }
  function use(kind, id) {
    DL.store.settings[KIND[kind].setting] = id;
    DL.saveSettings();
    draw();
  }

  /* ---------- export ---------- */

  function download(blob, filename) {
    var a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
  }
  // folders: [[kind, id], ...]
  function exportZip(folders, filename) {
    var todo = [];
    folders.forEach(function (f) {
      Object.keys(filesOf(f[0], f[1])).sort().forEach(function (file) { todo.push([f[0], f[1], file]); });
    });
    if (!todo.length) { window.alert('There is nothing in it to export yet.'); return; }
    var out = [], i = 0;
    function next() {
      if (i >= todo.length) {
        working = '';
        download(DL.zip.make(out), filename + '.zip');
        draw();
        return;
      }
      var t = todo[i++];
      working = 'Exporting ' + i + ' of ' + todo.length + '…';
      progress();
      return fetch(A.url(t[0], t[1], t[2]), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('Could not read ' + t[2] + '.'); return r.arrayBuffer(); })
        .then(function (b) { out.push({ name: t[0] + '/' + t[1] + '/' + t[2], bytes: new Uint8Array(b) }); })
        .then(next);
    }
    Promise.resolve().then(next).catch(fail);
  }
  function exportAll() {
    var all = [];
    ['logos', 'sets'].forEach(function (k) { ids(k).forEach(function (id) { all.push([k, id]); }); });
    exportZip(all, 'Draft List asset pack');
  }

  /* ---------- import ---------- */

  function kindOfBytes(b) {
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return '';
  }
  // Work out where each file in a pack goes. The folders may sit inside one
  // outer folder (zipping a folder in Finder does that); extra files that
  // zip tools add are ignored.
  function plan(entries) {
    var jobs = [], skipped = 0;
    entries.forEach(function (e) {
      if (/(^|\/)__MACOSX\//.test(e.name) || /(^|\/)\.[^\/]*$/.test(e.name)) return;
      var m = /(?:^|\/)(logos|sets)\/([^\/]+)\/([^\/]+)$/.exec(e.name);
      var fm = m && /^(.+)\.([A-Za-z0-9]+)$/.exec(m[3]);
      if (!fm) { skipped++; return; }
      var id = A.slug(m[2]).slice(0, 60), stem = A.slug(fm[1]), ext = fm[2].toLowerCase();
      if (!id || !stem) { skipped++; return; }
      if (ext === 'json') {
        if (stem !== 'meta') { skipped++; return; }
        var name = '';
        try { name = JSON.parse(new TextDecoder().decode(e.bytes)).name; } catch (err) { /* no name */ }
        if (!name) { skipped++; return; }
        jobs.push({ kind: m[1], id: id, file: 'meta.json', body: meta(name), type: 'application/json' });
        return;
      }
      var type = kindOfBytes(e.bytes);
      if (EXTS.indexOf(ext) < 0 || !type) { skipped++; return; }
      jobs.push({ kind: m[1], id: id, file: stem + '.' + ext, body: e.bytes, type: type });
    });
    return { jobs: jobs, skipped: skipped };
  }
  function importZip(file) {
    if (!file) return;
    working = 'Opening ' + file.name + '…';
    note = '';
    progress();
    file.arrayBuffer().then(DL.zip.read).then(function (entries) {
      var p = plan(entries), jobs = p.jobs;
      if (!jobs.length) throw new Error('"' + file.name + '" is not a Draft List asset pack. A pack is a zip holding "logos" and "sets" folders, made with Export here.');
      var i = 0, folders = {}, pictures = 0;
      function next() {
        if (i >= jobs.length) return null;
        var j = jobs[i++];
        working = 'Importing ' + i + ' of ' + jobs.length + '…';
        progress();
        folders[j.kind + '/' + j.id] = j.kind;
        if (j.file !== 'meta.json') pictures++;
        return put(j.kind, j.id, j.file, j.body, j.type).then(next);
      }
      return Promise.resolve(next()).then(function () {
        var sets = 0, packs = 0;
        Object.keys(folders).forEach(function (k) { if (folders[k] === 'sets') sets++; else packs++; });
        var parts = [];
        if (packs) parts.push(packs + ' logo pack' + (packs === 1 ? '' : 's'));
        if (sets) parts.push(sets + ' card set' + (sets === 1 ? '' : 's'));
        note = 'Imported ' + pictures + ' picture' + (pictures === 1 ? '' : 's') + ' in ' + parts.join(' and ') + '.' +
          (p.skipped ? ' ' + p.skipped + ' other file' + (p.skipped === 1 ? ' was' : 's were') + ' left out.' : '') +
          ' OBS picks them up within a few seconds.';
        working = '';
        // Show what just arrived.
        var first = Object.keys(folders).sort().reverse()[0].split('/');
        tab = first[0]; sel[tab] = first[1];
        return reload();
      });
    }).catch(fail);
  }

  /* ---------- drawing ---------- */

  function button(label, cls, fn, title) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', fn);
    return b;
  }
  function picker(accept, multiple, onFiles) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = !!multiple;
    input.hidden = true;
    input.addEventListener('change', function () {
      if (input.files && input.files.length) onFiles(input.files);
      input.value = '';
    });
    return input;
  }
  function isZip(file) { return !!file && (/\.zip$/i.test(file.name) || /zip/.test(file.type)); }
  // Let a box take dropped pictures. (A dropped .zip is left for the page,
  // which imports it.)
  function droppable(node, onFiles) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      node.addEventListener(ev, function (e) { e.preventDefault(); node.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      node.addEventListener(ev, function () { node.classList.remove('over'); });
    });
    node.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length || isZip(files[0])) return;
      e.preventDefault();
      e.stopPropagation();
      onFiles(files);
    });
  }
  function teams() {
    var t = DL.store.state.teams || [];
    if (t.length) return t;
    var p = window.DRAFT_PRESETS || {}, k = Object.keys(p)[0];
    return (k && p[k].teams) || [];
  }
  function progress() {
    var p = document.querySelector('.im-working');
    if (p) { p.textContent = working; p.hidden = !working; }
  }

  // The row above a grid: which set / pack, and what can be done with it.
  function folderBar(kind) {
    var bar = el('div', 'im-bar'), all = ids(kind), id = current(kind), k = KIND[kind];
    if (all.length) {
      var pick = document.createElement('select');
      pick.className = 'im-pick';
      all.forEach(function (x) {
        var o = document.createElement('option');
        o.value = x; o.textContent = A.name(kind, x);
        if (x === id) o.selected = true;
        pick.appendChild(o);
      });
      pick.addEventListener('change', function () { sel[kind] = pick.value; draw(); });
      bar.appendChild(pick);
      if (A.active(kind) === id) bar.appendChild(el('span', 'im-live', 'Used on stream'));
      else bar.appendChild(button('Use on stream', 'primary', function () { use(kind, id); }, 'Show this ' + k.one + ' in OBS'));
      bar.appendChild(el('span', 'im-gap'));
      bar.appendChild(button('Rename', '', function () { rename(kind, id); }));
      bar.appendChild(button('Delete', 'danger', function () { destroy(kind, id); }));
    } else {
      bar.appendChild(el('span', 'im-none', 'No ' + k.many + ' yet.'));
      bar.appendChild(el('span', 'im-gap'));
    }
    bar.appendChild(button('New ' + k.one, '', function () { create(kind); }));
    return bar;
  }

  function nameRow(label, logoSrc) {
    var name = el('div', 'pp-name');
    if (logoSrc) {
      var lg = document.createElement('img');
      lg.alt = ''; lg.src = logoSrc;
      name.appendChild(lg);
    }
    name.appendChild(el('span', null, label));
    return name;
  }

  // One team's cards: three spots.
  function cardTile(setId, key, label, logoSrc) {
    var t = el('div', 'pp-tile im-cards'), slots = A.slots(setId, key);
    t.appendChild(nameRow(label, logoSrc));
    var row = el('div', 'im-slots');
    [1, 2, 3].forEach(function (n) {
      var file = slots[n], spot = el('div', 'im-slot' + (file ? ' has' : ''));
      var input = picker('image/*', true, function (files) { t.classList.add('busy'); addCards(setId, key, n, files); });
      spot.appendChild(input);
      if (file) {
        var im = document.createElement('img');
        im.alt = label + ' card ' + n;
        im.loading = 'lazy';
        im.src = A.url('sets', setId, file);
        spot.appendChild(im);
        var x = el('button', 'im-x', '×');
        x.type = 'button';
        x.title = 'Remove this card';
        x.addEventListener('click', function (e) { e.stopPropagation(); removeFile('sets', setId, file, 'card ' + n + ' for ' + label); });
        spot.appendChild(x);
        spot.title = 'Drag to another spot to change the order. Click to replace, or drop a picture here.';
        // Drag a card to another of this team's spots to reorder.
        spot.draggable = true;
        spot.addEventListener('dragstart', function (e) {
          dragging = { set: setId, key: key, n: n };
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', label + ' card ' + n); } catch (err) { /* not needed */ }
          t.classList.add('sorting');
        });
        spot.addEventListener('dragend', function () { dragging = null; t.classList.remove('sorting'); });
        // And arrows, for anyone who would rather click.
        [[-1, '‹', 'im-left', 'Move earlier'], [1, '›', 'im-right', 'Move later']].forEach(function (a) {
          var target = n + a[0];
          if (target < 1 || target > 3) return;
          var b = el('button', 'im-move ' + a[2], a[1]);
          b.type = 'button';
          b.title = a[3];
          b.addEventListener('click', function (e) { e.stopPropagation(); t.classList.add('busy'); moveCard(setId, key, n, target); });
          spot.appendChild(b);
        });
      } else {
        spot.appendChild(el('span', 'im-plus', '+'));
        spot.title = 'Click to add a card, or drop a picture here';
      }
      spot.addEventListener('click', function () { input.click(); });
      // A card dragged here from one of this team's other spots.
      spot.addEventListener('drop', function (e) {
        var d = dragging;
        if (!d) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        spot.classList.remove('over');
        dragging = null;
        if (d.set !== setId || d.key !== key || d.n === n) return; // only within one team
        t.classList.add('busy');
        moveCard(setId, key, d.n, n);
      });
      droppable(spot, function (files) { t.classList.add('busy'); addCards(setId, key, n, files); });
      row.appendChild(spot);
    });
    t.appendChild(row);
    return t;
  }

  function logoTile(packId, key, label) {
    var t = el('div', 'pp-tile im-logo'), files = filesOf('logos', packId), file = '';
    EXTS.forEach(function (x) { if (!file && files[key + '.' + x]) file = key + '.' + x; });
    t.appendChild(nameRow(label, ''));
    var input = picker('image/*', false, function (fl) { t.classList.add('busy'); addLogo(packId, key, fl[0]); });
    t.appendChild(input);
    var box = el('div', 'im-logobox' + (file ? ' has' : ''));
    if (file) {
      var im = document.createElement('img');
      im.alt = label + ' logo';
      im.loading = 'lazy';
      im.src = A.url('logos', packId, file);
      box.appendChild(im);
      box.title = 'Click to replace, or drop a picture here';
    } else {
      box.appendChild(el('span', 'im-plus', '+'));
      box.title = 'Click to add a logo, or drop a picture here';
    }
    box.addEventListener('click', function () { input.click(); });
    t.appendChild(box);
    if (file) {
      var acts = el('div', 'pp-acts');
      acts.appendChild(button('Remove', 'danger', function () { removeFile('logos', packId, file, 'the ' + label + ' logo'); }));
      t.appendChild(acts);
    }
    droppable(t, function (fl) { t.classList.add('busy'); addLogo(packId, key, fl[0]); });
    return t;
  }

  // Pictures in the folder that match no team in the open break.
  function others(kind, id, used, root) {
    var files = Object.keys(filesOf(kind, id)).filter(function (f) {
      if (f === 'meta.json') return false;
      var stem = f.replace(/\.[a-z]+$/, '');
      if (kind === 'sets') stem = stem.replace(/-[1-3]$/, '');
      return !used[stem];
    }).sort();
    if (!files.length) return;
    root.appendChild(el('div', 'pp-section', 'Other pictures here (no team by that name in the open break)'));
    var grid = el('div', 'pp-grid');
    files.forEach(function (f) {
      var t = el('div', 'pp-tile');
      t.appendChild(nameRow(f, ''));
      var box = el('div', kind === 'sets' ? 'pp-card' : 'im-logobox has');
      var im = document.createElement('img');
      im.alt = ''; im.loading = 'lazy';
      im.src = A.url(kind, id, f);
      box.appendChild(im);
      t.appendChild(box);
      var acts = el('div', 'pp-acts');
      acts.appendChild(button('Remove', 'danger', function () { removeFile(kind, id, f, f); }));
      t.appendChild(acts);
      grid.appendChild(t);
    });
    root.appendChild(grid);
  }

  function drawCards(root) {
    root.appendChild(el('p', 'pp-lead', 'The cards shown beside a team when you hype it: up to three per team. With more than one they sit fanned out and take turns at the front, in this order; drag a card to another spot (or use its arrows) to change the order. ' +
      'A team with no cards uses the ones under "Any team without its own"; with none there either, it shows a plain grey card.'));
    root.appendChild(folderBar('sets'));
    var id = current('sets');
    if (!id) return;
    var grid = el('div', 'pp-grid im-grid-cards'), used = { 'default': 1 };
    grid.appendChild(cardTile(id, 'default', 'Any team without its own', ''));
    teams().forEach(function (t) {
      var k = A.slug(t);
      if (!k) return;
      used[k] = 1;
      grid.appendChild(cardTile(id, k, t, DL.teamLogo(t)));
    });
    root.appendChild(grid);
    others('sets', id, used, root);
  }

  function drawLogos(root) {
    root.appendChild(el('p', 'pp-lead', 'One logo per team, shown in the buyer list, on the team board and in hype. Pictures with a see-through background work best. ' +
      'A logo is matched to a team by the team\'s name.'));
    root.appendChild(folderBar('logos'));
    var web = el('label', 'im-check');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = DL.store.settings.webLogos !== false;
    box.addEventListener('change', function () {
      DL.store.settings.webLogos = box.checked;
      DL.saveSettings();
    });
    web.appendChild(box);
    web.appendChild(el('span', null, 'For a team with no logo here, use the built-in web logo (NFL only; needs the internet the first time)'));
    root.appendChild(web);
    var id = current('logos');
    if (!id) return;
    var grid = el('div', 'pp-grid im-grid-logos'), used = {};
    teams().forEach(function (t) {
      var k = A.slug(t);
      if (!k) return;
      used[k] = 1;
      grid.appendChild(logoTile(id, k, t));
    });
    root.appendChild(grid);
    others('logos', id, used, root);
  }

  function draw() {
    var root = document.getElementById('pictures');
    if (!root) return;
    var y = window.scrollY;
    root.textContent = '';
    document.title = 'Draft List image manager';

    var zipInput = picker('.zip,application/zip', false, function (files) { importZip(files[0]); });
    root.appendChild(zipInput);

    var top = el('div', 'im-top');
    var titles = el('div', 'im-titles');
    titles.appendChild(el('h1', 'pp-title', 'Image manager'));
    titles.appendChild(el('p', 'im-sub', 'Team logos and hype cards for Draft List. They are kept on this computer by the OBS plugin.'));
    top.appendChild(titles);
    if (!A.supported()) {
      root.appendChild(top);
      root.appendChild(el('div', 'pp-msg', 'OBS is running an older Draft List plugin. Restart OBS, then reload this page.'));
      return;
    }
    var empty = A.empty();
    pin();
    if (!empty) {
      top.appendChild(button('Import asset pack', '', function () { zipInput.click(); }, 'Add the logos and cards from a .zip'));
      top.appendChild(button('Export asset pack', '', exportAll, 'Save every logo pack and card set as one .zip'));
    }
    root.appendChild(top);

    var prog = el('div', 'pp-msg im-working', working);
    prog.hidden = !working;
    root.appendChild(prog);
    if (note) {
      var done = el('div', 'im-note', note);
      done.appendChild(button('OK', '', function () { note = ''; draw(); }));
      root.appendChild(done);
    }

    if (empty) {
      var start = el('div', 'im-start');
      start.appendChild(el('div', 'im-start-title', 'Upload an asset pack to get started'));
      start.appendChild(el('div', 'im-start-text', 'An asset pack is a .zip with team logos and hype cards. Drop it anywhere on this page, or choose the file.'));
      start.appendChild(button('Choose asset pack', 'primary', function () { zipInput.click(); }));
      root.appendChild(start);
      var scratch = el('div', 'im-scratch');
      scratch.appendChild(el('span', null, 'Or start from scratch:'));
      scratch.appendChild(button('New card set', '', function () { create('sets'); }));
      scratch.appendChild(button('New logo pack', '', function () { create('logos'); }));
      root.appendChild(scratch);
      return;
    }

    var tabs = el('div', 'im-tabs');
    ['sets', 'logos'].forEach(function (k) {
      var n = ids(k).length;
      var b = button(KIND[k].tab + (n > 1 ? ' (' + n + ')' : ''), 'im-tab' + (tab === k ? ' on' : ''), function () { tab = k; draw(); });
      tabs.appendChild(b);
    });
    root.appendChild(tabs);

    if (tab === 'sets') drawCards(root); else drawLogos(root);
    window.scrollTo(0, y);
  }

  DL.pictures = {
    start: function () {
      A = DL.assets;
      document.documentElement.className = 'view-pictures theme-dark';
      document.body.classList.add('view-pictures');
      var root = document.getElementById('pictures');
      root.hidden = false;
      document.title = 'Draft List image manager';
      // A file dropped anywhere: an asset pack is imported; anything else
      // must never navigate the page away.
      window.addEventListener('dragover', function (e) { e.preventDefault(); });
      window.addEventListener('drop', function (e) {
        e.preventDefault();
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (isZip(f) && A.supported() && DL.sync.mode === 'server') importZip(f);
      });
      if (!DL.sync || DL.sync.mode !== 'server') {
        root.appendChild(el('h1', 'pp-title', 'Image manager'));
        root.appendChild(el('div', 'pp-msg', 'Pictures are kept by the Draft List plugin in OBS. Open this page with the Images button in the OBS dock.'));
        return;
      }
      DL.logos.start();
      // Pictures added elsewhere (or by an import in another window) turn up.
      A.onChange(function () { if (!working && !document.querySelector('.pp-tile.busy')) draw(); });
      A.load().then(draw, draw);
      A.start();
    }
  };
})();
