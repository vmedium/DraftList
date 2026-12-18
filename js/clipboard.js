/* Draft List - copy / paste in the OBS dock
 *
 * In an OBS browser dock on a Mac, Cmd+V, Cmd+C, Cmd+X and Cmd+A do nothing:
 * OBS has no Edit menu to send them to the page. The key presses still reach
 * the page, so when one arrives in a text field and the browser does NOT act
 * on it within a moment, this does the job itself, using the plugin for the
 * system clipboard (POST api/clipboard/read and /write).
 *
 * In a normal browser the built-in behaviour fires first and this stays out
 * of the way. Without the plugin (GitHub Pages) it does nothing.
 */
(function () {
  'use strict';
  var DL = window.DL;
  var WAIT_MS = 90;
  var nativeAt = { paste: 0, copy: 0, cut: 0 };
  ['paste', 'copy', 'cut'].forEach(function (name) {
    document.addEventListener(name, function () { nativeAt[name] = Date.now(); }, true);
  });

  function isTextField(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && /^(text|search|url|tel|email|)$/.test(el.getAttribute('type') || '');
  }

  function api(path, body) {
    return fetch('api/clipboard/' + path, { method: 'POST', headers: { 'X-DraftList': '1' }, body: body || '' });
  }

  // Put text in at the cursor, replacing the selection, and tell the page.
  function insert(el, text) {
    if (el.tagName !== 'TEXTAREA') text = text.replace(/[\r\n]+/g, ' ');
    var start = el.selectionStart, end = el.selectionEnd;
    if (el.maxLength > 0) text = text.slice(0, Math.max(0, el.maxLength - (el.value.length - (end - start))));
    el.focus();
    el.setRangeText(text, start, end, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function selected(el) { return el.value.slice(el.selectionStart, el.selectionEnd); }

  document.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (!DL.sync || DL.sync.mode !== 'server') return;
    var el = e.target, key = (e.key || '').toLowerCase();
    if (!isTextField(el) || 'vcxa'.indexOf(key) < 0 || key.length !== 1) return;
    var at = Date.now();
    setTimeout(function () {
      if (document.activeElement !== el) return;
      if (key === 'v') {
        if (nativeAt.paste >= at) return; // the browser pasted
        api('read').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
          if (j && j.ok && j.text && document.activeElement === el) insert(el, j.text);
        }, function () {});
      } else if (key === 'c' || key === 'x') {
        if (nativeAt[key === 'c' ? 'copy' : 'cut'] >= at) return;
        var text = selected(el);
        if (!text) return;
        api('write', text).then(function (r) {
          if (r.ok && key === 'x' && document.activeElement === el) insert(el, '');
        }, function () {});
      } else if (key === 'a') {
        if (el.value && !(el.selectionStart === 0 && el.selectionEnd === el.value.length)) el.select();
      }
    }, WAIT_MS);
  }, true);
})();
