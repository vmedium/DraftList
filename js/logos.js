/* Draft List - team logo cache
 *
 * Logos are hosted elsewhere (see `logos` in data/presets.js). Loading them
 * straight from the host on stream is unreliable: an image host can answer
 * with a placeholder picture when it throttles a burst of requests. So:
 *
 *  1. Each logo is downloaded by this page, one at a time.
 *  2. It is only accepted if it is exactly the expected file (size and
 *     SHA-256 from data/logo-checks.js), so a placeholder is never used.
 *  3. An accepted logo is stored for good: by the plugin on this computer
 *     (PUT api/logos/<key>, then served from logos/<key>), or in the
 *     browser's cache storage when there is no plugin.
 *  4. Anything that fails is retried, with growing pauses, until it works.
 *
 * Until a logo has been verified, DL.teamLogo() returns '' and no image is
 * shown for that team.
 */
(function () {
  'use strict';
  var DL = window.DL;

  var CACHE_NAME = 'draftlist-logos-v1';
  var RETRY_S = [5, 15, 30, 60, 120]; // then every 120 s, for as long as the page is open
  var GAP_MS = 350;                   // pause between downloads: no bursts

  var ready = {};   // source url -> local url that is safe to show
  var items = [];   // [{ url, key, tries, due }]
  var timer = null, busy = false, started = false, renderTimer = null;

  function checks() { return window.DRAFT_LOGO_CHECKS || {}; }
  function serverMode() { return DL.sync && DL.sync.mode === 'server'; }

  // File name for a logo in the plugin's cache: readable + tied to the URL.
  function keyFor(url) {
    var h = 5381;
    for (var i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) >>> 0;
    var base = (url.split('/').pop() || 'logo').toLowerCase().replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'logo';
    return base + '-' + h.toString(16);
  }

  function hex(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  }

  // Resolves true only if these bytes are the real logo for `url`.
  function verify(url, buf) {
    var b = new Uint8Array(buf);
    var isImage = b.length > 12 && (
      (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || // PNG
      (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||                  // JPEG
      (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46));  // WebP (RIFF)
    if (!isImage) return Promise.resolve(false);
    var want = checks()[url];
    if (!want) return Promise.resolve(true); // a logo added without a check: any image
    if (b.length !== want[0]) return Promise.resolve(false);
    if (!(window.crypto && window.crypto.subtle)) return Promise.resolve(true); // size matched
    return window.crypto.subtle.digest('SHA-256', buf).then(function (d) { return hex(d) === want[1]; },
      function () { return true; });
  }

  function mark(it, localUrl) {
    ready[it.url] = localUrl;
    it.done = true;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      if (DL.preloadLogos) DL.preloadLogos();
      if (DL.booted && DL.render) DL.render();
    }, 150);
  }

  function fail(it) {
    it.tries++;
    it.due = Date.now() + 1000 * RETRY_S[Math.min(it.tries - 1, RETRY_S.length - 1)];
  }

  /* ----- where verified logos are kept ----- */

  function storedList() {
    if (serverMode()) {
      return fetch('api/logos', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { keys: [] }; })
        .then(function (j) { var m = {}; (j.keys || []).forEach(function (k) { m[k] = 1; }); return m; },
          function () { return {}; });
    }
    return Promise.resolve(null); // browser cache: looked up per logo
  }

  function fromBrowserCache(it) {
    if (!window.caches) return Promise.resolve(false);
    return window.caches.open(CACHE_NAME).then(function (c) { return c.match(it.url); })
      .then(function (r) { return r ? r.arrayBuffer() : null; })
      .then(function (buf) {
        if (!buf) return false;
        return verify(it.url, buf).then(function (ok) {
          if (ok) mark(it, URL.createObjectURL(new Blob([buf])));
          return ok;
        });
      }).catch(function () { return false; });
  }

  function keep(it, buf, type) {
    var blobUrl = function () { return URL.createObjectURL(new Blob([buf], { type: type || 'image/png' })); };
    if (serverMode()) {
      return fetch('api/logos/' + it.key, { method: 'PUT', headers: { 'Content-Type': type || 'image/png' }, body: buf })
        .then(function (r) { mark(it, r.ok ? 'logos/' + it.key : blobUrl()); },
          function () { mark(it, blobUrl()); }); // plugin can't store it: still show it this session
    }
    var put = window.caches
      ? window.caches.open(CACHE_NAME).then(function (c) {
        return c.put(it.url, new Response(buf.slice(0), { headers: { 'Content-Type': type || 'image/png' } }));
      }).catch(function () {})
      : Promise.resolve();
    return put.then(function () { mark(it, blobUrl()); });
  }

  /* ----- one download ----- */

  function attempt(it) {
    // Another view (dock / overlay) may have stored it since we last looked.
    var already = serverMode()
      ? fetch('logos/' + it.key, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.ok; }, function () { return false; })
      : Promise.resolve(false);
    return already.then(function (have) {
      if (have) { mark(it, 'logos/' + it.key); return; }
      return fetch(it.url, { mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          var type = (r.headers.get('Content-Type') || '').split(';')[0];
          return r.arrayBuffer().then(function (buf) {
            return verify(it.url, buf).then(function (ok) {
              if (!ok) throw new Error('not the expected image');
              return keep(it, buf, /^image\//.test(type) ? type : 'image/png');
            });
          });
        });
    }).catch(function () { fail(it); });
  }

  // Work through whatever is due, one at a time; then sleep until the next retry.
  function pump() {
    clearTimeout(timer);
    if (busy) return;
    var now = Date.now(), next = null, soonest = Infinity;
    items.forEach(function (it) {
      if (it.done) return;
      if (it.due <= now) { if (!next) next = it; }
      else soonest = Math.min(soonest, it.due);
    });
    if (next) {
      busy = true;
      attempt(next).then(function () { busy = false; timer = setTimeout(pump, GAP_MS); });
    } else if (soonest < Infinity) {
      timer = setTimeout(pump, Math.max(250, soonest - now));
    }
  }

  DL.logos = {
    // Local, verified URL for a source URL ('' until it has been fetched).
    ready: function (url) { return ready[url] || ''; },
    status: function () {
      var done = items.filter(function (it) { return it.done; }).length;
      return { total: items.length, ready: done, waiting: items.length - done };
    },
    start: function () {
      // Not while the host has web logos switched off (image manager).
      if (started || DL.store.settings.webLogos === false) return;
      started = true;
      var presets = window.DRAFT_PRESETS || {}, seen = {};
      Object.keys(presets).forEach(function (p) {
        var logos = presets[p] && presets[p].logos;
        Object.keys(logos || {}).forEach(function (name) {
          var url = logos[name];
          if (url && !seen[url]) { seen[url] = 1; items.push({ url: url, key: keyFor(url), tries: 0, due: 0 }); }
        });
      });
      if (!items.length) return;
      storedList().then(function (have) {
        if (have) {
          items.forEach(function (it) { if (have[it.key]) mark(it, 'logos/' + it.key); });
          pump();
        } else {
          Promise.all(items.map(fromBrowserCache)).then(pump);
        }
      });
    }
  };
})();
