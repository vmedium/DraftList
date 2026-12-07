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
Everything else is a static file from the repository root.
"""
import json
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE_FILE = os.path.join(ROOT, "tools", ".devstate.json")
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
        return super().do_GET()

    def do_PUT(self):
        if self.path.split("?")[0] != "/api/state":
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
