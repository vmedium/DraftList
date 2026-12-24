/* Draft List - hype card pictures (?view=pictures)
 *
 * Where a host adds the card shown beside each team when it is hyped. It
 * opens in the normal browser (the "Card pictures" button on the hype
 * board), because an OBS dock cannot open a file picker or take a dropped
 * file.
 *
 * One tile per team in the open break, plus one "default" for teams without
 * their own. Click a tile (or drop a picture on it) to set it; Remove takes
 * it away. Pictures are scaled down in the page before they are sent, and
 * kept by the plugin in its data folder (PUT / DELETE api/hype/<key>), so
 * they never leave this computer.
 */
(function () {
  'use strict';
  var DL = window.DL;
  var el = DL.el;
  var MAX_SIDE = 1400; // plenty for a card shown about 340 px wide

  var keys = {}, stamp = Date.now();

  function refresh() {
    return fetch('api/hype', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? 'old-plugin' : 'HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      keys = {};
      (j.keys || []).forEach(function (k) { keys[k] = 1; });
    });
  }

  // Scale a chosen file down to a sensible size and return it as a JPEG blob.
  function prepare(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error('That file is not a picture.')); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var g = c.getContext('2d');
        g.fillStyle = '#000';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('Could not read that picture.')); }, 'image/jpeg', 0.92);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not open that picture.')); };
      img.src = url;
    });
  }

  function upload(key, file, tile) {
    tile.classList.add('busy');
    return prepare(file).then(function (blob) {
      return fetch('api/hype/' + key, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    }).then(function (r) {
      if (!r.ok) throw new Error('The plugin did not accept the picture (HTTP ' + r.status + ').');
      stamp = Date.now();
      return refresh();
    }).then(draw, function (e) {
      tile.classList.remove('busy');
      window.alert(e.message || String(e));
    });
  }

  function remove(key, label) {
    if (!window.confirm('Remove the card picture for ' + label + '?')) return;
    fetch('api/hype/' + key, { method: 'DELETE' }).then(function (r) {
      if (!r.ok) throw new Error('Could not remove it (HTTP ' + r.status + '). If OBS has not been restarted since this page was added, restart it.');
      return refresh();
    }).then(draw, function (e) { window.alert(e.message || String(e)); });
  }

  function tile(key, label, logoSrc, note) {
    var t = el('div', 'pp-tile');
    var name = el('div', 'pp-name');
    if (logoSrc) {
      var lg = document.createElement('img');
      lg.alt = '';
      lg.src = logoSrc;
      name.appendChild(lg);
    }
    name.appendChild(el('span', null, label));
    t.appendChild(name);

    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) upload(key, input.files[0], t);
      input.value = '';
    });
    t.appendChild(input);

    var card = el('div', 'pp-card');
    card.title = 'Click to choose a picture, or drop one here';
    if (keys[key]) {
      var im = document.createElement('img');
      im.alt = label + ' card';
      im.src = 'hype/' + key + '?v=' + stamp;
      card.appendChild(im);
    } else {
      card.appendChild(el('div', 'pp-empty', note || 'No card yet. Click, or drop a picture here.'));
    }
    card.addEventListener('click', function () { input.click(); });
    t.appendChild(card);

    var acts = el('div', 'pp-acts');
    var choose = el('button', 'btn', keys[key] ? 'Replace' : 'Choose picture');
    choose.type = 'button';
    choose.addEventListener('click', function () { input.click(); });
    acts.appendChild(choose);
    if (keys[key]) {
      var rm = el('button', 'btn danger', 'Remove');
      rm.type = 'button';
      rm.addEventListener('click', function () { remove(key, label); });
      acts.appendChild(rm);
    }
    t.appendChild(acts);

    // Drop a file on the tile.
    ['dragenter', 'dragover'].forEach(function (ev) {
      t.addEventListener(ev, function (e) { e.preventDefault(); t.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      t.addEventListener(ev, function () { t.classList.remove('over'); });
    });
    t.addEventListener('drop', function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) upload(key, f, t);
    });
    return t;
  }

  function draw() {
    var root = document.getElementById('pictures'), st = DL.store.state;
    root.textContent = '';
    root.appendChild(el('h1', 'pp-title', 'Hype card pictures'));
    root.appendChild(el('p', 'pp-lead', 'The card shown beside a team when you hype it. Click a team (or drop a picture on it) to set its card. ' +
      'A team with no card of its own uses the default; with no default either, it shows a plain grey card. ' +
      'Pictures stay on this computer, and OBS picks them up within a few seconds.'));

    var grid = el('div', 'pp-grid');
    var used = { 'default': 1 };
    grid.appendChild(tile('default', 'Default (any team without its own)', '', 'No default. Teams without a card show a grey one.'));
    st.teams.forEach(function (t) {
      var k = DL.hypeKey(t);
      if (!k) return;
      used[k] = 1;
      grid.appendChild(tile(k, t, DL.teamLogo(t)));
    });
    root.appendChild(grid);

    // Pictures in the folder that no team in this break uses.
    var other = Object.keys(keys).filter(function (k) { return !used[k]; }).sort();
    if (other.length) {
      root.appendChild(el('div', 'pp-section', 'Other pictures in the folder'));
      var g2 = el('div', 'pp-grid');
      other.forEach(function (k) { g2.appendChild(tile(k, k, '', '')); });
      root.appendChild(g2);
    }
    document.title = 'Hype card pictures';
  }

  DL.pictures = {
    start: function () {
      document.documentElement.className = 'view-pictures theme-dark';
      document.body.classList.add('view-pictures');
      var root = document.getElementById('pictures');
      root.hidden = false;
      // Never let a stray drop navigate the page away to the picture.
      ['dragover', 'drop'].forEach(function (ev) { window.addEventListener(ev, function (e) { e.preventDefault(); }); });
      if (!DL.sync || DL.sync.mode !== 'server') {
        root.appendChild(el('h1', 'pp-title', 'Hype card pictures'));
        root.appendChild(el('div', 'pp-msg', 'Card pictures are kept by the Draft List plugin in OBS. Open this page from the hype board in the OBS dock.'));
        return;
      }
      DL.logos.start();
      refresh().then(draw, function (e) {
        root.appendChild(el('h1', 'pp-title', 'Hype card pictures'));
        root.appendChild(el('div', 'pp-msg', e.message === 'old-plugin'
          ? 'OBS is running an older Draft List plugin. Restart OBS, then open this page again.'
          : 'Could not reach the Draft List plugin: ' + e.message));
      });
      // Logos arrive a moment after the page opens.
      var tries = 0, t = setInterval(function () {
        if (++tries > 20 || !DL.logos.status().waiting) { clearInterval(t); if (!document.querySelector('.pp-tile.busy')) draw(); }
      }, 700);
    }
  };
})();
