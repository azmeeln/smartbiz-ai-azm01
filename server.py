#!/usr/bin/env python3
"""SmartBiz AI — pelayan pembangunan tempatan (stdlib sahaja).

Tujuan:
  * Menghidangkan fail statik (index.html, style.css, script.js).
  * Menjadi proksi same-origin bagi POST /api/enquiry supaya pelayar tidak
    memerlukan CORS ke n8n, dan supaya URL/rahsia webhook tidak masuk ke JS.

Konfigurasi melalui pemboleh ubah persekitaran (JANGAN hardcode):
  SMARTBIZ_UPSTREAM   URL webhook n8n (wajib untuk ujian hujung-ke-hujung)
  SMARTBIZ_SECRET     nilai header X-SmartBiz-Secret (pilihan, untuk produksi)
  SMARTBIZ_PORT       port tempatan (lalai 8787)

Contoh:
  SMARTBIZ_UPSTREAM="https://n8n.example.com/webhook-test/smartbiz-ai-azm01-enquiry" \
  python server.py
"""

import json
import os
import sys
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

UPSTREAM = os.environ.get("SMARTBIZ_UPSTREAM", "").strip()
SECRET = os.environ.get("SMARTBIZ_SECRET", "").strip()
PORT = int(os.environ.get("SMARTBIZ_PORT", "8787"))
MAX_BODY = 20_000
TIMEOUT = 60

ALLOWED_FIELDS = ("name", "email", "enquiry")


class Handler(SimpleHTTPRequestHandler):
    server_version = "SmartBizLocal/1.0"

    def log_message(self, fmt, *args):  # ringkas
        sys.stderr.write("[local] " + (fmt % args) + "\n")

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Allow", "POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/api/"):
            self._send_json(405, {"success": False, "error": "method_not_allowed",
                                  "message": "Hanya POST dibenarkan."})
            return
        super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/enquiry":
            self._send_json(404, {"success": False, "error": "not_found"})
            return

        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            self._send_json(400, {"success": False, "error": "invalid_body",
                                  "message": "Badan permintaan kosong."})
            return
        if length > MAX_BODY:
            self._send_json(413, {"success": False, "error": "payload_too_large",
                                  "message": "Permintaan melebihi had saiz."})
            return

        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"success": False, "error": "invalid_json",
                                  "message": "Badan permintaan bukan JSON yang sah."})
            return

        if not isinstance(data, dict):
            self._send_json(400, {"success": False, "error": "invalid_json"})
            return

        # Validasi server-side minimum (pertahanan berlapis; n8n turut mengesahkan).
        clean = {k: str(data.get(k, "")).strip() for k in ALLOWED_FIELDS}
        if not clean["name"] or not clean["email"] or not clean["enquiry"]:
            self._send_json(400, {"success": False, "error": "invalid_input",
                                  "message": "Nama, e-mel dan pertanyaan wajib diisi."})
            return
        if len(clean["enquiry"]) > 5000:
            self._send_json(400, {"success": False, "error": "invalid_input",
                                  "message": "Pertanyaan melebihi 5000 aksara."})
            return

        if not UPSTREAM:
            self._send_json(503, {"success": False, "error": "upstream_not_configured",
                                  "message": "SMARTBIZ_UPSTREAM belum ditetapkan pada pelayan proksi."})
            return

        req = urllib.request.Request(
            UPSTREAM,
            data=json.dumps(clean).encode("utf-8"),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        if SECRET:
            req.add_header("X-SmartBiz-Secret", SECRET)

        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                body = resp.read().decode("utf-8", "replace")
                status = resp.status
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            status = exc.code
        except Exception as exc:
            self.log_message("upstream error: %s", exc)
            self._send_json(502, {"success": False, "error": "upstream_error",
                                  "message": "Tidak dapat menghubungi perkhidmatan analisis."})
            return

        try:
            payload = json.loads(body)
        except Exception:
            payload = {"success": False, "error": "invalid_upstream_response",
                       "message": "Respons perkhidmatan analisis tidak sah."}

        # Jangan dedahkan mesej dalaman n8n (contoh: nama webhook tidak didaftarkan
        # atau jejak ralat) kepada pelayar. Hanya 200/400/401/403/429 dihantar as-is.
        if status not in (200, 400, 401, 403, 429):
            self.log_message("upstream status %s: %s", status, body[:300])
            self._send_json(502, {"success": False, "error": "upstream_unavailable",
                                  "message": "Perkhidmatan analisis tidak tersedia buat masa ini."})
            return

        self._send_json(status, payload)


def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("SmartBiz AI dev server: http://127.0.0.1:%d" % PORT)
    print("Proksi POST /api/enquiry -> %s" % (UPSTREAM or "(SMARTBIZ_UPSTREAM belum ditetapkan)"))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nberhenti.")


if __name__ == "__main__":
    main()
