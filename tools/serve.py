"""開発用の小さなサーバー(Node がない環境向け)

    python tools/serve.py          → http://localhost:8765/

・pksl-energy-opt フォルダをそのまま配信する(ビルドなし)
・tools/extract-core.html の「保存」だけのために、次の2つのファイルへの PUT を受け付ける
    /engine/optimizer-core.js
    /tools/extract-report.json
  ほかのパスへの書き込みは受け付けない。localhost からの接続だけを受ける。
"""
import http.server
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
WRITABLE = {
    "/engine/optimizer-core.js": os.path.join(ROOT, "engine", "optimizer-core.js"),
    "/tools/extract-report.json": os.path.join(ROOT, "tools", "extract-report.json"),
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_PUT(self):
        target = WRITABLE.get(self.path.split("?")[0])
        if target is None:
            self.send_error(403, "このパスには書き込めません")
            return
        n = int(self.headers.get("Content-Length", "0"))
        data = self.rfile.read(n)
        with open(target, "wb") as f:
            f.write(data)
        self.send_response(204)
        self.end_headers()


Handler.extensions_map.update({".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8"})

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"http://localhost:{port}/  ({ROOT})")
    httpd.serve_forever()
