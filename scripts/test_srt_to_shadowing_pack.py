#!/usr/bin/env python3
"""Table-driven tests for srt_to_shadowing_pack.py.

Run: python3 scripts/test_srt_to_shadowing_pack.py -v
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import srt_to_shadowing_pack as target  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
VALIDATOR = ROOT / "scripts" / "validate_lessons_shadowing.py"


def cues_text() -> str:
    return (
        "1\n00:00:00,000 --> 00:00:02,000\n皆さん、こんにちは。\n\n"
        "2\n00:00:02,000 --> 00:00:05,500\n今日は日本語の話し方についてお話しします。\n\n"
        "3\n00:00:05,500 --> 00:00:08,000\nありがとうございました。\n"
    )


class BuildLessonTests(unittest.TestCase):
    def test_build_lesson(self) -> None:
        cases = [
            ("srt three cues", cues_text(), 8000, 3, (0, 8000)),
            ("vtt", "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nおはよう。\n\n"
             "00:00:01.000 --> 00:00:03.000\nこんばんは。\n", 3000, 2, (0, 3000)),
        ]
        for name, subtitle, duration, want_count, want_span in cases:
            with self.subTest(name=name):
                cues = target.parse_subtitles(subtitle)
                lesson = target.build_lesson("Demo", cues, duration)
                self.assertEqual(len(lesson["sentences"]), want_count)
                self.assertEqual(lesson["sentences"][0]["start_ms"], want_span[0])
                self.assertEqual(lesson["sentences"][-1]["end_ms"], want_span[1])
                self.assertEqual(lesson["shadowing_config"]["media_duration_ms"], duration)
                self.assertTrue(lesson["shadowing_enabled"])
                self.assertEqual(lesson["shadowing_version"], 1)
                self.assertEqual(lesson["word_ids"], [])
                for sentence in lesson["sentences"]:
                    self.assertTrue(sentence["tokens"])
                    self.assertTrue(sentence["chinese"])
                    self.assertLess(sentence["start_ms"], sentence["end_ms"])

    def test_source_fields_are_complete(self) -> None:
        cues = target.parse_subtitles(cues_text())
        lesson = target.build_lesson("Demo", cues, 8000, license="CC BY 4.0")
        source = lesson["shadowing_config"]["source"]
        for field in target.REQUIRED_SOURCE_FIELDS:
            self.assertTrue(str(source.get(field, "")).strip(), f"missing {field}")
        self.assertEqual(source["license"], "CC BY 4.0")

    def test_timings_are_clamped_and_deduplicated(self) -> None:
        subtitle = (
            "1\n00:00:00,000 --> 00:00:04,000\nあ。\n\n"
            "2\n00:00:02,000 --> 00:00:09,000\nい。\n"
        )
        cues = target.parse_subtitles(subtitle)
        lesson = target.build_lesson("Demo", cues, 6000)
        ranges = [(s["start_ms"], s["end_ms"]) for s in lesson["sentences"]]
        self.assertEqual(ranges, [(0, 2000), (2000, 6000)])

    def test_empty_subtitles_are_rejected(self) -> None:
        with self.assertRaises(ValueError):
            target.build_lesson("Demo", [], 8000)

    def test_duration_must_cover_at_least_all_sentences(self) -> None:
        cues = target.parse_subtitles(cues_text())
        with self.assertRaises(ValueError):
            target.build_lesson("Demo", cues, 2)


class EndToEndTests(unittest.TestCase):
    def test_main_writes_pack_that_passes_validator(self) -> None:
        with tempfile.TemporaryDirectory(prefix="shadowing_pack_") as tmp:
            tmp_dir = Path(tmp)
            subtitle = tmp_dir / "demo.srt"
            subtitle.write_text(cues_text(), encoding="utf-8")
            output = tmp_dir / "pack.json"
            code = target.main([
                "--subtitle", str(subtitle),
                "--title", "デモ教材",
                "--duration-ms", "8000",
                "--license", "CC BY 4.0",
                "--output", str(output),
            ])
            self.assertEqual(code, 0)
            self.assertTrue(output.exists())
            lessons = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(len(lessons), 1)
            self.assertEqual(lessons[0]["title"], "デモ教材")
            result = subprocess.run(
                [sys.executable, str(VALIDATOR), "--file", str(output)],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_main_reports_invalid_subtitle(self) -> None:
        with tempfile.TemporaryDirectory(prefix="shadowing_pack_") as tmp:
            tmp_dir = Path(tmp)
            subtitle = tmp_dir / "bad.srt"
            subtitle.write_text("1\n00:00:05,000 --> 00:00:01,000\n逆順\n", encoding="utf-8")
            self.assertEqual(target.main([
                "--subtitle", str(subtitle),
                "--title", "Bad",
                "--duration-ms", "8000",
                "--output", str(tmp_dir / "out.json"),
            ]), 1)
            self.assertFalse((tmp_dir / "out.json").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
