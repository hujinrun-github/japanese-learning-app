#!/usr/bin/env python3
"""Serve a shadowing demo page with HTTP Range support (stdlib only).

Browsers need Range requests to seek inside a WebM/MP4. Python's built-in
SimpleHTTPRequestHandler does not implement them, so clicking a sentence or
looping a sentence would only work on buffered data. This server adds byte
ranges while staying read-only and bound to 127.0.0.1.

Example:
  python3 scripts/serve_shadowing_demo.py --root data/video/shadowing --port 8765
  open http://127.0.0.1:8765/shadowing_demo.html
"""

from __future__ import annotations

import argparse
import functools
import mimetypes
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

for suffix, mime in (
    (".webm", "video/webm"), (".mkv", "video/x-matroska"),
    (".mp4", "video/mp4"), (".m4v", "video/mp4"), (".mov", "video/quicktime"),
    (".wav", "audio/wav"), (".srt", "text/plain; charset=utf-8"),
):
    mimetypes.add_type(mime, suffix, strict=False)


class RangeHTTPRequestHandler(SimpleHTTPRequestHandler):
    """Static files with single-range GET/HEAD and no-cache for the demo page."""

    def _serve_file(self) -> None:
        path = Path(self.translate_path(self.path))
        if not path.is_file():
            # Delegate 404 and directory listings to the standard handler.
            if self.command == "HEAD":
                super().do_HEAD()
            else:
                super().do_GET()
            return

        size = path.stat().st_size
        start, end = 0, size - 1
        status = 200
        raw_range = self.headers.get("Range", "")
        if raw_range.startswith("bytes="):
            spec = raw_range[len("bytes="):].split(",")[0].strip()
            left, _, right = spec.partition("-")
            try:
                if left:
                    start = int(left)
                    if right:
                        end = min(int(right), size - 1)
                elif right:
                    start = max(0, size - int(right))
                else:
                    raise ValueError("empty range")
            except ValueError:
                self.send_error(400, "Invalid Range header")
                return
            if start >= size or start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            status = 206

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Last-Modified", self.date_time_string(path.stat().st_mtime))
        self.end_headers()
        if self.command == "HEAD":
            return
        with path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return
                remaining -= len(chunk)

    def do_GET(self) -> None:  # noqa: N802 - stdlib naming
        self._serve_file()

    def do_HEAD(self) -> None:  # noqa: N802 - stdlib naming
        self._serve_file()

    def log_message(self, fmt: str, *args: object) -> None:
        sys.stderr.write("  %s - %s\n" % (self.address_string(), fmt % args))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default="data/video/shadowing",
                        help="directory containing the generated HTML and video")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    root = Path(args.root).expanduser().resolve()
    if not root.is_dir():
        print(f"directory does not exist: {root}", file=sys.stderr)
        return 1
    handler = functools.partial(RangeHTTPRequestHandler, directory=str(root))
    server = ThreadingHTTPServer((args.host, args.port), handler)
    url = f"http://{args.host}:{args.port}/shadowing_demo.html"
    print(f"serving {root} at http://{args.host}:{args.port}/", flush=True)
    print(f"demo: {url}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
