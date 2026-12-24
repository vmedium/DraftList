/* Draft List - assets: the host's own pictures
 *
 * The plugin ships with no pictures. Team logos and hype cards are added
 * through the image manager page and kept by the plugin in folders:
 *
 *   assets/logos/<pack>/<team>.png       one logo per team
 *   assets/sets/<set>/<team>-<n>.jpg     1 to 3 hype cards per team
 *   assets/sets/<set>/default-<n>.jpg    for teams without their own
 *   .../meta.json                        { "name": "Topps Chrome 2026" }
 *
 * <team> is the team's name in lowercase with dashes ("las-vegas-raiders").
 * This file keeps a copy of the list (GET api/assets), checks it every few
 * seconds so pictures added on another page just turn up, and answers
 * "which picture for this team?". Addresses carry the file's stamp, so a
 * replaced picture is fetched fresh.
 */
(function () {
  'use strict';
  var DL = window.DL;

  var index = { logos: {}, sets: {} };
  var names = {};          // "sets/<id>" or "logos/<id>" -> display name
  var sig = null, timer = null, loaded = false, listeners = [];
  var supported = true;    // false while OBS runs a plugin from before assets

  function server() { return DL.sync && DL.sync.mode === 'server'; }
  function slug(text) { return DL.hypeKey(text); }

  function loadNames() {
    var jobs = [];
    ['logos', 'sets'].forEach(function (kind) {
      Object.keys(index[kind]).forEach(function (id) {
        var stamp = index[kind][id]['meta.json'], key = kind + '/' + id;
        if (!stamp) { names[key] = { name: id, stamp: '' }; return; }
        if (names[key] && names[key].stamp === stamp) return;
        jobs.push(fetch('assets/' + key + '/meta.json?v=' + stamp, { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : {}; })
          .then(function (m) { names[key] = { name: String((m && m.name) || id).slice(0, 80), stamp: stamp }; },
            function () { names[key] = { name: id, stamp: stamp }; }));
      });
    });
    return Promise.all(jobs);
  }

  function load() {
    if (!server()) { loaded = true; return Promise.resolve(false); }
    return fetch('api/assets', { cache: 'no-store' }).then(function (r) {
      supported = r.status !== 404;
      return r.ok ? r.json() : { logos: {}, sets: {} };
    }).then(function (j) {
      var next = JSON.stringify(j);
      loaded = true;
      if (next === sig) return false;
      sig = next;
      index = { logos: j.logos || {}, sets: j.sets || {} };
      return loadNames().then(function () {
        listeners.forEach(function (fn) { try { fn(); } catch (e) { /* keep going */ } });
        return true;
      });
    }, function () { loaded = true; return false; });
  }

  function url(kind, id, file) { return 'assets/' + kind + '/' + id + '/' + file + '?v=' + index[kind][id][file]; }

  // Which logo pack and card set are in use: the saved choice if it still
  // exists, otherwise the first one there is.
  function active(kind) {
    var want = DL.store.settings[kind === 'logos' ? 'logoPack' : 'hypeSet'];
    if (want && index[kind][want]) return want;
    return Object.keys(index[kind]).sort()[0] || '';
  }

  // A team's logo from the active pack ('' if it has none).
  function logo(team) {
    var id = active('logos'), key = slug(team);
    if (!id || !key) return '';
    var files = index.logos[id], exts = ['png', 'webp', 'jpg', 'jpeg'];
    for (var i = 0; i < exts.length; i++) if (files[key + '.' + exts[i]]) return url('logos', id, key + '.' + exts[i]);
    return '';
  }

  // Files in a set for one key ("las-vegas-raiders" or "default"), as
  // { 1: file, 2: file, 3: file }. "<key>.jpg" counts as card 1.
  function slots(id, key) {
    var out = {}, files = (index.sets[id] || {});
    Object.keys(files).forEach(function (f) {
      var m = /^(.*?)(?:-([1-3]))?\.(?:png|jpg|jpeg|webp)$/.exec(f);
      if (!m) return;
      if (m[2] && m[1] === key) out[m[2]] = f;
      else if (!m[2] && m[1] === key && !out[1]) out[1] = f;
    });
    return out;
  }

  // The 1 to 3 cards to show for a team from the active set: its own, else
  // the set's default cards, else none.
  function cards(team) {
    var id = active('sets');
    if (!id) return [];
    var s = slots(id, slug(team));
    if (!Object.keys(s).length) s = slots(id, 'default');
    return ['1', '2', '3'].filter(function (n) { return s[n]; }).map(function (n) { return url('sets', id, s[n]); });
  }

  DL.assets = {
    start: function () {
      if (timer || !server()) { loaded = true; return; }
      load().then(function () { if (DL.booted && DL.render) DL.render(); });
      timer = setInterval(function () {
        load().then(function (changed) { if (changed && DL.booted && DL.render) DL.render(); });
      }, 5000);
    },
    load: load,
    onChange: function (fn) { listeners.push(fn); },
    index: function () { return index; },
    name: function (kind, id) { return (names[kind + '/' + id] || {}).name || id; },
    active: active,
    logo: logo,
    cards: cards,
    slots: slots,
    url: url,
    slug: slug,
    loaded: function () { return loaded; },
    supported: function () { return supported; },
    empty: function () { return !Object.keys(index.logos).length && !Object.keys(index.sets).length; }
  };
})();
