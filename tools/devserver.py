#!/usr/bin/env python3
"""
Development server for Draft List: the same HTTP API the OBS plugin serves,
so the web pages can be worked on in a normal browser without rebuilding the
plugin.

    python3 tools/devserver.py            # http://localhost:4777
    python3 tools/devserver.py 4800       # another port

Then open:
    http://localhost:4777/?view=control   (the editor, what the OBS dock shows)
    http://localhost:4777/?view=overlay   (what the OBS source shows)

API (keep in sync with obs-plugin/src/server.cpp):
    GET  /api/state   -> {"app":"draftlist","rev":N,"clientId":..,"settings":{..}|null,"state":{..}|null}
    PUT  /api/state   <- {"clientId":..,"settings":{..},"state":{..}}  -> {"ok":true,"rev":N}
    GET  /api/events  -> text/event-stream; each change sends the full document as one "data:" line
    GET/PUT /api/breaks/<id>  one archived break per file
    GET /api/logos, PUT /api/logos/<key>, GET /logos/<key>  verified team logo cache
    POST /api/open?view=...   open that page in the system browser
    POST /api/clipboard/read|write  clipboard for the dock (needs header X-DraftList: 1)
    POST /api/marquee  the marquee strip page reports its size, position and speed
    GET /api/assets, PUT|DELETE /api/assets/<kind>/<folder>/<file>, DELETE /api/assets/<kind>/<folder>,
    GET /assets/<kind>/<folder>/<file>                          the host's logos and hype cards
    GET /api/hype, PUT|DELETE /api/hype/<key>, GET /hype/<key>  (the old flat card store; no longer used by the page)
Everything else is a static file from the repository root.
"""
import json
import os
import re
import webbrowser
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE_FILE = os.path.join(ROOT, "tools", ".devstate.json")
BREAKS_DIR = os.path.join(ROOT, "tools", ".devbreaks")
LOGOS_DIR = os.path.join(ROOT, "tools", ".devlogos")
HYPE_DIR = os.path.join(ROOT, "tools", ".devhype")
ASSETS_DIR = os.path.join(ROOT, "tools", ".devassets")
ASSET_FILE = r"(logos|sets)/([a-z0-9-]{1,60})/([a-z0-9-]{1,80}\.(?:png|jpg|jpeg|webp|json))"
MAX_LOGO = 1024 * 1024
DEV_CLIP = ["dev clipboard \U0001F525"]
DEV_MARQUEE = [""]
LOGO_KEY = r"[a-z0-9-]{1,80}"
MAX_BODY = 8 * 1024 * 1024

lock = threading.Condition()
doc = {"app": "draftlist", "rev": 0, "clientId": None, "settings": None, "state": None}


def load():
    global doc
    try:
        with open(STATE_FILE) as f:
            saved = json.load(f)
        if saved.get("app") == "draftlist":
            doc = saved
    except (OSError, ValueError):
        pass


def save():
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(doc, f)
    os.replace(tmp, STATE_FILE)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):  # quieter: skip static files and SSE
        if "/api/state" in self.path and self.command == "PUT":
            sys.stderr.write("PUT /api/state rev=%d\n" % doc["rev"])

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/state":
            with lock:
                return self._json(200, doc)
        if path == "/api/events":
            return self._events()
        if path == "/api/marquee":
            return self._json(200, {"last": DEV_MARQUEE[0]})
        if path == "/api/logos":
            keys = [n for n in (os.listdir(LOGOS_DIR) if os.path.isdir(LOGOS_DIR) else []) if re.fullmatch(LOGO_KEY, n)]
            return self._json(200, {"keys": keys})
        if path == "/api/assets":
            out = {}
            for kind in ("logos", "sets"):
                out[kind] = {}
                kdir = os.path.join(ASSETS_DIR, kind)
                for folder in (sorted(os.listdir(kdir)) if os.path.isdir(kdir) else []):
                    fdir = os.path.join(kdir, folder)
                    if not os.path.isdir(fdir) or not re.fullmatch(r"[a-z0-9-]{1,60}", folder):
                        continue
                    out[kind][folder] = {}
                    for name in sorted(os.listdir(fdir)):
                        if re.fullmatch(r"[a-z0-9-]{1,80}\.(?:png|jpg|jpeg|webp|json)", name):
                            st = os.stat(os.path.join(fdir, name))
                            out[kind][folder][name] = "%d-%d" % (st.st_mtime_ns // 1000000, st.st_size)
            return self._json(200, out)
        m = re.fullmatch("/assets/" + ASSET_FILE, path)
        if m:
            f = os.path.join(ASSETS_DIR, m.group(1), m.group(2), m.group(3))
            if not os.path.exists(f):
                return self._json(404, {"ok": False})
            with open(f, "rb") as fh:
                body = fh.read()
            ctype = ("application/json" if f.endswith(".json") else "image/jpeg" if body[:3] == b"\xff\xd8\xff"
                     else "image/webp" if body[:4] == b"RIFF" else "image/png")
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/api/hype":
            keys = [n for n in (os.listdir(HYPE_DIR) if os.path.isdir(HYPE_DIR) else []) if re.fullmatch(LOGO_KEY, n)]
            stamps = {}
            for n in keys:
                st = os.stat(os.path.join(HYPE_DIR, n))
                stamps[n] = "%d-%d" % (st.st_mtime_ns // 1000000, st.st_size)
            return self._json(200, {"keys": keys, "stamps": stamps})
        m = re.fullmatch(r"/(logos|hype)/(%s)" % LOGO_KEY, path)
        if m:
            f = os.path.join(HYPE_DIR if m.group(1) == "hype" else LOGOS_DIR, m.group(2))
            if not os.path.exists(f):
                return self._json(404, {"ok": False})
            with open(f, "rb") as fh:
                body = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg" if body[:3] == b"\xff\xd8\xff" else "image/png")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path.startswith("/api/breaks/"):
            f = self._break_file(path)
            if not f or not os.path.exists(f):
                return self._json(404, {"ok": False})
            with open(f) as fh:
                return self._json(200, json.load(fh))
        return super().do_GET()

    def _break_file(self, path):
        bid = path[len("/api/breaks/"):]
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", bid):
            return None
        os.makedirs(BREAKS_DIR, exist_ok=True)
        return os.path.join(BREAKS_DIR, bid + ".json")

    def do_POST(self):
        # Clipboard for the dock. The dev server never touches the real
        # clipboard: it keeps its own text so tests can't read or change yours.
        if self.path in ("/api/clipboard/read", "/api/clipboard/write"):
            if self.headers.get("X-DraftList") != "1":
                return self._json(400, {"ok": False})
            if self.path.endswith("/read"):
                return self._json(200, {"ok": True, "text": DEV_CLIP[0]})
            n = int(self.headers.get("Content-Length") or 0)
            DEV_CLIP[0] = self.rfile.read(n).decode("utf-8", "replace") if 0 <= n <= 65536 else ""
            return self._json(200, {"ok": True})
        if self.path == "/api/marquee":
            n = int(self.headers.get("Content-Length") or 0)
            DEV_MARQUEE[0] = self.rfile.read(n).decode("utf-8", "replace") if 0 < n <= 1024 else ""
            return self._json(200, {"ok": True})
        # Same as the plugin: open one of our pages in the system browser.
        if self.path.startswith("/api/open?view="):
            webbrowser.open("http://localhost:%d/?%s" % (self.server.server_address[1], self.path.split("?", 1)[1]))
            return self._json(200, {"ok": True})
        return self._json(404, {"ok": False})

    def do_DELETE(self):
        path = self.path.split("?")[0]
        m = re.fullmatch("/api/assets/" + ASSET_FILE, path)
        if m:
            f = os.path.join(ASSETS_DIR, m.group(1), m.group(2), m.group(3))
            if os.path.exists(f):
                os.remove(f)
            return self._json(200, {"ok": True})
        m = re.fullmatch(r"/api/assets/(logos|sets)/([a-z0-9-]{1,60})", path)
        if m:
            d = os.path.join(ASSETS_DIR, m.group(1), m.group(2))
            if os.path.isdir(d):
                for name in os.listdir(d):
                    os.remove(os.path.join(d, name))
                os.rmdir(d)
            return self._json(200, {"ok": True})
        m = re.fullmatch(r"/api/hype/(%s)" % LOGO_KEY, path)
        if m:
            f = os.path.join(HYPE_DIR, m.group(1))
            if os.path.exists(f):
                os.remove(f)
            return self._json(200, {"ok": True})
        if path.startswith("/api/breaks/"):
            f = self._break_file(path)
            if not f:
                return self._json(400, {"ok": False})
            if os.path.exists(f):
                os.remove(f)
            return self._json(200, {"ok": True})
        return self._json(404, {"ok": False})

    def do_PUT(self):
        path = self.path.split("?")[0]
        m = re.fullmatch("/api/assets/" + ASSET_FILE, path)
        if m:
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if 0 < n <= MAX_BODY else b""
            name = m.group(3)
            if name.endswith(".json"):
                ok = name == "meta.json" and len(body) <= 4096 and body.strip().startswith(b"{")
            else:
                ok = body[:4] in (b"\x89PNG", b"RIFF") or body[:3] == b"\xff\xd8\xff"
            if not ok:
                return self._json(400, {"ok": False})
            d = os.path.join(ASSETS_DIR, m.group(1), m.group(2))
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, name), "wb") as fh:
                fh.write(body)
            return self._json(200, {"ok": True})
        m = re.fullmatch(r"/api/hype/(%s)" % LOGO_KEY, path)
        if m:
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if 0 < n <= MAX_BODY else b""
            if body[:4] not in (b"\x89PNG", b"RIFF") and body[:3] != b"\xff\xd8\xff":
                return self._json(400, {"ok": False})
            os.makedirs(HYPE_DIR, exist_ok=True)
            with open(os.path.join(HYPE_DIR, m.group(1)), "wb") as fh:
                fh.write(body)
            return self._json(200, {"ok": True})
        m = re.fullmatch(r"/api/logos/(%s)" % LOGO_KEY, path)
        if m:
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if 0 < n <= MAX_LOGO else b""
            if body[:4] not in (b"\x89PNG", b"RIFF") and body[:3] != b"\xff\xd8\xff":
                return self._json(400, {"ok": False})
            os.makedirs(LOGOS_DIR, exist_ok=True)
            with open(os.path.join(LOGOS_DIR, m.group(1)), "wb") as fh:
                fh.write(body)
            return self._json(200, {"ok": True})
        if path.startswith("/api/breaks/"):
            f = self._break_file(path)
            n = int(self.headers.get("Content-Length") or 0)
            if not f or n <= 0 or n > MAX_BODY:
                return self._json(400, {"ok": False})
            try:
                body = json.loads(self.rfile.read(n))
            except ValueError:
                return self._json(400, {"ok": False})
            with open(f, "w") as fh:
                json.dump(body, fh)
            return self._json(200, {"ok": True})
        if path != "/api/state":
            return self._json(404, {"ok": False})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            return self._json(413, {"ok": False})
        try:
            body = json.loads(self.rfile.read(n))
            assert isinstance(body, dict) and isinstance(body.get("state"), dict)  # same rule as the plugin
        except (ValueError, AssertionError):
            return self._json(400, {"ok": False})
        with lock:
            doc["rev"] += 1
            doc["clientId"] = body.get("clientId")
            if "settings" in body:
                doc["settings"] = body["settings"]
            if "state" in body:
                doc["state"] = body["state"]
            save()
            lock.notify_all()
            rev = doc["rev"]
        return self._json(200, {"ok": True, "rev": rev})

    def _events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        seen = -1  # first pass sends the current document right away (like the plugin)
        try:
            self.wfile.write(b"retry: 1000\n\n")
            self.wfile.flush()
            while True:
                with lock:
                    lock.wait_for(lambda: doc["rev"] != seen, timeout=15)
                    changed = doc["rev"] != seen
                    seen = doc["rev"]
                    payload = json.dumps(doc) if changed else None
                if payload:
                    self.wfile.write(b"data: " + payload.encode() + b"\n\n")
                else:
                    self.wfile.write(b": ping\n\n")  # keep-alive comment
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4777
    load()
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    print("Draft List dev server on http://localhost:%d  (control: /?view=control, overlay: /?view=overlay)" % port)
    srv.serve_forever()
