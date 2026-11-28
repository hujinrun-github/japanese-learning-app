#!/usr/bin/env python3
"""Table-driven tests for make_shadowing_demo.py and the Range demo server.

Run: python3 scripts/test_make_shadowing_demo.py -v
"""

from __future__ import annotations

import functools
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import import_shadowing_video as base  # noqa: E402
import make_shadowing_demo as target  # noqa: E402
import serve_shadowing_demo as server_module  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
PILOT_PACK = ROOT / "data" / "seed" / "lessons_shadowing_pilot.json"
SAMPLE_VIDEO = ROOT / "data" / "video" / "shadowing" / "takaichi_shorts.webm"


def pack_sentences() -> list[dict]:
    return json.loads(PILOT_PACK.read_text(encoding="utf-8"))[0]["sentences"]


def cues(*items: tuple[int, int, str]) -> list[base.Cue]:
    return [base.Cue(start, end, text) for start, end, text in items]


class BuildSentencesTests(unittest.TestCase):
    def test_subtitle_cues_use_cue_text_and_pack_glosses(self) -> None:
        sentences, timing = target.build_sentences(
            cues((0, 2000, "あ。"), (2000, 5000, "い。")),
            pack_sentences(), 19000, 19000)
        self.assertEqual(timing, "字幕时间轴")
        self.assertEqual([s["ja"] for s in sentences], ["あ。", "い。"])
        self.assertEqual(sentences[0]["zh"], pack_sentences()[0]["chinese"])
        self.assertEqual([(s["startMs"], s["endMs"]) for s in sentences],
                         [(0, 2000), (2000, 5000)])

    def test_subtitle_without_pack_uses_chinese_placeholder(self) -> None:
        sentences, _ = target.build_sentences(
            cues((0, 2000, "あ。")), [], 8000, 0, "（自定义占位）")
        self.assertEqual(sentences[0]["zh"], "（自定义占位）")

    def test_pack_sentences_are_scaled_to_video_duration(self) -> None:
        sentences, timing = target.build_sentences(
            None, pack_sentences(), 38000, 19000)
        self.assertIn("缩放", timing)
        self.assertEqual(len(sentences), len(pack_sentences()))
        self.assertEqual(sentences[0]["ja"], base.sentence_text(pack_sentences()[0]))
        self.assertEqual(sentences[0]["zh"], pack_sentences()[0]["chinese"])
        self.assertEqual(sentences[-1]["endMs"], 38000)

    def test_timings_are_clamped_and_deduplicated(self) -> None:
        sentences, _ = target.build_sentences(
            cues((0, 6000, "あ。"), (3000, 9000, "い。"), (20000, 25000, "う。")),
            [], 10000, 0)
        ranges = [(s["startMs"], s["endMs"]) for s in sentences]
        base.validate_ranges(ranges, 10000)
        self.assertTrue(all(end <= 10000 for _, end in ranges))

    def test_input_errors(self) -> None:
        cases = [
            ("no sentences", None, [], 8000, 8000),
            ("zero duration", cues((0, 1000, "あ。")), [], 0, 0),
            ("negative duration", None, pack_sentences(), -1, 19000),
        ]
        for name, cue_list, pack, duration, base_duration in cases:
            with self.subTest(name=name):
                with self.assertRaises(ValueError):
                    target.build_sentences(cue_list, pack, duration, base_duration)


class RenderHtmlTests(unittest.TestCase):
    def test_render_html(self) -> None:
        source = target.DemoSource("年頭記者会見", "CC BY 4.0", "首相官邸", "https://example.org")
        html = target.render_html(
            video_src="./lesson.webm", title=source.title, duration_ms=78108,
            sentences=[{"index": 0, "ja": "あ。", "zh": "啊。", "startMs": 0, "endMs": 2000}],
            timing_source="字幕时间轴", source=source, notice="演示说明")
        cases = [
            ("title in head", "年頭記者会見 · 影子跟读"),
            ("video source", '"videoSrc": "./lesson.webm"'),
            ("sentence", '"ja": "あ。"'),
            ("attribution", "CC BY 4.0"),
            ("notice", '"notice": "演示说明"'),
            ("range control", "循环本句"),
            ("recording", "MediaRecorder"),
        ]
        for name, fragment in cases:
            with self.subTest(name=name):
                self.assertIn(fragment, html)
        self.assertNotIn("__DATA__", html)
        self.assertNotIn("__TITLE__", html)

    def test_html_escapes_title(self) -> None:
        source = target.DemoSource("<script>x</script>", "CC0", "", "")
        html = target.render_html(video_src="v.webm", title=source.title,
                                  duration_ms=1000, sentences=[], timing_source="t",
                                  source=source, notice="n")
        self.assertIn("&lt;script&gt;x&lt;/script&gt; · 影子跟读", html)
        self.assertNotIn("<title><script>", html)


class LinkVideoTests(unittest.TestCase):
    def test_link_video(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            video = root / "source" / "lesson.webm"
            video.parent.mkdir()
            video.write_bytes(b"fake webm")
            out = root / "out"
            cases = [
                ("symlink", False, True),
                ("copy", True, False),
            ]
            for name, copy, is_link in cases:
                with self.subTest(name=name):
                    target_dir = out / name
                    resolved = target.link_video(video, target_dir, copy=copy)
                    linked = target_dir / resolved
                    self.assertTrue(linked.is_file())
                    self.assertEqual(linked.is_symlink(), is_link)
                    self.assertEqual(linked.read_bytes(), b"fake webm")

    def test_same_directory_returns_basename(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            video = root / "lesson.webm"
            video.write_bytes(b"x")
            self.assertEqual(target.link_video(video, root), "lesson.webm")

    def test_missing_video_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                target.link_video(Path(tmp) / "missing.webm", Path(tmp))


class RangeServerTests(unittest.TestCase):
    def test_range_get_and_head(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            payload = bytes(range(100))
            (root / "clip.webm").write_bytes(payload)
            handler = functools.partial(server_module.RangeHTTPRequestHandler,
                                       directory=str(root))
            server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base_url = f"http://127.0.0.1:{server.server_port}/clip.webm"
            try:
                cases = [
                    ("full GET", {}, 200, payload, None),
                    ("range 10-19", {"Range": "bytes=10-19"}, 206, payload[10:20],
                     "bytes 10-19/100"),
                    ("open range", {"Range": "bytes=90-"}, 206, payload[90:],
                     "bytes 90-99/100"),
                    ("suffix range", {"Range": "bytes=-5"}, 206, payload[-5:],
                     "bytes 95-99/100"),
                ]
                for name, headers, status, body, content_range in cases:
                    with self.subTest(name=name):
                        req = urllib.request.Request(base_url, headers=headers)
                        with urllib.request.urlopen(req, timeout=5) as response:
                            self.assertEqual(response.status, status)
                            self.assertEqual(response.read(), body)
                            self.assertEqual(response.headers.get("Accept-Ranges"), "bytes")
                            if content_range:
                                self.assertEqual(response.headers.get("Content-Range"),
                                                 content_range)

                head = urllib.request.Request(base_url, method="HEAD")
                with urllib.request.urlopen(head, timeout=5) as response:
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.read(), b"")
                    self.assertEqual(response.headers.get("Content-Length"), "100")

                bad = urllib.request.Request(base_url, headers={"Range": "bytes=200-300"})
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    urllib.request.urlopen(bad, timeout=5)
                self.assertEqual(caught.exception.code, 416)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)


class EndToEndTests(unittest.TestCase):
    @unittest.skipUnless(SAMPLE_VIDEO.is_file(), "sample WebM not downloaded")
    def test_main_writes_viewable_demo(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            srt = root / "sample.srt"
            srt.write_text(
                "1\n00:00:00,000 --> 00:00:20,000\nあ。\n"
                "2\n00:00:20,000 --> 00:00:50,000\nい。\n"
                "3\n00:00:50,000 --> 00:01:18,000\nう。\n", encoding="utf-8")
            output = root / "shadowing_demo.html"
            rc = target.main([
                "--video", str(SAMPLE_VIDEO),
                "--subtitle", str(srt),
                "--pack", str(PILOT_PACK),
                "--title", "デモ",
                "--source-name", "首相官邸",
                "--license", "CC BY 4.0",
                "--output", str(output),
            ])
            self.assertEqual(rc, 0)
            html = output.read_text(encoding="utf-8")
            self.assertIn('"ja": "あ。"', html)
            self.assertIn('"durationMs": 78108', html)
            self.assertIn("CC BY 4.0", html)
            self.assertTrue((root / SAMPLE_VIDEO.name).is_symlink())
            self.assertNotIn("__DATA__", html)


if __name__ == "__main__":
    unittest.main(verbosity=2)
