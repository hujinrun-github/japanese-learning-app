#!/usr/bin/env python3
"""Turn SRT/VTT subtitles into a shadowing lesson material pack.

The produced JSON array is a starting point for import_shadowing_video.py:
subtitle cues become sentences with aligned start_ms/end_ms. Japanese text is
taken verbatim from the cues, while Chinese glosses and the reference WAV are
placeholders that must be filled in before the pack is used for real study.

Example:
  python3 scripts/srt_to_shadowing_pack.py --subtitle /tmp/lesson.srt \
      --title "年頭記者会見" --duration-ms 78108 --license "CC BY 4.0" \
      --output data/seed/shadowing_from_srt.json

  python3 scripts/validate_lessons_shadowing.py --file data/seed/shadowing_from_srt.json
  python3 scripts/import_shadowing_video.py --pack data/seed/shadowing_from_srt.json \
      --video data/video/shadowing/takaichi_shorts.webm --output data/seed/shadowing_video.json
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import import_shadowing_video as base  # noqa: E402

LOG = logging.getLogger("srt_to_shadowing_pack")

REQUIRED_SOURCE_FIELDS = base.REQUIRED_SOURCE_FIELDS
parse_subtitles = base.parse_subtitles

CHINESE_PLACEHOLDER = "（待补中文释义）"
PLACEHOLDER_AUDIO_URL = "pending://reference-wav"
DEFAULT_PERMISSION_NOTE = (
    "Personal, non-commercial shadowing practice only; verify the source "
    "license and attribution before any distribution."
)


def build_lesson(
    title: str,
    cues: list[base.Cue],
    duration_ms: int,
    *,
    level: str = "N3",
    source_name: str = "",
    license: str = "",
    permission_note: str = "",
    audio_url: str = PLACEHOLDER_AUDIO_URL,
    video_url: str = "",
    chinese_placeholder: str = CHINESE_PLACEHOLDER,
) -> dict[str, Any]:
    """Build one lesson dict from subtitle cues; never mutates the inputs."""
    if not cues:
        raise ValueError("subtitle file contains no cues")
    if duration_ms <= 0:
        raise ValueError("--duration-ms must be > 0")

    ranges = base.normalize_ranges(
        [(cue.start_ms, cue.end_ms) for cue in cues], duration_ms
    )
    base.validate_ranges(ranges, duration_ms)

    sentences: list[dict[str, Any]] = []
    for index, (cue, (start, end)) in enumerate(zip(cues, ranges)):
        text = cue.text.strip()
        sentences.append({
            "index": index,
            "tokens": [{"surface": text, "reading": ""}],
            "chinese": chinese_placeholder,
            "start_ms": start,
            "end_ms": end,
            "paragraph": 0,
        })

    name = source_name or "subtitle file"
    config: dict[str, Any] = {
        "media_type": "video",
        "media_duration_ms": int(duration_ms),
        "loop_count": 3,
        "source": {
            "source_type": "subtitle_pack",
            "source_name": name,
            "source_url": "",
            "license": license or "unspecified - fill before publishing",
            "permission_note": permission_note or DEFAULT_PERMISSION_NOTE,
            "subtitle_source": name,
        },
    }
    return {
        "title": title,
        "jlpt_level": level,
        "tags": ["shadowing", "subtitle_pack"],
        "audio_url": audio_url,
        "video_url": video_url,
        "shadowing_enabled": True,
        "shadowing_version": 1,
        "shadowing_config": config,
        "word_ids": [],
        "sentences": sentences,
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--subtitle", required=True, help="SRT or WebVTT file")
    parser.add_argument("--title", required=True, help="lesson title")
    parser.add_argument("--duration-ms", required=True, type=int,
                        help="real media duration in milliseconds")
    parser.add_argument("--output", required=True, help="output lesson pack JSON")
    parser.add_argument("--level", default="N3", help="JLPT level (default: N3)")
    parser.add_argument("--source-name", default="", help="source attribution label")
    parser.add_argument("--license", default="", help="source license, e.g. CC BY 4.0")
    parser.add_argument("--permission-note", default="", help="usage / permission note")
    parser.add_argument("--audio-url", default=PLACEHOLDER_AUDIO_URL,
                        help="reference WAV URL (default: explicit placeholder)")
    parser.add_argument("--video-url", default="", help="video URL, if already known")
    parser.add_argument("--chinese-placeholder", default=CHINESE_PLACEHOLDER,
                        help="placeholder Chinese gloss for every sentence")
    parser.add_argument("--verbose", action="store_true", help="enable debug logs")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s",
        stream=sys.stderr,
    )
    try:
        subtitle_path = Path(args.subtitle)
        cues = parse_subtitles(subtitle_path.read_text(encoding="utf-8-sig"))
        LOG.info("input=%s cues=%d duration_ms=%d", subtitle_path, len(cues),
                 args.duration_ms)
        lesson = build_lesson(
            args.title, cues, args.duration_ms,
            level=args.level,
            source_name=args.source_name or subtitle_path.name,
            license=args.license,
            permission_note=args.permission_note,
            audio_url=args.audio_url,
            video_url=args.video_url,
            chinese_placeholder=args.chinese_placeholder,
        )
        output_path = Path(args.output)
        output_path.write_text(
            json.dumps([lesson], ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        LOG.info("wrote %s (%d sentences)", output_path, len(lesson["sentences"]))
        if args.audio_url == PLACEHOLDER_AUDIO_URL:
            LOG.warning("audio_url is a placeholder; automatic pronunciation scoring "
                        "needs a WAV with the same duration as the video (--audio-url)")
        LOG.warning("Chinese glosses are placeholders; fill them in before real study")
        print(f"OK: {output_path}")
        print(f"  {len(lesson['sentences'])} sentences, {args.duration_ms} ms")
        print("  next: python3 scripts/validate_lessons_shadowing.py --file "
              f"{output_path}")
        return 0
    except (ValueError, OSError, TypeError, KeyError) as exc:
        LOG.error("srt_to_shadowing_pack failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
