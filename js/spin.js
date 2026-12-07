/*
 * spin.js: team reveals ("Assigning spot for <buyer>") and the activity log text.
 *
 * A spin lives in state.spin, so every view (OBS overlay, dock, browser) shows
 * the same reveal. Each reel has a start time; views animate from that time,
 * so a page that loads mid-spin joins at the right point. Only editor views
 * (never the overlay) advance a spin: DL.spinTick() runs on a timer there.
 *
 * Kinds, from the row's sale type:
 *  - single: one reel; when it stops the team is assigned.
 *  - s2p1  ("Spin 2 Pick 1"): reel 1, then reel 2, then the host clicks the
 *          team the buyer picked.
 *  - stash ("Stash or Pass"): one reel, then Stash (keep it) or Pass. One
 *          pass only: the next spin (never the passed team) is final and is
 *          assigned automatically.
 */
(function () {
  'use strict';

  var DL = window.DL;

  DL.SPIN_MS = 2800;      // one reel, start to stop
  DL.SPIN_GAP_MS = 700;   // pause between reel 1 and reel 2
  DL.SPIN_HOLD_MS = 3500; // reveal stays up after the team is assigned

  DL.spinKind = function (saleType) {
    var t = String(saleType || '').toLowerCase();
    if (/spin\s*2/.test(t)) return 's2p1';
    if (/stash/.test(t)) return 'stash';
    return 'single';
  };

  DL.spinLabel = function (kind) {
    return kind === 's2p1' ? 'Spin 2, pick 1' : kind === 'stash' ? 'Spin (stash or pass)' : 'Spin for a team';
  };

  function randInt(n) {
    var c = window.crypto;
    if (c && c.getRandomValues) {
      var buf = new Uint32Array(1), lim = Math.floor(0x100000000 / n) * n;
      do { c.getRandomValues(buf); } while (buf[0] >= lim);
      return buf[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  // Teams not assigned to any other spot, minus `exclude`.
  function pool(row, exclude) {
    var st = DL.store.state, used = {};
    st.rows.forEach(function (r, i) { if (r.team && i !== row) used[r.team.toLowerCase()] = 1; });
    (exclude || []).forEach(function (t) { used[t.toLowerCase()] = 1; });
    return st.teams.filter(function (t) { return !used[t.toLowerCase()]; });
  }

  function iso(ms) { return new Date(ms).toISOString(); }

  function spinnerName(row) {
    var r = DL.store.state.rows[row];
    return (r && r.buyer) || ('spot ' + (row + 1));
  }

  // Start a reveal for one row. Returns an error message or ''.
  DL.startSpin = function (row) {
    var st = DL.store.state, r = st.rows[row];
    if (!r) return 'No such spot.';
    if (st.spin && st.spin.status !== 'done') return 'Another reveal is still running.';
    var kind = DL.spinKind(r.saleType);
    var options = pool(row);
    if (!options.length) return 'No teams left to spin.';
    var team = options[randInt(options.length)];
    var now = Date.now();
    st.spin = {
      id: now.toString(36) + randInt(1e6).toString(36),
      row: row,
      buyer: r.buyer || '',
      kind: kind,
      reels: [{ team: team, t: iso(now) }],
      passes: [],
      status: 'spinning',
      choice: '',
      doneAt: null
    };
    DL.logEvent({ t: iso(now), row: row + 1, field: 'spin', kind: kind, buyer: r.buyer || '', to: team });
    DL.saveState();
    return '';
  };

  function reelDone(reel, now) { return now >= Date.parse(reel.t) + DL.SPIN_MS; }

  function assign(sp, team, how) {
    var now = Date.now();
    DL.setField(sp.row, 'team', team, { raw: true, noSave: true, source: how });
    sp.choice = team;
    sp.status = 'done';
    sp.doneAt = iso(now);
  }

  // Advance the active spin if a reel has stopped. Safe to call often.
  DL.spinTick = function () {
    var st = DL.store.state, sp = st.spin;
    if (!sp || DL.readOnly) return false;
    var now = Date.now(), last = sp.reels[sp.reels.length - 1], changed = false;
    if (sp.status === 'spinning' && reelDone(last, now)) {
      if (sp.kind === 'single') {
        assign(sp, last.team, 'spin');
        changed = true;
      } else if (sp.kind === 's2p1' && sp.reels.length === 1) {
        var opts = pool(sp.row, [last.team]);
        if (!opts.length) { sp.status = 'choose'; } else {
          var team2 = opts[randInt(opts.length)];
          sp.reels.push({ team: team2, t: iso(now + DL.SPIN_GAP_MS) });
          DL.logEvent({ t: iso(now), row: sp.row + 1, field: 'spin2', buyer: sp.buyer, to: team2 });
        }
        changed = true;
      } else if (sp.kind === 'stash' && sp.passes.length) {
        // Only one pass: the spin after a pass is final.
        DL.logEvent({ t: iso(now), row: sp.row + 1, field: 'stash', buyer: sp.buyer, to: last.team, final: true });
        assign(sp, last.team, 'after pass');
        changed = true;
      } else {
        sp.status = 'choose';
        changed = true;
      }
    } else if (sp.status === 'done' && sp.doneAt && now >= Date.parse(sp.doneAt) + DL.SPIN_HOLD_MS) {
      st.spin = null;
      changed = true;
    }
    if (changed) DL.saveState();
    return changed;
  };

  // Spin 2 Pick 1: the host clicks the team the buyer chose.
  DL.spinPick = function (team) {
    var sp = DL.store.state.spin;
    if (!sp || sp.status !== 'choose') return;
    var spun = sp.reels.map(function (r) { return r.team; });
    if (spun.indexOf(team) < 0) return;
    DL.logEvent({ t: DL.nowISO(), row: sp.row + 1, field: 'pick', buyer: sp.buyer, from: spun.join(' / '), to: team });
    assign(sp, team, 'pick');
    DL.saveState();
  };

  // Stash or Pass.
  DL.spinStash = function () {
    var sp = DL.store.state.spin;
    if (!sp || sp.status !== 'choose') return;
    var team = sp.reels[sp.reels.length - 1].team;
    DL.logEvent({ t: DL.nowISO(), row: sp.row + 1, field: 'stash', buyer: sp.buyer, to: team });
    assign(sp, team, 'stash');
    DL.saveState();
  };

  DL.spinPass = function () {
    var sp = DL.store.state.spin;
    if (!sp || sp.status !== 'choose') return '';
    var passed = sp.reels[sp.reels.length - 1].team;
    if (sp.passes.length) return 'Only one pass.';
    sp.passes.push(passed);
    var opts = pool(sp.row, sp.passes);
    DL.logEvent({ t: DL.nowISO(), row: sp.row + 1, field: 'pass', buyer: sp.buyer, from: passed });
    if (!opts.length) { DL.saveState(); return 'No other teams left: stash or cancel.'; }
    var team = opts[randInt(opts.length)];
    var now = Date.now();
    sp.reels = [{ team: team, t: iso(now) }];
    sp.status = 'spinning';
    DL.logEvent({ t: iso(now), row: sp.row + 1, field: 'spin', kind: sp.kind, buyer: sp.buyer, to: team });
    DL.saveState();
    return '';
  };

  DL.spinCancel = function () {
    var sp = DL.store.state.spin;
    if (!sp) return;
    if (sp.status !== 'done') DL.logEvent({ t: DL.nowISO(), row: sp.row + 1, field: 'spinCancel', buyer: sp.buyer });
    DL.store.state.spin = null;
    DL.saveState();
  };

  /* ---------- activity log text ---------- */

  function q(v) { return v == null || v === '' ? '—' : '"' + v + '"'; }

  DL.describeEvent = function (e) {
    var spot = e.row ? 'Spot ' + e.row : '';
    var who = e.buyer ? ' (' + e.buyer + ')' : '';
    switch (e.field) {
      case 'buyer': return spot + ' buyer ' + q(e.from) + ' → ' + q(e.to) + (e.source ? ' [' + e.source + ']' : '');
      case 'price': return spot + ' price ' + (e.from == null ? '—' : DL.formatPrice(e.from)) + ' → ' + (e.to == null ? '—' : DL.formatPrice(e.to)) + (e.source ? ' [' + e.source + ']' : '');
      case 'saleType': return spot + ' sale type ' + (e.from || DL.STANDARD_LABEL) + ' → ' + (e.to || DL.STANDARD_LABEL) + (e.source ? ' [' + e.source + ']' : '');
      case 'team': return spot + ' team ' + q(e.from) + ' → ' + q(e.to) + (e.source ? ' [' + e.source + ']' : '');
      case 'spin': return spot + who + ' spun ' + q(e.to) + (e.kind === 's2p1' ? ' (Spin 2 Pick 1, first)' : e.kind === 'stash' ? ' (Stash or Pass)' : '');
      case 'spin2': return spot + who + ' second spin ' + q(e.to);
      case 'pick': return spot + who + ' picked ' + q(e.to) + ' from ' + e.from;
      case 'stash': return spot + who + (e.final ? ' got ' + q(e.to) + ' (after pass, final)' : ' stashed ' + q(e.to));
      case 'pass': return spot + who + ' passed on ' + q(e.from);
      case 'spinCancel': return spot + who + ' reveal cancelled';
      case 'phase': return 'Phase ' + e.from + ' → ' + e.to;
      case 'breakName': return 'Break name ' + q(e.from) + ' → ' + q(e.to);
      case 'clear': return 'List cleared (' + e.from + ' sold)';
      case 'teams': return 'Team list changed (' + e.from + ' → ' + e.to + ' teams)';
      case 'shuffle': return 'Shuffled ' + e.to + ' teams';
      case 'import': return 'Imported a list (' + e.to + ' spots)';
      case 'setting': return 'Setting ' + e.key + ': ' + JSON.stringify(e.from) + ' → ' + JSON.stringify(e.to);
      default: return (spot ? spot + ' ' : '') + e.field + ' ' + q(e.from) + ' → ' + q(e.to);
    }
  };

  DL.logToCSV = function () {
    function cell(v) {
      v = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = ['time,break,spot,action,detail'];
    DL.store.state.log.forEach(function (e) {
      lines.push([e.t, cell(DL.store.state.breakName || ''), e.row || '', cell(e.field), cell(DL.describeEvent(e))].join(','));
    });
    return lines.join('\r\n') + '\r\n';
  };
})();
