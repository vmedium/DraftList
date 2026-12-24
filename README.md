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

On first load you get an empty break on step **1. Setup**: name it, pick the team list, and start selling. To see a full list first, use **Settings → Testing → Load sample break** (32 spots, all sold).

> Note: `localStorage` is per browser and per origin. `file://`, `http://localhost:8080` and your GitHub Pages URL each keep their own separate data.

---

## Running a break

The top bar has the **current break** (click it to switch to another break or start a new one) and **Settings**. Below it, a card walks through the four steps, **1. Setup → 2. Selling → 3. Teams → 4. Wrap up**: click a step to go there; the card says what to do and has that step's buttons. In the dock, the sort control (**Price ↓ / Entry time**) sits in the list's header.

| Step | What you do |
| --- | --- |
| Setup | Name the break, pick the team list, **Start selling** |
| Selling | Log buyer + price for each spot. When the last spot has both, it moves to Teams by itself |
| Teams | Pick or spin a team for each spot. When every spot has one, it moves to Wrap up |
| Wrap up | **Packing list** (opens in your browser, one compact page: sorted by buyer (default) or by team, prices on/off), **Export CSV / log**, **Finish & start new break** |

**Breaks are saved.** Finishing a break archives it (the plugin keeps one file per break next to its settings) and starts the next one in Setup with the number bumped (#465 → #466). **Settings → Breaks** lists every break: open its packing list, or **Open** it to make it the current break again (the one you were on is saved first).


**Sort order.** The list is sorted by **price, highest first** (default) or by **entry time** (first sold first). Switch with the **Price ↓ / Entry time** buttons at the top of the editor, or the **O** key. The `#` column is always the **draft pick** (position by price), and it travels with its row: sorted by entry time, the rows move but each keeps its pick number. Unsold spots always sit at the bottom.

The header shows progress: `12 of 32` sold while filling, `Teams 5 of 32` while assigning. Switch phases in **Settings → Session** or with the **P** key. The Session section also has **Undo last edit** and **Edit next open spot**.

### 1. Filling

As each spot sells, press **E** (or click the next empty row) and enter buyer, Enter, price, Enter. After the price, the row moves to its sorted place and the cursor jumps to the next open spot.

| Column | What to type |
| --- | --- |
| Buyer | Whatnot handle, e.g. `cardking88` |
| Sale type | Leave it as **Random** for a normal auction / buy it now: the buyer gets one random team (a subdued Random chip is shown). Pick a special only when it applies: Spin 2 Pick 1, Stash or Pass (editable list) |
| Price | `45`, `$45`, `45.50`, `45,50`, `1,200` all work. Anything else (letters, minus signs, notes like `45 (2 spots)`) is rejected with a short message and the old value is kept. |

The team column is hidden or dimmed during Filling (setting). Unsold rows show as open slots (`—`). The most recent sale gets a gentle highlight that fades out.

### 2. Assigning

After sell-out, randomize however you normally do (on stream, wheel, cards), then switch to **Assigning** and click each spot's Team cell. It opens a dropdown of the teams that are still left (taken teams are removed, and the header shows how many remain). Picking a team saves it and moves down to the next team cell; from the keyboard, type a letter to jump, then Enter.

**Spins (on-stream reveal).** Each empty team dropdown has a **↻ Spin…** option. It opens a box on stream, "Assigning spot for *buyer*", with team names scrolling vertically and stopping on a random remaining team. What happens next depends on the row's sale type:

| Sale type | Reveal |
| --- | --- |
| Random | One reel; when it stops, that team is assigned. |
| Spin 2 Pick 1 | Reel 1 stops, reel 2 stops, then click the team the buyer picked. |
| Stash or Pass | One reel stops, then **Stash** (keep it) or **Pass**. One pass only: the next spin (never the passed team) is final and is assigned automatically. |

**Randomize all teams** (Settings → Session) fills every spot without a team at once: on stream the team column flicks through about ten reshuffles over two seconds and stops on the result. It asks first, can be undone, and is logged.

The reveal shows the same way in the OBS source, the dock and any browser window. Buttons only appear in the editor. **Cancel** closes it without assigning. Every spin, pick, stash and pass is in the activity log.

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
| **Ctrl/Cmd + Shift + Z** | Redo what Undo took away (also Ctrl + Y) |
| **T** | Toggle the sold-time column |
| **G** | Toggle safe-area guides |
| **D** | Toggle light / dark |

### URL option

`index.html?bg=transparent` forces the transparent preview background for this page load (also `checker`, `dark`, `light`), without changing the saved setting. Useful for a browser layer.

The safe-area guide and canvas outline stay hidden on page load and appears only after you move the mouse or press a key, so reloading the browser layer shows nothing extra.

---

## Break types

Pick the type in **1. Setup**, right under the break name.

| Type | Steps | How it runs |
| --- | --- | --- |
| **Draft Order** | Setup → Selling → Teams → Wrap up | Sell every spot first, then give out teams in draft order |
| **Random Team** | Setup → Selling → Wrap up | Each buyer gets their team right after buying: buyer, price, then the team picker opens |

The next break starts as the same type as the one before it.

A Random Team break shows just **buyer and team** by default. Its price and sale type columns have their own switches under Settings → Look → Columns.

## What's on stream

The **View** row at the top of the dock turns each on-stream piece on or off: **Buyer List** (the list box; the dock keeps showing it so you can work), **Team Board** and **Marquee**. The arrows at the end of the row open a small dialog of sliders with just the **move and size** options: the buyer list's X, Y and Size, the team board's Y, height and logo size, and the marquee's height and whether it sits directly under the board or at its own Y.

## Hype

Turn on **Hype** in the View row and a hype board appears above the list in the dock: every team in two rows, with taken ones dimmed. Click a team that is still available and the stream features it for eight seconds: its logo, its name, "Still on the board", and a card picture. **Stop** takes it down early.

**Transition manager.** Option-click the board's title, "Hype a team", to tune the animation. Each moving piece (panel, card, sheen, logo, name, line) has an **In** and an **Out**, each with a delay, a duration, a curve and one keyframe: where it starts from (In) or ends at (Out), as opacity, scale, move and rotation. A timeline shows every piece's timing; click a lane to edit that piece. **Play** runs it on stream, and with **Replay on change** it replays after each adjustment. You can also set how long a hype stays on screen. The curve can be one of the presets or **Custom curve**, which opens a curve editor: drag its two handles to shape the easing (past the top line for an overshoot).

A host's changes are saved in their own settings. To make a tuned animation the starting point for **everyone**, run `python3 tools/save-hype-defaults.py`: it writes the animation into `data/hype-defaults.js`, which ships with the plugin. Commit that file and cut a release.

**Cards.** Hype shows up to three cards beside the team. With more than one, they sit fanned out and take turns at the front while the hype is up. The cards come from the **card set** chosen on the hype board (one choice for every break). A team with no cards uses the set's "Any team without its own" cards; with none of those either, it shows a plain grey card. Cards are added in the image manager (below).

## Images: logos and cards

Draft List ships with no pictures. The **Images** button beside Settings opens the **image manager** in your normal browser:

- **Import asset pack**: choose (or drop) a `.zip` of logos and cards and everything in it is added. A fresh install says "Upload an asset pack to get started".
- **Hype cards**: any number of card sets (say, one per product). Each team has three spots: click one, or drop a picture on it.
- **Team logos**: one logo per team, in one or more logo packs. A team with no logo in the pack can fall back to the built-in web logo (NFL only); untick that box to use only your own.
- **Use on stream** picks which set or pack OBS shows. **Export asset pack** saves every logo pack and card set as one `.zip` you can keep or pass to someone else.

Pictures are matched to a team by its name. They are kept by the OBS plugin with your other Draft List data, never in the installer and never uploaded anywhere. A pack is a plain zip of the same folders the plugin keeps:

```
logos/<pack>/<team>.png            e.g. logos/nfl/chicago-bears.png
logos/<pack>/meta.json             {"name": "NFL"}
sets/<set>/<team>-1.jpg ... -3.jpg e.g. sets/topps-chrome-2026/chicago-bears-1.jpg
sets/<set>/default-1.jpg           for any team without its own
sets/<set>/meta.json               {"name": "Topps Chrome 2026"}
```

While a team is hyped, the buyer list fades out of the way and returns as the hype leaves; the team board and marquee stay.

## Settings overview

**Settings** (or **S**) has five tabs: **This break**, **All breaks**, **Look**, **Shortcuts**, **Testing**.

**This break tab** (only the break that is open; its name is shown at the top)

| Section | What's there |
| --- | --- |
| Teams | Team list preset (NFL, NBA, MLB, NHL) or your own list |
| Export | Export CSV and Export log (CSV) for this break (file names include the break name, date and time) |
| Activity log | Every edit, spin, pick, stash/pass and settings change with its time, newest first |

**All breaks tab** (everything above a single break)

| Section | What's there |
| --- | --- |
| Breaks | Every saved break: open one again, get its packing list, or delete it |
| Sale types | Special sale types and the default sale type, used by every break |
| Randomize | Off by default. On: adds Spin (random reveal) to the team dropdown and Randomize the rest to the Teams card |
| Backup | Export backup (one JSON file with every saved break and all settings), Import backup |

**Testing tab**: Add one record, Auto fill, Load sample break, Reset list (clears the open break's list, keeps settings and log), Reset everything (like a fresh install).

The **Look** tab ends with **Reset look**, which resets that tab only (breaks and sale types are kept).

**Look tab**

| Section | What's there |
| --- | --- |
| Buyer list | Extra options for the list box (background, outline, corners). Position and size are in **Move & size** (the arrows in the View row) |
| Marquee | Marquee text and speed |
| Header & footer | Title, show header / progress / column labels, footer total and spots open |
| Theme, Typography, Columns, Rows | Dark/light and colours; fonts and size limits; which columns show and **Column spacing** (gap between columns); zebra, separators, latest-sale highlight |
| Canvas | Frame size (1080 × 1920), editor preview background, and the safe area guide (shades where Whatnot draws its buttons and chat; editor only, doesn't move the box) |

**How the buyer list is sized**

- **Size** (Move & size → Buyer list) is the one control: the most width the list may use. The text is sized to fit a full row across it (every column the break will show, the team column included), between the Min and Max font sizes.
- The same Size gives the same text size for **both break types**: the columns counted are the ones any type shows, so a Random Team break (fewer columns) just draws a narrower list.
- There is no height setting. Every spot has to fit eventually, so the height follows from the text size. The text is only held back if the full list would run off the bottom of the frame from where it sits.
- The list is always drawn to fit its content, so there is never empty space after the names.
- **Larger text while the list is short** (on by default): with few spots sold the text is larger, by up to **How much larger at the start** (default 50%), and it eases down to the final size as the list fills. Meanwhile the list shows sold spots plus the next few open ones (*Open spots shown*, default 3) with a "+ N open spots" line. Off: every spot shows at the final size from the start.
- The dock always lists every spot. Dragging Size previews the full-size list on stream.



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

**One-off custom list:** in **Settings → Auction data**, paste one team per line into the team list box and click **Apply**. You'll be asked to confirm if this changes the row count while the list has data, or if some spots already have teams that aren't in the new list. Those assignments are then cleared, and each clear is logged. A team that isn't in the active list is flagged in red, the same way as a duplicate.

---

## Timestamps, log, and exports

Every row keeps:

| Field | Meaning |
| --- | --- |
| `soldAt` | First time a buyer or price was entered. Later edits don't change it, even if the row is emptied and refilled. Undo restores the earlier value. |
| `updatedAt` | Last edit to the row |
| `teamAssignedAt` | When a team was set |

Every edit, spin, pick, stash/pass and settings change is also added to the **activity log** (Settings → Activity log) (`{ t, row, field, from, to }`, ISO timestamps) that is never rewritten.

Timestamps stay off the on-stream view. Turn on the timestamp column in the editor (**T**) to see them.

**Settings → Export & backup:**

- **Export CSV:** one line per row in the current sort order (`break` = break name, `pick` = draft pick by price, `spot` = entry slot), including timestamps. File name like `Break-465-4X-Hobby_2026-12-07_19-30.csv`. Good for spreadsheets, shipping, payouts.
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
| `index.html` or `?view=control` | The editor (list + Settings) |
| `?view=overlay` | On-stream view: list only, transparent, not clickable, never saves |

When the page is served by the plugin (or `tools/devserver.py`), every view shares one list through the local server. On GitHub Pages or from a file, each browser keeps its own list in localStorage.
