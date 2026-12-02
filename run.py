#!/usr/bin/env python3
"""Pixel Wanderer on any computer: starts its little web server and opens it in your web browser.

    python3 run.py          (on Windows: double-click run.py, or "py run.py")

It needs Python 3 and a browser with WebGL2 (any current Chrome, Edge, Firefox or Safari). The server listens on this
computer alone (127.0.0.1) and keeps running while this window is open: close the window (or press Ctrl+C) to stop it.
Enter or Esc in the picture opens its window (settings, the map, the journal, game mode); F11 is full screen.
"""
import os, socket, sys, threading, time, webbrowser, importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pw_server", os.path.join(HERE, "bin", "pw-server.py"))
srv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(srv)


def free_port(start):
    for p in range(start, start + 50):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    raise SystemExit("no free port to serve Pixel Wanderer on")


if __name__ == "__main__":
    port = free_port(int(os.environ.get("PW_PORT", "8810")))
    srv.ThreadingHTTPServer.allow_reuse_address = True
    httpd = srv.ThreadingHTTPServer(("127.0.0.1", port), srv.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % port
    print("Pixel Wanderer is at " + url + "  (close this window or press Ctrl+C to stop it)")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        httpd.shutdown()
