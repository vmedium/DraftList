# Draft List overlay

A minimal, vertical (1080 x 1920) "draft order" list for live-stream card breaks on Whatnot. Each row is one spot in the break: pick number, buyer, sale type (only for specials), price, and (after the randomize) the team that spot got.

The header reads like `Draft Order – Break #465 4X Hobby`. Click the title or the break name on the list to edit it in place (also in **Settings → Session**).

- Plain HTML/CSS/JS. No build step, no frameworks, no CDN, no ES modules.
- Works from disk (`file://`) and on GitHub Pages.
- Everything you type is saved in your browser (`localStorage`) right away and survives a reload.

```
index.html
css/styles.css
js/            app scripts (plain <script src> tags, loaded in order)
data/presets.js  team lists (NFL 32 by default)
.nojekyll      tells GitHub Pages to serve files as-is
```

---

## Quick start

**Option A: open the file.** Double-click `index.html` (or drag it into Chrome/Edge/Firefox).

**Option B: local server** (handy if your browser restricts `file://` storage):

```sh
cd path/to/this/folder
python3 -m http.server 8080
# then open http://localhost:8080
```

The canvas is drawn at 1080 x 1920 and scaled to fit your window, so it previews correctly on a laptop. At a real 1080 x 1920 viewport it renders 1:1.

On first load you'll see a few example sold rows so the layout looks alive. Use **Settings → Data → Clear list** to start fresh.

> Note: `localStorage` is per browser and per origin. `file://`, `http://localhost:8080` and your GitHub Pages URL each keep their own separate data.

---

## Running a break

**Sort order.** The list is sorted by **price, highest first** (default) or by **entry time** (first sold first). Switch in **Settings → Session** or with the **O** key. The `#` column is the position in the current sort. Unsold spots always sit at the bottom.

The header shows the current phase subtly, for example `Filling · 12/32` or `Assigning teams · 5/32`. Switch phases in **Settings → Session** or with the **P** key. The Session section also has **Undo last edit** and (when enabled) **Randomize teams**.

### 1. Filling

As each spot sells, press **E** (or click the next empty row) and enter buyer, Enter, price, Enter. After the price, the row moves to its sorted place and the cursor jumps to the next open spot.

| Column | What to type |
| --- | --- |
| Buyer | Whatnot handle, e.g. `cardking88` |
| Sale type | Leave it as **Default** for a normal auction / buy it now (no chip is shown). Pick a special only when it applies: Spin 2 Pick 1, Stash or Pass (editable list) |
| Price | `45`, `$45`, `45.50`, `45,50`, `1,200` all work. Anything else (letters, minus signs, notes like `45 (2 spots)`) is rejected with a short message and the old value is kept. |

The team column is hidden or dimmed during Filling (setting). Unsold rows show as open slots (`—`). The most recent sale gets a gentle highlight that fades out.

### 2. Assigning

After sell-out, randomize however you normally do (on stream, wheel, cards), then switch to **Assigning** and click each spot's Team cell. It opens a dropdown of the teams that are still left (taken teams are removed, and the header shows how many remain). Picking a team saves it and moves down to the next team cell; from the keyboard, type a letter to jump, then Enter.

**Randomize teams (optional, off by default).** Turn it on in **Settings → Data**. A "Randomize teams" button then appears in **Settings → Session**; it asks for confirmation, shuffles the still-unassigned teams onto rows, and logs the time of the shuffle. Most hosts randomize on camera and type the results in manually, which is why this is off by default.

---

## Inline editing

You type directly in the list. There is no separate form.

- **Click a cell** to edit it. It turns into an input with focus.
- **Enter** saves and moves to the next logical cell.
- **Tab / Shift+Tab** move forward / back between cells.
- **Escape** cancels and restores the previous value.
- **Click away (blur)** saves.
- After saving, the cell goes back to plain text; no input-box styling stays on stream.
- **Sale type** uses a small dropdown from your configured list. Picking with the mouse saves and moves on; from the keyboard, type a letter or use the arrows to choose, then Enter / Tab to save.
- **Price** accepts `$45`, `45.5`, `45.50` and is shown with your currency symbol. Unreadable input is rejected (old value kept).
- **Arrow Up / Down** in a buyer or price cell: same column, previous / next row.

### Keyboard shortcuts

These work when you're not typing in a cell or settings field (the same list is in **Settings → Keyboard shortcuts**).

| Key | Action |
| --- | --- |
| **S** or **Ctrl/Cmd + ,** | Toggle settings |
| **Esc** | Close settings / cancel cell edit |
| **Enter** or **E** | Edit the next open spot (next team cell in Assigning) |
| **Enter / Shift+Enter** (in a cell) | Save, next / previous logical cell |
| **Tab / Shift+Tab** (in a cell) | Save, next / previous cell |
| **P** | Toggle phase (Filling / Assigning) |
| **O** | Toggle sort: price / entry time |
| **Ctrl/Cmd + Z** | Undo last edit (in memory only; cleared on reload) |
| **T** | Toggle the sold-time column |
| **G** | Toggle safe-area guides |
| **D** | Toggle light / dark |

### URL option

`index.html?bg=transparent` forces the transparent preview background for this page load (also `checker`, `dark`, `light`), without changing the saved setting. Useful for a browser layer.

Editor chrome (gear, safe-area guides, canvas outline) stays hidden on page load and appears only after you move the mouse or press a key, so reloading the browser layer shows nothing extra.

---

## Settings overview

Open with the gear button (it fades out when the mouse is idle so it won't show on stream) or the **S** key. All settings save to `localStorage`.

| Section | Highlights |
| --- | --- |
| Canvas | Width / height (default 1080 x 1920) |
| Safe area | Insets in px (defaults: top 220, right 140, bottom 420, left 40, leaving room for Whatnot's right-edge and bottom UI). "Show safe-area guides" draws a dashed outline in the editor only. |
| Box | Fill safe area (default) or fixed width/height, alignment, corner radius, padding, stroke color/width, background color + opacity, optional backdrop blur |
| Theme | Dark (default) / Light. Light: white, light-gray separators, soft near-black text (~#262626). Dark: ~#161616 background, ~#ececec text. Overrides for text, secondary and accent colors |
| Typography | Font family, max and min font size (shrink-to-fit floor), name weight, tabular numerals |
| Header | Title (default "Draft Order"), show/hide header, show/hide phase/progress counter |
| Columns | Show/hide #, sale type, price, team; currency symbol |
| Session | Phase, sort order, break name, stats, undo, randomize |
| Data | Preset picker, editable team list, special sale types list, randomize toggle, Clear list, exports/imports |
| Preview | Editor background: checkerboard / dark / light / transparent (transparent = what a browser layer needs) |
| Extras | Highlight latest sale, row zebra on/off, footer with total revenue and spots open |
| Testing | **Add one record** (fake sale in the next open spot), **Auto fill** (fill every open spot with fake sales, ~45s apart), **Reset** (clear the list, with confirm) |
| Reset | Restore all settings to defaults (your list data is untouched) |

**Sizing rule:** the list always shows every row (one per team) and never scrolls or paginates. Rows divide the box height evenly and font size is derived from row height, clamped between your min and max.

---

## Team lists and presets

The row count equals the number of teams in the active list. Presets live in `data/presets.js`:

```js
window.DRAFT_PRESETS = {
  nfl: { name: "NFL (32)", teams: ["Arizona Cardinals", "Atlanta Falcons", /* ... */] },
  // add more here
};
```

Presets that ship: **NFL (32)**, **NBA (30)**, **MLB (30)**, **NHL (32)**.

**To add a league**, add another key with a `name` and a `teams` array, save, and reload. It shows up in the preset picker:

```js
  mls: { name: "MLS (29)", teams: ["Atlanta United", "Austin FC", /* ... */] },
```

**One-off custom list:** in **Settings → Data**, paste one team per line into the team list box and click **Apply**. You'll be asked to confirm if this changes the row count while the list has data, or if some spots already have teams that aren't in the new list. Those assignments are then cleared, and each clear is logged. A team that isn't in the active list is flagged in red, the same way as a duplicate.

---

## Timestamps, log, and exports

Every row keeps:

| Field | Meaning |
| --- | --- |
| `soldAt` | First time a buyer or price was entered. Later edits don't change it, even if the row is emptied and refilled. Undo restores the earlier value. |
| `updatedAt` | Last edit to the row |
| `teamAssignedAt` | When a team was set |

Every edit is also added to an **event log** (`{ t, row, field, from, to }`, ISO timestamps) that is never rewritten.

Timestamps stay off the on-stream view. Hover a row to see them in a tooltip, or turn on the timestamp column in the editor.

**Settings → Data:**

- **Export CSV:** one line per row in the current sort order (`pick` = position, `spot` = entry slot), including timestamps. Good for spreadsheets, shipping, payouts.
- **Export JSON:** full state (rows, settings, event log). Use it as a backup or to move between browsers.
- **Import JSON:** restore a previous export.
- **Clear list:** empties all rows after you confirm. Export first if you need the record.

If the saved list in `localStorage` ever can't be read, the page starts with an empty list (not the demo) and shows a message. The unreadable data is copied to a backup key named `draftlist.state.v1.corrupt-<timestamp>`.

---

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (files at the repo root, including `.nojekyll`).
2. Repo **Settings → Pages**.
3. Source: **Deploy from a branch**. Branch: **main**, folder: **/ (root)**. Save.
4. After a minute the page is live at `https://<user>.github.io/<repo>/`.

---

## Using it in OBS

**Recommended: the Draft List OBS plugin** (macOS, in [`obs-plugin/`](obs-plugin/README.md)). After installing it:

1. In a scene, **+ → Draft List** adds the overlay (1080 × 1920, transparent, display only).
2. **Docks → Draft List** opens the editor inside OBS. Type there; the overlay updates right away.
3. The list is saved by the plugin, so it survives restarts.

**Without the plugin** (any OS): add a **Browser** source with your GitHub Pages URL plus `?view=overlay`, at 1080 × 1920. Note that OBS's browser keeps its own storage, so data typed in Chrome won't show there; type into the source with right-click → **Interact** (open it without `?view=overlay` to get the editor).

### Views

| URL | What it shows |
| --- | --- |
| `index.html` or `?view=control` | The editor (list + gear/settings) |
| `?view=overlay` | On-stream view: list only, transparent, not clickable, never saves |

When the page is served by the plugin (or `tools/devserver.py`), every view shares one list through the local server. On GitHub Pages or from a file, each browser keeps its own list in localStorage.
