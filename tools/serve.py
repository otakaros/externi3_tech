#!/usr/bin/env python3
"""Jednoduchý lokální server: python3 tools/serve.py  → http://localhost:8080
Obsluhuje adresáře jako /lab/xyz/ (index.html) stejně jako Vercel/Netlify/Cloudflare Pages."""
import http.server, socketserver, os, sys
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".js": "text/javascript"}
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("", PORT), H) as s:
    print(f"Geodrona běží na http://localhost:{PORT}"); s.serve_forever()
