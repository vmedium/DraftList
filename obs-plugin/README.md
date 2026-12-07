# Draft List for OBS (plugin)

The Draft List overlay as an OBS plugin: no browser-source setup, no right-click → Interact.

- **Draft List source.** In a scene, click **+ → Draft List**. It is 1080 × 1920 by default (change it in the source's properties). It shows the list only: transparent, nothing clickable.
- **Draft List dock.** Open it from **Docks → Draft List**. It is the full editor: type sales, assign teams, settings, exports. Changes show on stream right away. In a narrow dock (under 640 px) the editor switches to a compact scrolling list at a readable size; widen the dock to see the full 9:16 preview.
- **Tools → Draft List: open controls in web browser** opens the same editor in your normal browser (useful on a second monitor).
- The list is saved to `~/Library/Application Support/obs-studio/plugin_config/draftlist/draftlist.json`, so quitting OBS mid-break loses nothing.

## How it works

The plugin is a thin wrapper around the same web page that runs on GitHub Pages:

| Piece | What it does |
| --- | --- |
| `src/server.cpp` | Local web server on `127.0.0.1:4777` (next free port up to 4790). Serves the web UI bundled in the plugin and one shared document: `GET/PUT /api/state`, live updates on `GET /api/events` (server-sent events). |
| `src/overlay-source.cpp` | The "Draft List" source: a private OBS Browser Source pointed at `/?view=overlay`. |
| `src/dock.cpp` | The "Draft List" dock: OBS's built-in browser (obs-browser panel) showing `/?view=control`. Falls back to an "Open in web browser" button if the built-in browser is unavailable. |
| `../js/sync.js` | In the page: uses the server when it is there, otherwise the browser's localStorage (GitHub Pages). |

The server only listens on this computer (127.0.0.1); nothing is reachable from the network.

## Build (macOS)

Needs Xcode and CMake (`brew install cmake`). The first configure downloads OBS sources, obs-deps and Qt (~1 GB) into `.deps/`.

```bash
./build-mac.sh            # build
./build-mac.sh install    # build + copy into ~/Library/Application Support/obs-studio/plugins
./build-mac.sh pkg        # build + release/DraftList-<version>.pkg
```

Restart OBS after installing a plugin with C++ changes. Web-only changes don't need a restart: each build writes `version.txt`, and open overlay and dock pages notice the new version within a few seconds and reload themselves (waiting if you're mid-edit). The OBS log (Help → Log Files) shows `[draftlist] serving … on http://127.0.0.1:4777` when it loaded.

Web changes (`index.html`, `css/`, `js/`, `data/` at the repo root) are copied into the plugin on every `build-mac.sh` run. To work on the page without rebuilding, run the dev server with the same API: `python3 tools/devserver.py` and open `http://localhost:4777/?view=control` and `/?view=overlay` (quit OBS first, or use another port: `python3 tools/devserver.py 4800`).

## Install for someone else

- **Mac:** send `release/DraftList-<version>.pkg`. It installs for the current user into `~/Library/Application Support/obs-studio/plugins` (OBS on Apple Silicon only loads plugins from there). It is not signed yet, so macOS will refuse to open it the first time: right-click → Open, or System Settings → Privacy & Security → Open Anyway. Signing + notarizing needs an Apple Developer account ($99/yr).
- If you also used `./build-mac.sh install`, delete `~/Library/Application Support/obs-studio/plugins/draftlist.plugin` so OBS does not load two copies.
- **Windows:** GitHub Actions (`.github/workflows/plugin.yml` at the repo root) builds a zip on every push. Unzip it into `C:\ProgramData\obs-studio\plugins\` so you get `plugins\draftlist\bin\64bit\draftlist.dll`, then restart OBS. The same workflow also builds the Mac `.pkg`; download both from the run's Artifacts. (The template's own workflows in `obs-plugin/.github/` are unused.)

## Notes

- Built against OBS 31.1.1 headers (obs-plugintemplate's buildspec); runs on newer OBS (tested to load on 33.0.3).
- `src/vendor/browser-panel.hpp` is copied from obs-browser (same interface in OBS 31 and 33). `src/vendor/httplib.h` is cpp-httplib (MIT).
- `CMakeLists.txt` drops the AGL framework from Qt's link line, because the macOS 26 SDK no longer ships it.
- License: GPL-2.0-or-later (OBS plugins link libobs).
