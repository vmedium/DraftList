#!/usr/bin/env python3
"""
Make the hype animation tuned on this computer the default for everyone.

The transition manager saves its values in the host's own settings. This
copies them into data/hype-defaults.js, which ships with the plugin and the
web page, so every install starts from them.

    python3 tools/save-hype-defaults.py            # from the running OBS plugin
    python3 tools/save-hype-defaults.py --show     # print what would be saved

It reads the running plugin (http://127.0.0.1:4777..4790) and falls back to
the plugin's saved file. Commit data/hype-defaults.js and cut a release for
the change to reach other people.
"""
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "hype-defaults.js")
SAVED = os.path.expanduser("~/Library/Application Support/obs-studio/plugin_config/draftlist/draftlist.json")

HEADER = """/* The hype animation everyone starts with.
 *
 * Written by tools/save-hype-defaults.py from the animation tuned in the
 * transition manager (Option-click "Hype a team"). Empty = the built-in
 * defaults in js/hype.js. A host's own changes are saved on top of this in
 * their settings, and "Reset" in the transition manager comes back to this.
 */
"""


def load_settings():
    for port in range(4777, 4791):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/api/state" % port, timeout=2) as r:
                doc = json.load(r)
            if doc.get("app") == "draftlist" and doc.get("settings"):
                return doc["settings"], "the running plugin (port %d)" % port
        except Exception:
            continue
    with open(SAVED) as fh:
        doc = json.load(fh)
    return doc.get("settings") or {}, SAVED


def current_defaults():
    try:
        with open(OUT) as fh:
            text = fh.read()
        return json.loads(text[text.index("=", text.index("DRAFT_HYPE_DEFAULTS")) + 1:].strip().rstrip(";"))
    except Exception:
        return {}


def main():
    settings, where = load_settings()
    own = settings.get("hypeAnim") or {}
    old = current_defaults()
    # The host's settings hold only what they changed. Lay those changes over
    # the defaults already shipped to get the new full set.
    anim = old.get("anim") or {}
    for piece, phases in own.items():
        for phase, values in (phases or {}).items():
            anim.setdefault(piece, {}).setdefault(phase, {}).update(values or {})
    seconds = settings.get("hypeSeconds") or old.get("seconds") or 8
    data = {"seconds": seconds, "anim": anim}
    text = HEADER + "window.DRAFT_HYPE_DEFAULTS = " + json.dumps(data, indent=2, sort_keys=True) + ";\n"
    changed = ", ".join(sorted(own.keys())) or "none"
    pieces = ", ".join(sorted(anim.keys())) or "none (built-in animation)"
    print("Read from %s" % where)
    print("Changed on this computer: %s" % changed)
    print("Defaults will be: on screen for %s s; pieces with their own values: %s" % (seconds, pieces))
    if "--show" in sys.argv:
        print(text)
        return
    with open(OUT, "w") as fh:
        fh.write(text)
    print("Wrote %s" % os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
