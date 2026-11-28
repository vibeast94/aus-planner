"""Tiny static server for the Degree Planner.

python -m http.server lets Chrome cache the page, so every edit needed a hard
refresh. This serves the folder with no-store headers instead.
"""
import http.server
import json
import os
import socketserver
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def do_POST(self):
        """POST /refresh -> re-read the term's sections from Banner."""
        if self.path.split("?")[0].rstrip("/") != "/refresh":
            self.send_error(404)
            return
        started = time.time()
        try:
            r = subprocess.run([sys.executable, "fetch_sections.py"], cwd=ROOT,
                               capture_output=True, text=True, timeout=300)
            ok = r.returncode == 0
            payload = {
                "ok": ok,
                "seconds": round(time.time() - started, 1),
                "log": [l for l in (r.stdout or "").strip().splitlines() if l][-4:],
                "error": (r.stderr or "").strip()[-400:],
            }
        except Exception as exc:  # noqa: BLE001 - surface it to the page
            payload = {"ok": False, "error": str(exc)}
        body = json.dumps(payload).encode("utf-8")
        self.send_response(200 if payload.get("ok") else 500)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    os.chdir(ROOT)
    Handler.extensions_map.update({".js": "text/javascript", ".json": "application/json"})
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler) as httpd:
        print(f"Degree Planner on http://127.0.0.1:{PORT}/")
        httpd.serve_forever()
