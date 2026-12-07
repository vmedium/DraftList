# Draft List: Roadmap

Where this goes after the demo. Phases are ordered by value per effort. Each phase should ship something usable on stream by itself.

| Phase | What | Main win |
| --- | --- | --- |
| 1 | Static page (this demo) | Works today, zero install |
| 2 | Local companion server | One shared state for overlay + controller, phone control, no OBS Interact |
| 3 | OBS integration | Control from inside OBS, scene automation, eventually a native plugin |
| Later | Ingestion, history, randomizer visuals, formats, hotkeys, exports | Less typing, more trust, smoother ops |

---

## Phase 1: Static page (now)

- Vanilla HTML/CSS/JS, no build, no dependencies; works from `file://` and GitHub Pages.
- Inline editing directly in the list; Filling → Assigning phases.
- State + settings in `localStorage`; per-row timestamps and an append-only event log.
- CSV export, JSON export/import, Clear list.
- Team lists as data presets (`data/presets.js`: NFL, NBA, MLB, NHL), editable in settings.
- Optional "Randomize teams" (off by default) with confirm and logged shuffle time.
- In-memory undo (Ctrl/Cmd+Z, cleared on reload) and keyboard shortcuts (S, P, E/Enter, T, G, D).

**Known limits**
- Storage is per browser. OBS's Browser Source does not see what you typed in Chrome, so you have to use Interact or move data with JSON export/import.
- One device at a time; no phone control.
- `localStorage` can be cleared by the browser; export after each break.

---

## Phase 2: Local companion server (done, as part of the OBS plugin)

A small app on the streaming computer that is the single source of truth.

```
                 ┌───────────────────────────────┐
 OBS Browser ───►│  /overlay   (read-only view)  │
 Source          │                               │
 Laptop / phone ►│  /control   (editor UI)       │◄── state.json / draft.db
 (LAN)           │  /api, /ws  (WebSocket / SSE) │
                 └───────────────────────────────┘
                   http://localhost:PORT
```

**Pages**
- `http://localhost:PORT/overlay`: what OBS points at. Render only, transparent background, no controls. Supports `?scene=` / `?overlay=` params.
- `http://localhost:PORT/control`: the editor (same inline editing UX), usable from the laptop or from a phone/tablet on the LAN.
- Reuse the Phase 1 renderer and CSS so the look stays the same.

**Live updates**
- Server holds the state; clients send small edit commands (`setCell`, `setPhase`, `assignTeam`, ...).
- Server applies them, appends to the event log, and broadcasts over WebSocket (SSE as a fallback).
- Monotonic `version` number on state; clients ignore stale updates and resync if they fall behind.

**Persistence**
- v2.0: atomic writes to a JSON file (write temp file, then rename) on every change, plus rolling backups.
- v2.1: SQLite (`breaks`, `spots`, `events`) when history across streams matters.
- Event log is append-only and is the audit trail; current state can be rebuilt from it.

**Exports**
- CSV per break (rows + timestamps), CSV of the event log, JSON full dump. Download from `/control`.

**LAN access + PIN**
- Bind to `0.0.0.0` only when "Allow LAN control" is on; default localhost only.
- `/control` requires a short PIN (shown on the streaming computer, stored hashed); session cookie after entry.
- `/overlay` is read-only and needs no PIN.
- Show the LAN URL + QR code on the desktop control page for quick phone pairing.

**Multiple overlays / scenes**
- Several named overlays (e.g. "Draft list", "Recent sale ticker", "Totals"), each with its own settings and its own `/overlay/<name>` URL, all reading the same break.
- Multiple breaks saved; one marked "live".

**Reconnect handling**
- Clients auto-reconnect with backoff; on reconnect, fetch a full snapshot, then resume deltas.
- Controller shows a clear "offline / reconnecting" banner and queues edits briefly, or blocks editing until reconnected (pick one; blocking is safer).
- Overlay keeps showing the last good state while disconnected (never goes blank on stream).

**Packaging**
- Node: single binary via `pkg` / Node SEA, or `bun build --compile`. Python: PyInstaller.
- Optional tray app (start/stop, open control page, show LAN URL/PIN, open data folder).
- macOS and Windows builds; code-signing later.

**Auto-start**
- Option to launch at login (macOS LaunchAgent, Windows Startup / Task Scheduler).
- Fixed default port with fallback if it's busy; show the chosen port in the tray.

---

## Phase 3: OBS integration (in progress: macOS plugin with source + dock in `obs-plugin/`; Windows build and signing still to do)

Steps, cheapest first.

1. **Custom Browser Dock (cheap win).** In OBS: *Docks → Custom Browser Docks*, URL `http://localhost:PORT/control`. Controller lives inside OBS, no Interact needed. Zero code beyond Phase 2.
2. **obs-websocket (built into OBS 28+).** The companion server connects to OBS to:
   - switch scenes or show/hide sources on phase change (e.g. show list during Filling, show "Teams" scene during Assigning),
   - trigger a stinger or media source on each sale,
   - read the current scene to auto-pick an overlay.
3. **Native OBS plugin.** C/C++ plugin that bundles the server and adds a Qt dock (or an obs-browser dock) plus a custom source type.

**Companion app vs native plugin**

| | Companion app (+ dock + obs-websocket) | Native OBS plugin |
| --- | --- | --- |
| Install | Separate app, simple | One install inside OBS |
| Phone / LAN control | Easy | Possible but awkward |
| Dev effort | Low (web stack) | High (C/C++, Qt, per-OS builds) |
| OBS version breakage | Rare (stable websocket API) | Must track OBS releases |
| Works without OBS | Yes (other streaming apps, browser) | No |

Recommendation: do steps 1 and 2. Only build the native plugin if install friction becomes the main complaint.

---

## Later ideas

- **Whatnot data ingestion.** Fill buyer/price automatically from Whatnot sales *if and when* a supported path exists. We are **not** assuming a public API. Options to evaluate: official API/partner access, seller CSV/order exports after the show, manual paste/import. No scraping that violates terms.
- **Buyer history across streams.** Spots bought, spend, teams received; repeat-buyer callouts (opt-in, tasteful).
- **Spin wheel / randomizer visual** with a verifiable seed: publish a seed hash before the randomize, reveal the seed after, so viewers can check the result was not rigged.
- **Break formats.** Pick-your-team, random team, divisions, hit draft, tiered spots, and more leagues/sports as presets.
- **Templates / themes.** Save and share named looks; per-show presets.
- **Stream Deck / external hotkeys.** Next spot, mark sold, switch phase, undo, triggered from a Stream Deck plugin or HTTP actions against the companion server (v1 only has in-page shortcuts).
- **Audit / export for shipping and payouts.** Per-buyer packing lists in shipping order, revenue summaries, CSV for accounting.
- **Persistent undo / redo** built from the event log (v1 undo is in memory only).

---

## Data model

Draft for Phase 2. Phase 1 stores a subset of this in `localStorage`. All timestamps are ISO 8601 UTC.

**Break**
```
id, title, createdAt, startedAt?, endedAt?
phase: "filling" | "assigning" | "done"
teamListId (or embedded teamList snapshot)
saleTypes: string[]
currency: "$"
settingsRef / overlay settings
spots: Spot[]
events: Event[]
```

**Spot / Row**
```
index (1-based spot number)
buyer: string | null
saleType: string | null
price: number | null          // see open question on fees/tax
team: string | null
soldAt: ISO | null            // first time buyer or price set; never overwritten
updatedAt: ISO | null
teamAssignedAt: ISO | null
status (future): "open" | "sold" | "voided" | "refunded"
```

**SaleType**
```
id, label ("Spin 2 Pick 1", "Stash or Pass"; a regular sale has no type), short label?, color?
```

**TeamList preset**
```
id ("nfl"), name ("NFL (32)"), teams: string[]
(future: abbreviations, divisions, logos)
```

**Event (append-only log)**
```
t: ISO, row: number | null, field: string, from: any, to: any
(future: id, actor/device, breakId, type e.g. "edit" | "shuffle" | "clear" | "phase")
```

---

## Open questions for the host

Decisions needed before Phase 2 locks the data model.

1. **Refunds / voided spots.** How is a voided or refunded spot shown? Removed, struck through, re-sold? Does it keep its original `soldAt`?
2. **Ties / mistakes.** If two people think they won a spot, what's the rule, and do we need a "disputed" status?
3. **Multiple buyers per spot.** Can a spot be split (two buyers sharing one team)?
4. **One buyer, many spots.** Common. Should the list group or highlight them, and do totals need per-buyer sums?
5. **Team re-draws.** Is a re-randomize ever allowed? If so, keep both results in the log and show only the latest?
6. **Price.** Hammer price only, or including fees/tax/shipping? Whatnot's fees: track them at all?
7. **Timezone.** Store UTC (planned), but display in which zone: streamer's local time, or always ET?
8. **What are timestamps for?** Disputes ("I bought first"), payouts, shipping order, analytics? This decides how precise and tamper-evident they need to be.
9. **Sale order vs spot number.** Is spot # always the sale order, or can the host fill spots out of order?
10. **Data retention.** How long to keep buyer handles and history, and who can see exports?
11. **Multiple operators.** Will a moderator edit from a phone while the host edits on the laptop? (Affects conflict handling in Phase 2.)
12. **Spot count.** Always one spot per team, or formats with more/fewer spots than teams?
