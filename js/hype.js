/* Draft List - hype
 *
 * "Hype" a team that is still available: the auctioneer clicks it on the
 * hype board in the dock, and the stream shows that team's logo and name,
 * "still on the board", and a card picture, for a few seconds.
 *
 *  - Hype board (editor only, when the Hype button is on): every team, 16 per
 *    row (two rows for 32). Available teams can be clicked; taken ones are dimmed.
 *  - On stream: #hype, driven by state.hype { id, team, t } so every view
 *    shows the same thing at the same moment (see DL.startHype in state.js).
 *  - Pictures: the host's own files, kept by the plugin in its data folder
 *    (hype/<key>): a team's own picture if there is one, otherwise "default".
 *    Without the plugin (or before any picture is added) hype shows no card.
 */
(function () {
  'use strict';
  var DL = window.DL;
  var el = DL.el;

  var keys = null;      // { key: 1 } pictures the plugin has; null = not asked yet
  var needsRestart = false; // the running plugin is older than its pictures feature
  var boardKey = '', shownId = '', endTimer = null;

  function loadKeys() {
    if (!DL.sync || DL.sync.mode !== 'server') { keys = {}; return; }
    fetch('api/hype', { cache: 'no-store' }).then(function (r) {
      // 404 = OBS is still running a plugin from before pictures existed.
      needsRestart = r.status === 404;
      return r.ok ? r.json() : { keys: [] };
    })
      .then(function (j) {
        keys = {};
        (j.keys || []).forEach(function (k) { keys[k] = 1; });
        shownId = ''; // redraw with the picture if a hype is already up
        boardKey = '';
        if (DL.booted) DL.render();
      }, function () { keys = {}; });
  }

  // The picture to show beside a team: its own, else the default, else none.
  function pictureFor(team) {
    if (!keys) return '';
    var k = DL.hypeKey(team);
    if (keys[k]) return 'hype/' + k;
    return keys['default'] ? 'hype/default' : '';
  }

  function logo(team, cls) {
    var src = DL.teamLogo(team);
    if (!src) return null;
    var img = document.createElement('img');
    img.className = cls;
    img.alt = '';
    img.src = src;
    return img;
  }

  /* ---------- on stream ---------- */

  function renderStage() {
    var node = document.getElementById('hype');
    if (!node) return;
    var h = DL.hypeNow();
    clearTimeout(endTimer);
    if (!h) { node.hidden = true; node.textContent = ''; shownId = ''; return; }
    // Come back when it is over, to take it down.
    endTimer = setTimeout(function () { if (DL.booted) DL.render(); }, DL.HYPE_MS - (Date.now() - Date.parse(h.t)) + 60);
    node.hidden = false;
    // Already up: leave it alone. Redrawn only if its logo or card picture
    // became available since (the animation then carries on from the same
    // point, thanks to the negative delay below).
    var sig = h.id + '|' + (DL.teamLogo(h.team) ? 1 : 0) + '|' + pictureFor(h.team);
    if (shownId === sig) return;
    shownId = sig;

    node.textContent = '';
    // One animation covers the whole appearance (in, hold, out). A negative
    // delay starts it part-way for a view that joined late.
    var elapsed = Math.max(0, (Date.now() - Date.parse(h.t)) / 1000);
    node.style.setProperty('--hype-ms', (DL.HYPE_MS / 1000) + 's');
    node.style.setProperty('--hype-delay', (-elapsed).toFixed(3) + 's');

    var pic = pictureFor(h.team);
    node.classList.toggle('no-card', !pic);
    if (pic) {
      var card = el('div', 'hype-card');
      var img = document.createElement('img');
      img.alt = '';
      img.src = pic;
      img.onerror = function () { node.classList.add('no-card'); card.remove(); };
      card.appendChild(img);
      node.appendChild(card);
    }
    var info = el('div', 'hype-info');
    var lg = logo(h.team, 'hype-logo');
    if (lg) info.appendChild(lg);
    info.appendChild(el('div', 'hype-team', h.team));
    info.appendChild(el('div', 'hype-line', 'Still on the board'));
    node.appendChild(info);
  }

  /* ---------- hype board (editor) ---------- */

  function renderBoard() {
    var board = document.getElementById('hypeboard');
    if (!board) return;
    var s = DL.store.settings, st = DL.store.state;
    var on = !DL.readOnly && !!s.showHype;
    board.hidden = !on;
    if (!on) { boardKey = ''; return; }
    var h = DL.hypeNow();
    var taken = {};
    st.rows.forEach(function (r) { if (r.team) taken[r.team.toLowerCase()] = 1; });
    var key = (needsRestart ? 'R' : '') + st.teams.join('|') + '#' + Object.keys(taken).sort().join('|') + '#' + (h ? h.id : '') + '#' +
      st.teams.map(function (t) { return DL.teamLogo(t) ? 1 : 0; }).join('');
    if (key === boardKey) return;
    boardKey = key;

    board.textContent = '';
    var head = el('div', 'hb-head');
    head.appendChild(el('span', 'hb-title', 'Hype a team'));
    if (h) {
      head.appendChild(el('span', 'hb-now', 'On stream: ' + h.team));
      var stop = el('button', 'btn btn-mini', 'Stop');
      stop.type = 'button';
      stop.addEventListener('click', function () { DL.stopHype(); DL.render(); });
      head.appendChild(stop);
    } else if (needsRestart) {
      // Say so here, or hype would quietly show no card.
      head.appendChild(el('span', 'hb-warn', 'Restart OBS to show the card picture'));
    } else {
      head.appendChild(el('span', 'hb-hint', 'Click a team that is still available'));
    }
    board.appendChild(head);

    var grid = el('div', 'hb-grid');
    st.teams.forEach(function (t) {
      var gone = !!taken[t.toLowerCase()];
      var b = el('button', 'hb-team' + (gone ? ' taken' : '') + (h && h.team === t ? ' live' : ''));
      b.type = 'button';
      b.title = gone ? t + ' (taken)' : 'Hype ' + t;
      b.disabled = gone;
      var lg = logo(t, 'hb-logo');
      if (lg) b.appendChild(lg);
      else b.appendChild(el('span', 'hb-name', t.length <= 8 ? t : t.split(' ').pop()));
      b.addEventListener('click', function () {
        if (DL.startHype(t)) { DL.render(); DL.toast('Hyping ' + t, 2000); }
      });
      grid.appendChild(b);
    });
    board.appendChild(grid);
  }

  DL.hypeUI = {
    render: function () {
      if (keys === null) { keys = {}; loadKeys(); }
      renderStage();
      renderBoard();
    },
    reloadPictures: loadKeys
  };
})();
