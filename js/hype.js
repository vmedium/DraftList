/* Draft List - hype
 *
 * "Hype" a team that is still available: the auctioneer clicks it on the
 * hype board in the dock, and the stream shows that team's logo and name,
 * "still on the board", and a card picture, for a few seconds.
 *
 *  - Hype board (editor only, when the Hype button is on): every team, 16 per
 *    row (two rows for 32). Available teams can be clicked; taken ones are
 *    dimmed.
 *  - On stream: #hype, driven by state.hype { id, team, t } so every view
 *    shows the same thing at the same moment (see DL.startHype in state.js).
 *  - Cards: 1 to 3 per team, from the card set in use (settings.hypeSet,
 *    one choice for all breaks; see js/assets.js). They sit fanned out and
 *    take turns at the front. A team with none uses the set's "default"
 *    cards; with none of those either, a plain grey card.
 *  - Animation: every moving piece (panel, card, sheen, logo, name, line)
 *    has an IN and an OUT, each with a delay, a duration, a curve and one
 *    keyframe (where it comes from / goes to). The defaults are below; the
 *    host's changes are saved in settings.hypeAnim. Option-click the board's
 *    title to open the transition manager and tune them.
 */
(function () {
  'use strict';
  var DL = window.DL;
  var el = DL.el;

  var boardKey = '', shownId = '', endTimer = null, boardTimer = null, fanTimer = null;
  // The running plugin is older than its pictures store (OBS not restarted).
  function needsRestart() { return !!DL.assets && !DL.assets.supported(); }

  /* ---------- animation model ---------- */

  // o: opacity %, s: scale %, x / y: pixels on the 1080-wide frame, r: degrees.
  // IN goes from these values to the piece's resting place; OUT goes from
  // resting to these. delay / dur are milliseconds; an OUT delay counts
  // from the moment the exit starts.
  var REST = { o: 100, s: 100, x: 0, y: 0, r: 0 };
  // The house curve: every piece uses it unless the host picks another. A
  // slow start that whips to the end and settles without overshoot.
  var CURVE = [0.4, 0, 0.05, 1];
  var ITEMS = [
    { key: 'panel', label: 'Panel' },
    { key: 'card', label: 'Card' },
    { key: 'sheen', label: 'Sheen' },
    { key: 'logo', label: 'Logo' },
    { key: 'team', label: 'Name' },
    { key: 'line', label: 'Line' }
  ];
  function stay(delay, dur) { return { delay: delay, dur: dur, ease: 'custom', o: 100, s: 100, x: 0, y: 0, r: 0 }; }
  var DEFAULTS = {
    panel: { in: { delay: 0, dur: 260, ease: 'custom', o: 0, s: 60, x: 0, y: 0, r: 0 },
      out: { delay: 0, dur: 300, ease: 'custom', o: 0, s: 92, x: 0, y: 0, r: 0 } },
    card: { in: { delay: 100, dur: 340, ease: 'custom', o: 0, s: 170, x: 0, y: -140, r: 14 }, out: stay(0, 300) },
    // The sheen only has an IN: a white band crossing the card. o = how strong.
    sheen: { in: { delay: 340, dur: 550, ease: 'custom', o: 85, s: 100, x: 0, y: 0, r: 0 }, out: stay(0, 0) },
    logo: { in: { delay: 200, dur: 260, ease: 'custom', o: 0, s: 30, x: 0, y: 0, r: 0 }, out: stay(0, 300) },
    team: { in: { delay: 320, dur: 220, ease: 'custom', o: 0, s: 90, x: 0, y: 36, r: 0 }, out: stay(0, 300) },
    line: { in: { delay: 420, dur: 220, ease: 'custom', o: 0, s: 90, x: 0, y: 36, r: 0 }, out: stay(0, 300) }
  };
  var EASES = [
    ['linear', 'Linear', 'linear'],
    ['ease-out', 'Ease out (fast start)', 'cubic-bezier(0.2, 0.8, 0.2, 1)'],
    ['ease-in', 'Ease in (fast end)', 'cubic-bezier(0.6, 0, 0.9, 0.4)'],
    ['ease-in-out', 'Ease in and out', 'cubic-bezier(0.6, 0, 0.3, 1)'],
    ['snap', 'Snap', 'cubic-bezier(0.05, 0.9, 0.1, 1)'],
    ['back', 'Overshoot', 'cubic-bezier(0.2, 1.4, 0.35, 1)'],
    ['backStrong', 'Big overshoot', 'cubic-bezier(0.2, 1.8, 0.35, 1)'],
    ['custom', 'Custom curve', '']
  ];
  var LIMITS = { delay: [0, 3000], dur: [0, 3000], o: [0, 100], s: [0, 400], x: [-1000, 1000], y: [-1000, 1000], r: [-360, 360] };

  function num(v, d, lim) { v = Number(v); return isFinite(v) ? DL.clamp(v, lim[0], lim[1]) : d; }
  function cleanPhase(saved, def) {
    saved = saved && typeof saved === 'object' ? saved : {};
    var out = {};
    Object.keys(LIMITS).forEach(function (k) { out[k] = num(saved[k], def[k], LIMITS[k]); });
    out.ease = EASES.some(function (e) { return e[0] === saved.ease; }) ? saved.ease : def.ease;
    var db = def.bez || CURVE;
    var b = Array.isArray(saved.bez) && saved.bez.length === 4 ? saved.bez : db;
    out.bez = [num(b[0], db[0], [0, 1]), num(b[1], db[1], [-0.6, 2]), num(b[2], db[2], [0, 1]), num(b[3], db[3], [-0.6, 2])];
    return out;
  }
  // Three layers, each on top of the one before:
  //   1. the built-in animation above,
  //   2. the shipped defaults (data/hype-defaults.js: what everyone starts
  //      with, written from a tuned animation by tools/save-hype-defaults.py),
  //   3. this host's own changes (settings.hypeAnim).
  function layer(base, saved) {
    var cfg = {};
    saved = saved && typeof saved === 'object' ? saved : {};
    ITEMS.forEach(function (it) {
      var sv = saved[it.key] && typeof saved[it.key] === 'object' ? saved[it.key] : {};
      cfg[it.key] = { in: cleanPhase(sv.in, base[it.key].in), out: cleanPhase(sv.out, base[it.key].out) };
    });
    return cfg;
  }
  // What everyone starts with (and what Reset returns to).
  function shipped() {
    var d = window.DRAFT_HYPE_DEFAULTS;
    return layer(DEFAULTS, d && d.anim);
  }
  // The animation as it will play.
  function config() { return layer(shipped(), DL.store.settings.hypeAnim); }
  function easing(p) {
    if (p.ease === 'custom') return 'cubic-bezier(' + p.bez.join(', ') + ')';
    for (var i = 0; i < EASES.length; i++) if (EASES[i][0] === p.ease) return EASES[i][2];
    return 'linear';
  }
  // Does this OUT actually change anything? (A piece that just stays put
  // doesn't stretch the exit.)
  function moves(p) { return p.o !== 100 || p.s !== 100 || p.x !== 0 || p.y !== 0 || p.r !== 0; }
  function outLength(cfg) {
    var len = 0;
    ITEMS.forEach(function (it) {
      if (it.key === 'sheen') return;
      var p = cfg[it.key].out;
      if (moves(p)) len = Math.max(len, p.delay + p.dur);
    });
    return len;
  }
  function inLength(cfg) {
    var len = 0;
    ITEMS.forEach(function (it) { len = Math.max(len, cfg[it.key].in.delay + cfg[it.key].in.dur); });
    return len;
  }

  // Each piece's own resting transform is kept around the keyframe's.
  var BASE = { panel: ['translate(-50%, -50%) ', ''], card: ['', ' rotate(-4deg)'] };
  function frame(key, v) {
    var b = BASE[key] || ['', ''];
    return {
      opacity: v.o / 100,
      transform: b[0] + 'translate(' + v.x + 'px, ' + v.y + 'px)' + b[1] + ' rotate(' + v.r + 'deg) scale(' + (v.s / 100) + ')'
    };
  }

  // Start every piece's IN and OUT, `elapsed` ms into the hype (a view that
  // joins late gets negative delays and lands where the others are).
  function animate(node, elapsed) {
    if (!node.animate) return; // no Web Animations: it just appears
    var cfg = config(), total = DL.hypeMs();
    var outStart = Math.max(inLength(cfg), total - outLength(cfg));
    var parts = {
      panel: node, card: node.querySelector('.hype-card'), sheen: node.querySelector('.hype-sheen'),
      logo: node.querySelector('.hype-logo'), team: node.querySelector('.hype-team'), line: node.querySelector('.hype-line')
    };
    node.getAnimations().forEach(function (a) { a.cancel(); });
    ITEMS.forEach(function (it) {
      var part = parts[it.key], c = cfg[it.key];
      if (!part) return;
      if (it.key === 'sheen') {
        if (c.in.dur <= 0 || c.in.o <= 0) return;
        part.animate([
          { opacity: c.in.o / 100, transform: 'translateX(-180%) skewX(-12deg)' },
          { opacity: c.in.o / 100, transform: 'translateX(280%) skewX(-12deg)' }
        ], { duration: c.in.dur, delay: c.in.delay - elapsed, easing: easing(c.in), fill: 'none' });
        return;
      }
      part.animate([frame(it.key, c.in), frame(it.key, REST)],
        { duration: Math.max(1, c.in.dur), delay: c.in.delay - elapsed, easing: easing(c.in), fill: 'backwards' });
      if (moves(c.out)) {
        part.animate([frame(it.key, REST), frame(it.key, c.out)],
          { duration: Math.max(1, c.out.dur), delay: outStart + c.out.delay - elapsed, easing: easing(c.out), fill: 'forwards' });
      }
    });
  }

  /* ---------- pictures ---------- */

  // The 1 to 3 cards to show beside a team, from the card set in use (see
  // js/assets.js): the team's own, else the set's "default" cards, else none.
  function cardsFor(team) { return DL.assets ? DL.assets.cards(team) : []; }

  /* ---------- warm pictures ----------
   * The first time a picture is shown the browser has to fetch and decode
   * it, and doing that in the middle of the entrance made the first hype
   * stutter. So the card pictures and team logos are fetched and decoded
   * ahead of time, and the very same decoded image elements are put on
   * screen when a team is hyped. */
  var warmed = {}; // url -> { img, ready, done (promise) }
  function warm(url) {
    if (!url) return null;
    if (warmed[url]) return warmed[url];
    var img = new Image();
    img.alt = '';
    img.decoding = 'sync';
    img.src = url;
    var w = warmed[url] = { img: img, ready: false, done: null };
    var p = img.decode ? img.decode() : new Promise(function (res) { img.onload = img.onerror = res; });
    w.done = p.then(function () { w.ready = true; }, function () { w.ready = true; });
    return w;
  }
  function warmAll() {
    if (DL.view === 'marquee' || DL.view === 'pictures') return;
    var st = DL.store.state;
    st.teams.forEach(function (t) {
      cardsFor(t).forEach(warm);
      warm(DL.teamLogo(t));
    });
  }
  // The pictures changed (added, replaced, removed, or another set chosen):
  // forget the copies nothing uses any more. A replaced picture has a new
  // address, so it is fetched fresh.
  function assetsChanged() {
    boardKey = '';
    if (DL.hypeNow()) return; // not while one is on screen
    var keep = {};
    DL.store.state.teams.forEach(function (t) {
      cardsFor(t).forEach(function (u) { keep[u] = 1; });
      keep[DL.teamLogo(t)] = 1;
    });
    Object.keys(warmed).forEach(function (u) { if (!keep[u]) delete warmed[u]; });
  }
  if (DL.assets) DL.assets.onChange(assetsChanged);

  /* ---------- the fan ----------
   * A team can have up to three cards. They sit fanned out behind one
   * another, and take turns at the front while the hype is up. Which one is
   * in front is worked out from how long the hype has been showing, so the
   * stream and any preview agree. Each card gets an equal share of the time
   * before the exit starts. */
  function fanStep(n) {
    var cfg = config();
    return Math.max(900, Math.max(inLength(cfg), DL.hypeMs() - outLength(cfg)) / n);
  }
  function fanPlace(card, h, instant) {
    var fans = card.querySelectorAll('.hype-fan'), n = fans.length;
    clearTimeout(fanTimer);
    if (n < 2) return;
    var step = fanStep(n), age = Math.max(0, Date.now() - Date.parse(h.t));
    var front = Math.min(n - 1, Math.floor(age / step));
    if (instant) card.classList.add('fan-still');
    for (var i = 0; i < n; i++) fans[i].className = 'hype-fan p' + ((i - front + n) % n);
    if (instant) { void card.offsetWidth; card.classList.remove('fan-still'); }
    if (front < n - 1) {
      fanTimer = setTimeout(function () {
        if (card.isConnected && DL.hypeNow() && DL.hypeNow().id === h.id) fanPlace(card, h, false);
      }, (front + 1) * step - age + 20);
    }
  }

  /* ---------- the rush ----------
   * As the hype arrives, about fifty copies of the team's logo rush upward
   * behind the window: each appears just below it and leaves just above. Big enough and slow enough to read which team
   * it is, staggered so it feels like a surge and not a wall. Where and
   * when each one flies is worked out from the hype's id, so the stream and
   * any preview show the very same rush. */
  var RUSH = { count: 50, minDur: 380, maxDur: 620, minSize: 150, maxSize: 300, reach: 200 };
  function seeded(text) {
    var a = 2166136261;
    for (var i = 0; i < text.length; i++) { a ^= text.charCodeAt(i); a = Math.imul(a, 16777619); }
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rushLayer(node, make) {
    var layer = node.parentNode.querySelector('.hype-rush');
    if (!layer && make) {
      layer = el('div', 'hype-rush');
      node.parentNode.insertBefore(layer, node);
    }
    return layer;
  }
  function clearRush(node) {
    var layer = rushLayer(node, false);
    if (layer) { layer.textContent = ''; layer.hidden = true; }
  }
  function rush(node, h, elapsed) {
    var layer = rushLayer(node, true), src = DL.teamLogo(h.team);
    layer.textContent = '';
    layer.hidden = !src;
    if (!src || !layer.animate) return;
    var s = DL.store.settings, W = s.canvasW || 1080, H = s.canvasH || 1920;
    var rnd = seeded(String(h.id)), cols = 10;
    // They only set off while the window is making its entrance (the
    // longest IN of its pieces, the sheen aside); none start after that.
    var cfg = config(), spread = 0;
    ITEMS.forEach(function (it) { if (it.key !== 'sheen') spread = Math.max(spread, cfg[it.key].in.delay + cfg[it.key].in.dur); });
    // The hype window's top and bottom edges on the frame (it is centred on
    // its own position, so half its height either side).
    var top = node.offsetTop - node.offsetHeight / 2, bottom = node.offsetTop + node.offsetHeight / 2;
    for (var i = 0; i < RUSH.count; i++) {
      var size = Math.round(RUSH.minSize + rnd() * rnd() * (RUSH.maxSize - RUSH.minSize) + rnd() * 40);
      // Spread evenly across the width (a column each, shuffled by a jitter)
      // so they do not pile up in one place.
      var x = ((i % cols) + 0.5 + (rnd() - 0.5) * 0.9) / cols * W - size / 2;
      var delay = rnd() * spread;
      var dur = RUSH.maxDur - (size - RUSH.minSize) / (RUSH.maxSize + 40 - RUSH.minSize) * (RUSH.maxDur - RUSH.minDur) * (0.6 + rnd() * 0.4); // bigger = nearer = faster
      if (delay + dur <= elapsed) { rnd(); rnd(); continue; }       // already gone by (joined late)
      var tilt = (rnd() - 0.5) * 24, drift = (rnd() - 0.5) * 90;
      var img = document.createElement('img');
      img.alt = '';
      img.src = src;
      img.style.width = img.style.height = size + 'px';
      img.style.left = Math.round(x) + 'px';
      layer.appendChild(img);
      // Kept close to the window: nothing shows further than REACH below
      // its bottom edge or above its top edge.
      var y0 = bottom + RUSH.reach - size, y1 = top - RUSH.reach;
      var at = (function (tilt, drift, y0, y1) {
        return function (o, opacity) {
          return { offset: o, opacity: opacity,
            transform: 'translate(' + (drift * o) + 'px, ' + (y0 + (y1 - y0) * o) + 'px) rotate(' + (tilt - tilt * 1.4 * o) + 'deg)' };
        };
      })(tilt, drift, y0, y1);
      img.animate([
        // From just below the hype window, invisible, quickly up to full
        // strength, at one steady speed behind the window to just above
        // it, and quickly off again.
        at(0, 0), at(0.12, 1), at(0.86, 1), at(1, 0)
      ], { duration: dur, delay: delay - elapsed, easing: 'linear', fill: 'both' });
    }
  }

  // Keep a long word of the team name on one line: shrink the name to fit
  // the room beside the cards rather than break it mid-word.
  var measure = null;
  function fitName(info, name) {
    var room = info.clientWidth;
    if (!room) return;
    var cs = window.getComputedStyle(name), size = parseFloat(cs.fontSize) || 64;
    measure = measure || document.createElement('canvas').getContext('2d');
    measure.font = cs.fontWeight + ' ' + size + 'px ' + cs.fontFamily;
    var widest = 0;
    name.textContent.toUpperCase().split(/\s+/).forEach(function (w) { widest = Math.max(widest, measure.measureText(w).width); });
    if (widest > room) name.style.fontSize = Math.max(28, Math.floor(size * room / widest * 0.98)) + 'px';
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
    // The buyer list steps aside while a team is being hyped: it fades out
    // as the hype arrives and comes back as the hype starts to leave. (The
    // team board and marquee stay.)
    clearTimeout(boardTimer);
    if (h) {
      var cfg0 = config(), age = Date.now() - Date.parse(h.t);
      var leaveAt = Math.max(inLength(cfg0), DL.hypeMs() - outLength(cfg0));
      document.body.classList.toggle('hype-on', age < leaveAt);
      if (age < leaveAt) boardTimer = setTimeout(function () { document.body.classList.remove('hype-on'); }, leaveAt - age);
    } else {
      document.body.classList.remove('hype-on');
    }
    if (!h) {
      if (node.getAnimations) node.getAnimations().forEach(function (a) { a.cancel(); });
      clearTimeout(fanTimer);
      clearRush(node);
      node.hidden = true; node.textContent = ''; shownId = '';
      return;
    }
    // Come back when it is over, to take it down.
    endTimer = setTimeout(function () { if (DL.booted) DL.render(); }, DL.hypeMs() - (Date.now() - Date.parse(h.t)) + 60);
    node.hidden = false;
    // Already up: leave it alone. Redrawn only if its logo or card picture
    // became available since (the animation then carries on from the same
    // point, thanks to the negative delays).
    var pics = cardsFor(h.team);
    var sig = h.id + '|' + (DL.teamLogo(h.team) ? 1 : 0) + '|' + pics.join(',');
    if (shownId === sig) return;
    shownId = sig;

    node.textContent = '';
    var waits = [];
    node.classList.remove('no-card');
    // One box per card: the outer box carries the shadow and its place in
    // the fan; the inner one clips the picture and the sheen to the rounded
    // corners. A team with no picture gets one plain grey card of the same
    // size, so the layout is the same for every team.
    var card = el('div', 'hype-card n' + Math.max(1, pics.length));
    (pics.length ? pics : ['']).forEach(function (pic, i) {
      var fan = el('div', 'hype-fan p' + i);
      var inner = el('div', 'hype-card-in');
      function blank() {
        var old = inner.querySelector('img');
        if (old) old.remove();
        if (!inner.querySelector('.hype-card-blank')) inner.insertBefore(el('div', 'hype-card-blank'), inner.firstChild);
      }
      if (pic) {
        var wp = warm(pic);
        wp.img.className = '';
        wp.img.onerror = blank;
        inner.appendChild(wp.img); // the already-decoded element itself
        if (!wp.ready) waits.push(wp.done);
      } else {
        blank();
      }
      if (i === 0) inner.appendChild(el('div', 'hype-sheen')); // the sheen crosses the card in front
      fan.appendChild(inner);
      card.appendChild(fan);
    });
    node.appendChild(card);
    fanPlace(card, h, true);
    var info = el('div', 'hype-info');
    var wl = warm(DL.teamLogo(h.team));
    if (wl) {
      wl.img.className = 'hype-logo';
      info.appendChild(wl.img);
      if (!wl.ready) waits.push(wl.done);
    }
    var name = el('div', 'hype-team', h.team);
    info.appendChild(name);
    info.appendChild(el('div', 'hype-line', 'Still on the board'));
    node.appendChild(info);
    fitName(info, name);

    // Where in the hype this view is now. If it then has to wait a moment
    // for a picture, it still plays from this point, not from further on:
    // better a whole entrance a beat late than one with its start missing.
    var at = Math.max(0, Date.now() - Date.parse(h.t));
    function go() {
      if (shownId !== sig) return; // replaced meanwhile
      node.style.visibility = '';
      rush(node, h, at);
      animate(node, at);
    }
    if (!waits.length) { go(); return; }
    // A picture isn't decoded yet (it was only just asked for): hold the
    // entrance a moment for it, but never long.
    node.style.visibility = 'hidden';
    var started = false;
    function once() { if (!started) { started = true; go(); } }
    Promise.all(waits).then(once);
    setTimeout(once, 250);
  }

  /* ---------- hype board (editor) ---------- */

  var editing = false; // transition manager open (Option-click the title)

  function renderBoard() {
    var board = document.getElementById('hypeboard');
    if (!board) return;
    var s = DL.store.settings, st = DL.store.state;
    var on = !DL.readOnly && !!s.showHype;
    board.hidden = !on;
    if (!on) { boardKey = ''; return; }
    // Two parts: the board itself (rebuilt when it changes) and the
    // transition manager (kept, so a slider being dragged is never replaced).
    var main = board.querySelector('.hb-main');
    if (!main) {
      main = el('div', 'hb-main');
      board.appendChild(main);
      board.appendChild(el('div', 'hb-editor'));
    }
    renderEditor(board.querySelector('.hb-editor'));

    var h = DL.hypeNow();
    var taken = {};
    st.rows.forEach(function (r) { if (r.team) taken[r.team.toLowerCase()] = 1; });
    var sets = DL.assets ? Object.keys(DL.assets.index().sets).sort() : [], activeSet = DL.assets ? DL.assets.active('sets') : '';
    var key = (needsRestart() ? 'R' : '') + (editing ? 'E' : '') + activeSet + '~' +
      sets.map(function (id) { return id + '=' + DL.assets.name('sets', id); }).join('~') + '~' + st.teams.join('|') + '#' + Object.keys(taken).sort().join('|') + '#' + (h ? h.id : '') + '#' +
      st.teams.map(function (t) { return DL.teamLogo(t) ? 1 : 0; }).join('');
    if (key === boardKey) return;
    boardKey = key;

    main.textContent = '';
    var head = el('div', 'hb-head');
    var title = el('span', 'hb-title', 'Hype a team');
    title.title = 'Option-click to open the transition manager';
    title.addEventListener('click', function (e) {
      if (!e.altKey) return;
      editing = !editing;
      DL.render();
    });
    head.appendChild(title);
    if (h) {
      head.appendChild(el('span', 'hb-now', 'On stream: ' + h.team));
      var stop = el('button', 'btn btn-mini', 'Stop');
      stop.type = 'button';
      stop.addEventListener('click', function () { DL.stopHype(); DL.render(); });
      head.appendChild(stop);
    } else if (needsRestart()) {
      // Say so here, or hype would quietly show no card.
      head.appendChild(el('span', 'hb-warn', 'Restart OBS to show card pictures'));
    } else {
      head.appendChild(el('span', 'hb-hint', 'Click a team that is still available'));
    }
    // Which card set hype shows. One choice for every break (a break can
    // hold several products, so this belongs to hype, not to the break).
    if (sets.length) {
      var pick = document.createElement('select');
      pick.className = 'hb-set';
      pick.title = 'The card set hype shows';
      sets.forEach(function (id) {
        var o = document.createElement('option');
        o.value = id; o.textContent = DL.assets.name('sets', id);
        if (id === activeSet) o.selected = true;
        pick.appendChild(o);
      });
      pick.addEventListener('change', function () {
        s.hypeSet = pick.value;
        DL.saveSettings();
        assetsChanged();
        DL.render();
      });
      head.appendChild(pick);
    }
    // Cards are managed in the image manager, in the normal browser, where
    // files can be chosen or dropped (a dock has no file picker).
    var pics = el('button', 'btn btn-mini hb-pics', sets.length ? 'Edit cards' : 'Add cards');
    pics.type = 'button';
    pics.title = 'Add or change the cards shown for each team (opens the image manager in your browser)';
    pics.addEventListener('click', function () { DL.openInBrowser('view=pictures'); });
    head.appendChild(pics);
    main.appendChild(head);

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
        if (DL.startHype(t)) { lastTeam = t; DL.render(); DL.toast('Hyping ' + t, 2000); }
      });
      grid.appendChild(b);
    });
    main.appendChild(grid);
  }

  /* ---------- transition manager ----------
   * Built once when opened; after that its controls update in place. */

  var ed = null;           // { box, item, phase, ... } while open
  var lastTeam = '';       // what Preview plays
  var replayTimer = null;

  // Only what differs from the shipped defaults is saved as the host's own.
  // Anything left alone keeps following the defaults, including new ones
  // that arrive with an update.
  function save(cfg) {
    var base = shipped(), own = {};
    ITEMS.forEach(function (it) {
      ['in', 'out'].forEach(function (ph) {
        var a = cfg[it.key][ph], b = base[it.key][ph];
        Object.keys(a).forEach(function (k) {
          var same = k === 'bez' ? a.bez.join(',') === b.bez.join(',') : a[k] === b[k];
          if (same) return;
          own[it.key] = own[it.key] || {};
          own[it.key][ph] = own[it.key][ph] || {};
          own[it.key][ph][k] = a[k];
        });
      });
    });
    DL.store.settings.hypeAnim = own;
    DL.saveSettings();
  }

  function previewTeam() {
    var st = DL.store.state;
    if (lastTeam && st.teams.indexOf(lastTeam) >= 0) return lastTeam;
    if (st.hype && st.teams.indexOf(st.hype.team) >= 0) return st.hype.team;
    for (var i = 0; i < st.teams.length; i++) if (!DL.teamTaken(st.teams[i])) return st.teams[i];
    return st.teams[0] || '';
  }
  function preview() {
    var t = previewTeam();
    if (t && DL.startHype(t, { preview: true })) DL.render();
  }
  // After a change, play it again once the dragging has paused.
  function replaySoon() {
    clearTimeout(replayTimer);
    if (!ed || !ed.auto.checked) return;
    replayTimer = setTimeout(preview, 450);
  }

  function btn(label, cls, fn) {
    var b = el('button', 'btn btn-mini' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  // One slider row: name, value, slider. onChange(value) saves.
  function slider(label, min, max, step, unit, value, onChange) {
    var row = el('label', 'ha-row');
    var out = el('span', 'ha-out', value + unit);
    var input = document.createElement('input');
    input.type = 'range';
    input.min = min; input.max = max; input.step = step;
    input.value = String(value);
    input.addEventListener('input', function () {
      var v = parseFloat(input.value);
      out.textContent = v + unit;
      onChange(v);
    });
    row.appendChild(el('span', 'ha-name', label));
    row.appendChild(out);
    row.appendChild(input);
    return row;
  }

  // A curve editor like the ones in animation tools: time runs left to
  // right, progress bottom to top, and the two handles are dragged to shape
  // the curve. Handles may go above the top or below the bottom line, which
  // is what makes a move overshoot or wind up first.
  var SVG = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var n = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function curveEditor(bez, onChange) {
    var W = 300, H = 190, L = 14, R = 14, YMIN = -0.6, YMAX = 2;      // drawing box, value range
    var b = bez.slice();
    function px(x) { return L + x * (W - L - R); }
    function py(y) { return H - 12 - (y - YMIN) / (YMAX - YMIN) * (H - 24); }

    var wrap = el('div', 'ha-curve');
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'ha-curve-svg' });
    // The 0..1 square (start to finish) and the straight "linear" line.
    root.appendChild(svg('rect', { x: px(0), y: py(1), width: px(1) - px(0), height: py(0) - py(1), 'class': 'cv-frame' }));
    root.appendChild(svg('line', { x1: px(0), y1: py(0), x2: px(1), y2: py(1), 'class': 'cv-linear' }));
    var arm1 = svg('line', { 'class': 'cv-arm' }), arm2 = svg('line', { 'class': 'cv-arm' });
    var path = svg('path', { 'class': 'cv-path' });
    var h1 = svg('circle', { r: 7, 'class': 'cv-handle' }), h2 = svg('circle', { r: 7, 'class': 'cv-handle' });
    [arm1, arm2, path].forEach(function (n) { root.appendChild(n); });
    root.appendChild(svg('circle', { cx: px(0), cy: py(0), r: 3, 'class': 'cv-end' }));
    root.appendChild(svg('circle', { cx: px(1), cy: py(1), r: 3, 'class': 'cv-end' }));
    root.appendChild(h1);
    root.appendChild(h2);
    var read = el('div', 'ha-curve-read');

    function draw() {
      path.setAttribute('d', 'M' + px(0) + ',' + py(0) + ' C' + px(b[0]) + ',' + py(b[1]) + ' ' + px(b[2]) + ',' + py(b[3]) + ' ' + px(1) + ',' + py(1));
      arm1.setAttribute('x1', px(0)); arm1.setAttribute('y1', py(0)); arm1.setAttribute('x2', px(b[0])); arm1.setAttribute('y2', py(b[1]));
      arm2.setAttribute('x1', px(1)); arm2.setAttribute('y1', py(1)); arm2.setAttribute('x2', px(b[2])); arm2.setAttribute('y2', py(b[3]));
      h1.setAttribute('cx', px(b[0])); h1.setAttribute('cy', py(b[1]));
      h2.setAttribute('cx', px(b[2])); h2.setAttribute('cy', py(b[3]));
      read.textContent = 'cubic-bezier(' + b.join(', ') + ')';
    }
    function drag(handle, i) {
      handle.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        handle.classList.add('on');
        function move(ev) {
          var r = root.getBoundingClientRect();
          var x = ((ev.clientX - r.left) / r.width * W - L) / (W - L - R);
          var y = YMIN + (H - 12 - (ev.clientY - r.top) / r.height * H) / (H - 24) * (YMAX - YMIN);
          b[i] = Math.round(DL.clamp(x, 0, 1) * 100) / 100;
          b[i + 1] = Math.round(DL.clamp(y, YMIN, YMAX) * 100) / 100;
          draw();
          onChange(b.slice());
        }
        function up() {
          handle.classList.remove('on');
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
        }
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      });
    }
    drag(h1, 0);
    drag(h2, 2);
    draw();
    wrap.appendChild(root);
    var foot = el('div', 'ha-curve-foot');
    foot.appendChild(el('span', 'ha-curve-axis', 'time \u2192'));
    foot.appendChild(read);
    wrap.appendChild(foot);
    return wrap;
  }

  function drawTimeline() {
    var cfg = config(), phase = ed.phase, box = ed.timeline;
    var total = Math.max(200, phase === 'in' ? inLength(cfg) : outLength(cfg));
    box.textContent = '';
    ITEMS.forEach(function (it) {
      var p = cfg[it.key][phase];
      var idle = phase === 'out' && (it.key === 'sheen' || !moves(p));
      var row = el('button', 'ha-track' + (ed.item === it.key ? ' on' : '') + (idle ? ' idle' : ''));
      row.type = 'button';
      row.appendChild(el('span', 'ha-track-name', it.label));
      var lane = el('span', 'ha-lane');
      if (!idle) {
        var bar = el('span', 'ha-bar');
        bar.style.left = (100 * p.delay / total) + '%';
        bar.style.width = Math.max(1.5, 100 * p.dur / total) + '%';
        lane.appendChild(bar);
      }
      row.appendChild(lane);
      row.addEventListener('click', function () { ed.item = it.key; drawTimeline(); drawControls(); });
      box.appendChild(row);
    });
    ed.scale.textContent = (phase === 'in' ? 'In' : 'Out') + ': ' + Math.round(total) + ' ms';
  }

  function drawControls() {
    var cfg = config(), key = ed.item, phase = ed.phase, p = cfg[key][phase], box = ed.controls;
    function set(k, v) {
      var c = config();
      c[key][phase][k] = v;
      save(c);
      drawTimeline();
      replaySoon();
    }
    box.textContent = '';
    var label = '';
    ITEMS.forEach(function (it) { if (it.key === key) label = it.label; });
    box.appendChild(el('div', 'ha-head', label + ' \u00b7 ' + (phase === 'in' ? 'in' : 'out')));
    if (key === 'sheen' && phase === 'out') {
      box.appendChild(el('div', 'ha-note', 'The sheen only plays on the way in.'));
      return;
    }
    box.appendChild(slider('Delay', 0, 2000, 10, ' ms', p.delay, function (v) { set('delay', v); }));
    box.appendChild(slider('Duration', 0, 2000, 10, ' ms', p.dur, function (v) { set('dur', v); }));

    var crow = el('label', 'ha-row ha-select');
    crow.appendChild(el('span', 'ha-name', 'Curve'));
    var sel = document.createElement('select');
    EASES.forEach(function (e) {
      var o = el('option', null, e[1]);
      o.value = e[0];
      sel.appendChild(o);
    });
    sel.value = p.ease;
    sel.addEventListener('change', function () { set('ease', sel.value); drawControls(); });
    crow.appendChild(sel);
    box.appendChild(crow);
    if (p.ease === 'custom') {
      box.appendChild(curveEditor(p.bez, function (nb) { set('bez', nb); }));
    }

    if (key === 'sheen') {
      box.appendChild(slider('Strength', 0, 100, 5, '%', p.o, function (v) { set('o', v); }));
    } else {
      box.appendChild(el('div', 'ha-sub', phase === 'in' ? 'Starts from' : 'Ends at'));
      box.appendChild(slider('Opacity', 0, 100, 5, '%', p.o, function (v) { set('o', v); }));
      box.appendChild(slider('Scale', 0, 300, 5, '%', p.s, function (v) { set('s', v); }));
      box.appendChild(slider('Move X', -600, 600, 4, ' px', p.x, function (v) { set('x', v); }));
      box.appendChild(slider('Move Y', -600, 600, 4, ' px', p.y, function (v) { set('y', v); }));
      box.appendChild(slider('Rotate', -180, 180, 1, '\u00b0', p.r, function (v) { set('r', v); }));
    }
    var foot = el('div', 'ha-foot');
    foot.appendChild(btn('Reset this', null, function () {
      var c = config();
      c[key][phase] = cleanPhase(null, shipped()[key][phase]);
      save(c);
      drawTimeline(); drawControls(); replaySoon();
    }));
    box.appendChild(foot);
  }

  function renderEditor(box) {
    if (!editing) { if (ed) { box.textContent = ''; ed = null; clearTimeout(replayTimer); } return; }
    if (ed) return; // already built; it keeps itself up to date
    ed = { box: box, item: 'panel', phase: 'in' };
    box.textContent = '';

    var top = el('div', 'ha-top');
    top.appendChild(el('span', 'ha-title', 'Transition manager'));
    top.appendChild(btn('Play', 'primary', preview));
    var autoLab = el('label', 'ha-auto');
    ed.auto = document.createElement('input');
    ed.auto.type = 'checkbox';
    ed.auto.checked = true;
    autoLab.appendChild(ed.auto);
    autoLab.appendChild(document.createTextNode(' Replay on change'));
    top.appendChild(autoLab);
    box.appendChild(top);

    box.appendChild(slider('On screen for', 2, 20, 0.5, ' s', DL.hypeMs() / 1000, function (v) {
      DL.store.settings.hypeSeconds = v;
      DL.saveSettings();
      replaySoon();
    }));

    var phases = el('div', 'ha-phases');
    ['in', 'out'].forEach(function (ph) {
      var b = el('button', 'ha-phase' + (ph === 'in' ? ' on' : ''), ph === 'in' ? 'In' : 'Out');
      b.type = 'button';
      b.addEventListener('click', function () {
        ed.phase = ph;
        Array.prototype.forEach.call(phases.querySelectorAll('.ha-phase'), function (x) { x.classList.toggle('on', x === b); });
        drawTimeline(); drawControls();
      });
      phases.appendChild(b);
    });
    ed.scale = el('span', 'ha-scale');
    phases.appendChild(ed.scale);
    box.appendChild(phases);

    ed.timeline = el('div', 'ha-timeline');
    box.appendChild(ed.timeline);
    ed.controls = el('div', 'ha-controls');
    box.appendChild(ed.controls);

    var foot = el('div', 'ha-foot');
    foot.appendChild(btn('Reset everything', null, function () {
      if (!window.confirm('Put the whole hype animation back to how it started?')) return;
      DL.store.settings.hypeAnim = {};
      DL.store.settings.hypeSeconds = 0;
      DL.saveSettings();
      editing = false; renderEditor(box); editing = true; renderEditor(box); // rebuild with the defaults
      replaySoon();
    }));
    foot.appendChild(btn('Close', null, function () { editing = false; DL.render(); }));
    box.appendChild(foot);

    drawTimeline();
    drawControls();
  }

  DL.hypeUI = {
    render: function () {
      warmAll(); // cheap after the first time: picks up logos and cards as they arrive
      renderStage();
      renderBoard();
    },
    config: config
  };
})();
