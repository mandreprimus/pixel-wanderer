#!/usr/bin/env python3
"""Pixel Wanderer's own little web server: the app's folder, for its desktop window (bin/pixel-wanderer, run.py) and for
anything else on this computer that opens it. Listens on this computer alone (127.0.0.1, port PW_PORT or 8810); nothing
outside can reach it unless something on this computer passes it on.

(Where the TV app runs beside it, the TV app serves the same folder itself and opens the world as an overlay, so its music
plays on under it.)

POST /api/log  one line from the page (frame timings), into this server's output (as a user service:
               journalctl --user -u pixel-wanderer)
"""
import mimetypes, os, posixpath, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
PORT = int(os.environ.get("PW_PORT", "8810"))
ROOTS = [HERE] + ([os.path.realpath(os.path.join(HERE, "engine"))] if os.path.isdir(os.path.join(HERE, "engine")) else [])
HIDDEN = ("history", "tests", "tools", "bin", "systemd", ".")      # the app's workings, not its pages
mimetypes.add_type("text/javascript", ".js")


class Handler(BaseHTTPRequestHandler):
    server_version = "pixel-wanderer/1.0"

    def log_message(self, fmt, *args):
        pass

    def resolve(self):
        path = posixpath.normpath(urllib.parse.unquote(self.path.split("?", 1)[0].split("#", 1)[0]))
        parts = [p for p in path.split("/") if p not in ("", ".", "..")] or ["index.html"]
        if parts[0].startswith(HIDDEN):
            return None
        full = os.path.realpath(os.path.join(HERE, *parts))
        # this folder, and the shared engine its engine/ link leads to (~/Apps/Pixel-Engine) - nothing else outside it
        if not any(os.path.commonpath([full, r]) == r for r in ROOTS) or not os.path.isfile(full):
            return None
        return full

    def do_GET(self, head=False):
        full = self.resolve()
        if not full:
            self.send_error(404)
            return
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")           # a change to the world shows on the next open
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_POST(self):
        if self.path.split("?")[0] == "/api/log":
            n = int(self.headers.get("Content-Length") or 0)
            print(self.rfile.read(min(n, 4000)).decode("utf-8", "replace"), flush=True)
            self.send_response(204)
            self.end_headers()
            return
        self.send_error(404)


if __name__ == "__main__":
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
