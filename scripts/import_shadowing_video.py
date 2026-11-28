#!/usr/bin/env python3
"""Import a video into a shadowing lesson pack and calibrate sentence timings.

The script rewrites a local lesson material pack (JSON array) and never writes
to the database. The produced pack is meant to be checked with
validate_lessons_shadowing.py and imported with `appctl import-lessons-postgres`.

Calibration order:
  1. SRT/VTT cues matched against the lesson sentences by text (preferred).
  2. Linear scaling of the existing timestamps to the real media duration,
     used when no subtitles are given or the cues do not match.

Media duration comes from --duration-ms, ffprobe (if installed), the mvhd atom
of a local .mp4/.mov file, or the Matroska/WebM Duration element. No
third-party Python packages are needed.

Examples (each command is one line):
  # existing stream URL + SRT subtitles
  python3 scripts/import_shadowing_video.py --pack <pack.json> --video-url /api/v1/videos/45/stream --duration-ms 38200 --subtitle <lesson.srt> --output <out.json>

  # local video uploaded through the running admin API
  ADMIN_TOKEN=xxx python3 scripts/import_shadowing_video.py --pack <pack.json> --video <lesson.mp4> --subtitle <lesson.srt> --output <out.json>

Afterwards run validate_lessons_shadowing.py, then appctl import-lessons-postgres.
"""

from __future__ import annotations

import argparse
import difflib
import io
import json
import logging
import mimetypes
import os
import re
import shutil
import struct
import subprocess
import sys
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

LOG = logging.getLogger("import_shadowing_video")

DEFAULT_VIDEO_BASE_PATH = "/api/v1/videos"
DEFAULT_ADMIN_URL = "http://localhost:30082"
VIDEO_UPLOAD_PATH = "/api/admin/shadowing/materials/videos"
REQUIRED_SOURCE_FIELDS = (
    "source_type", "source_name", "license", "permission_note", "subtitle_source",
)
_IGNORED_CHARS = set(" \t\r\n\u3000、。，．,.:;!?！？「」『』()（）…—・~〜\"'")
_TIMESTAMP_RE = re.compile(r"\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?")


@dataclass(frozen=True)
class Cue:
    start_ms: int
    end_ms: int
    text: str


@dataclass(frozen=True)
class Alignment:
    ranges: list[tuple[int, int]]
    method: str
    mismatches: int
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class VideoSource:
    url: str = ""
    object_id: int = 0
    local_path: Path | None = None
    base_path: str = DEFAULT_VIDEO_BASE_PATH


# ---------------------------------------------------------------------------
# Subtitle parsing and text matching
# ---------------------------------------------------------------------------

def parse_timestamp(value: str) -> int | None:
    """Convert an SRT/VTT timestamp to milliseconds; None when malformed."""
    raw = value.strip()
    token = raw.split()[0] if raw else ""
    if not _TIMESTAMP_RE.fullmatch(token):
        LOG.debug("parse_timestamp: reject %r", value)
        return None

    parts = token.replace(",", ".").split(":")
    if len(parts) == 2:
        parts = ["0", *parts]
    try:
        hours, minutes = int(parts[0]), int(parts[1])
        seconds_text, _, fraction = parts[2].partition(".")
        seconds = int(seconds_text)
        millis = int(fraction.ljust(3, "0")[:3]) if fraction else 0
    except (ValueError, IndexError):
        return None
    return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis


def _starts_new_cue(lines: list[str], index: int) -> bool:
    """Whether lines[index] begins the next cue even without a blank separator.

    Some ASR tools emit SRT cues back-to-back. A bare timing line, or an SRT
    sequence number immediately followed by a timing line, both start a new
    cue; ordinary subtitle text (including digits-only lines) does not.
    """
    if index >= len(lines):
        return False
    line = lines[index].strip()
    if "-->" in line:
        return True
    if line.isdigit() and index + 1 < len(lines):
        return "-->" in lines[index + 1]
    return False


def parse_subtitles(text: str) -> list[Cue]:
    """Parse SRT and WebVTT into cues. Header/NOTE/STYLE blocks are ignored."""
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    cues: list[Cue] = []
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        if "-->" not in line:
            index += 1
            continue
        left, _, right = line.partition("-->")
        start = parse_timestamp(left)
        end = parse_timestamp(right)
        if start is None or end is None or end <= start:
            raise ValueError(f"invalid subtitle timing line {index + 1}: {line!r}")
        index += 1
        parts: list[str] = []
        while index < len(lines) and lines[index].strip():
            if _starts_new_cue(lines, index):
                break
            parts.append(lines[index].strip())
            index += 1
        if not parts:
            LOG.debug("parse_subtitles: skip empty cue at %d-%d", start, end)
            continue
        cues.append(Cue(start, end, " ".join(parts)))
        LOG.debug("parse_subtitles: cue %d = %d-%d %r", len(cues), start, end, cues[-1].text)
    return cues


def sentence_text(sentence: dict) -> str:
    return "".join(
        token.get("surface", "")
        for token in sentence.get("tokens", [])
        if isinstance(token, dict)
    )


def normalize_text(text: str) -> str:
    return "".join(ch for ch in text if ch not in _IGNORED_CHARS)


def similarity(left: str, right: str) -> float:
    if not left or not right:
        return 0.0
    return difflib.SequenceMatcher(None, left, right).ratio()


def align_from_cues(
    sentence_texts: list[str], cues: list[Cue], duration_ms: int
) -> Alignment | None:
    """Greedily group up to 4 consecutive cues per sentence by text similarity.

    Returns None when the cues do not describe these sentences, so the caller
    can fall back to linear scaling instead of guessing.
    """
    if not sentence_texts or not cues or duration_ms <= 0:
        return None

    ranges: list[tuple[int, int]] = []
    mismatches = 0
    index = 0
    for target_text in sentence_texts:
        target_norm = normalize_text(target_text)
        best_score, best_k = 0.0, 0
        for size in range(1, min(4, len(cues) - index) + 1):
            group_text = normalize_text("".join(c.text for c in cues[index:index + size]))
            score = similarity(target_norm, group_text)
            score *= min(1.0, len(target_norm) / max(1, len(group_text)))
            LOG.debug("align: sentence=%r group=%d score=%.3f", target_norm, size, score)
            if score > best_score:
                best_score, best_k = score, size
        if best_k == 0 or best_score < 0.55:
            LOG.warning("subtitle cues do not match lesson sentences; falling back to linear scaling")
            return None
        group = cues[index:index + best_k]
        ranges.append((group[0].start_ms, group[-1].end_ms))
        if best_score < 0.9:
            mismatches += 1
        index += best_k

    if index < len(cues):
        last_start = ranges[-1][0]
        ranges[-1] = (last_start, max(ranges[-1][1], cues[-1].end_ms))
        LOG.warning("%d trailing subtitle cues were merged into the last sentence",
                    len(cues) - index)

    return Alignment(normalize_ranges(ranges, duration_ms), "subtitle", mismatches)


def normalize_ranges(ranges: list[tuple[int, int]], duration_ms: int) -> list[tuple[int, int]]:
    """Clamp to the media, remove overlaps and guarantee start < end."""
    clamped = [
        (max(0, min(int(start), duration_ms)), max(0, min(int(end), duration_ms)))
        for start, end in ranges
    ]
    fixed: list[list[int]] = []
    for position, (start, end) in enumerate(clamped):
        if position + 1 < len(clamped):
            end = min(end, clamped[position + 1][0])
        fixed.append([start, end])

    result: list[tuple[int, int]] = []
    previous_end = 0
    for start, end in fixed:
        start = max(start, previous_end)
        if end <= start:
            end = min(start + 1, duration_ms)
        if end <= start:
            start = max(0, end - 1)
        result.append((start, end))
        previous_end = end
    return result


def scale_ranges(
    ranges: list[tuple[int, int]], old_duration_ms: int, duration_ms: int
) -> list[tuple[int, int]]:
    if old_duration_ms <= 0 or duration_ms <= 0:
        raise ValueError("media durations must be positive")
    scale = duration_ms / old_duration_ms
    scaled = [(round(start * scale), round(end * scale)) for start, end in ranges]
    return normalize_ranges(scaled, duration_ms)


def validate_ranges(ranges: list[tuple[int, int]], duration_ms: int) -> None:
    """Reject a calibration that would produce an invalid lesson pack."""
    for position, (start, end) in enumerate(ranges):
        if not (0 <= start < end <= duration_ms):
            raise ValueError(
                f"sentence {position} has invalid timing {start}-{end} for media {duration_ms} ms"
            )
        if position and ranges[position - 1][1] > start:
            raise ValueError(f"sentence {position} overlaps the previous sentence")


def calibrate(
    sentences: list[dict], cues: list[Cue] | None, duration_ms: int, old_duration_ms: int
) -> Alignment:
    texts = [sentence_text(sentence) for sentence in sentences]
    if cues:
        aligned = align_from_cues(texts, cues, duration_ms)
        if aligned is not None:
            validate_ranges(aligned.ranges, duration_ms)
            return aligned

    warnings = ["subtitle cues unavailable or mismatched; timestamps scaled linearly"]
    ranges = [(int(s["start_ms"]), int(s["end_ms"])) for s in sentences]
    base = old_duration_ms if old_duration_ms > 0 else (ranges[-1][1] if ranges else duration_ms)
    LOG.info("linear scaling: %d ms -> %d ms (factor %.4f)", base, duration_ms,
             duration_ms / base if base else 0)
    result = Alignment(scale_ranges(ranges, base, duration_ms), "linear_scale", 0,
                       tuple(warnings))
    validate_ranges(result.ranges, duration_ms)
    return result


# ---------------------------------------------------------------------------
# Media duration
# ---------------------------------------------------------------------------

def _parse_mvhd(payload: bytes) -> int:
    if len(payload) < 20:
        raise ValueError("truncated mvhd")
    version = payload[0]
    if version == 0:
        timescale, duration = struct.unpack_from(">II", payload, 12)
    elif version == 1:
        if len(payload) < 32:
            raise ValueError("truncated mvhd v1")
        timescale = struct.unpack_from(">I", payload, 20)[0]
        duration = struct.unpack_from(">Q", payload, 24)[0]
    else:
        raise ValueError(f"unsupported mvhd version {version}")
    if timescale <= 0:
        raise ValueError("invalid mvhd timescale")
    return round(duration / timescale * 1000)


def _find_mvhd(stream: io.BytesIO, start: int, end: int) -> int | None:
    stream.seek(start)
    while stream.tell() + 8 <= end:
        box_start = stream.tell()
        header = stream.read(8)
        if len(header) < 8:
            return None
        size = struct.unpack(">I", header[:4])[0]
        kind = header[4:8]
        header_size = 8
        if size == 1:
            extended = stream.read(8)
            if len(extended) < 8:
                return None
            size = struct.unpack(">Q", extended)[0]
            header_size = 16
        elif size == 0:
            size = end - box_start
        box_end = box_start + size
        if box_end <= box_start + header_size - 1 or box_end > end + 1:
            return None
        payload_start = box_start + header_size
        if kind == b"moov":
            found = _find_mvhd(stream, payload_start, min(box_end, end))
            if found is not None:
                return found
        elif kind == b"mvhd":
            stream.seek(payload_start)
            return _parse_mvhd(stream.read(min(box_end - payload_start, 64)))
        stream.seek(box_end)
    return None


def mp4_duration_ms(data: bytes) -> int | None:
    """Read duration from an ISO-BMFF mvhd atom without external tools."""
    try:
        return _find_mvhd(io.BytesIO(data), 0, len(data))
    except (struct.error, ValueError, OSError) as exc:
        LOG.debug("mp4_duration_ms: cannot parse mvhd: %s", exc)
        return None


def _ebml_vint(data: bytes, position: int) -> tuple[int, int]:
    """Read an EBML variable-length integer; return (value, payload start)."""
    first = data[position]
    mask = 0x80
    length = 1
    while length <= 8 and not (first & mask):
        mask >>= 1
        length += 1
    if length > 8 or position + length > len(data):
        raise ValueError("invalid EBML vint")
    value = first & (mask - 1)
    for offset in range(1, length):
        value = (value << 8) | data[position + offset]
    return value, position + length


def webm_duration_ms(data: bytes) -> int | None:
    """Read the Matroska/WebM Duration element (0x4489) from a file header.

    Duration is expressed in TimecodeScale units; Commons/WebM exports use the
    default 1 ms scale, so the float value is already milliseconds.
    """
    header = data[:512 * 1024]
    start = 0
    while True:
        index = header.find(b"\x44\x89", start)
        if index < 0:
            return None
        start = index + 2
        try:
            size, payload_start = _ebml_vint(header, start)
            if size not in (4, 8) or payload_start + size > len(header):
                continue
            value = struct.unpack(
                ">f" if size == 4 else ">d",
                header[payload_start:payload_start + size],
            )[0]
            if 0 < value < 1e8:
                LOG.debug("webm_duration_ms: Duration=%s ms", value)
                return round(value)
        except (ValueError, struct.error, IndexError) as exc:
            LOG.debug("webm_duration_ms: skip candidate at %d: %s", index, exc)


def _ffprobe_runner(command: list[str]) -> str:
    result = subprocess.run(command, check=True, capture_output=True, text=True)
    return result.stdout


def probe_duration_ms(
    explicit_ms: int | None = None,
    local_path: Path | None = None,
    url: str = "",
    runner: Callable[[list[str]], str] | None = None,
) -> int | None:
    """Resolve real media duration; None means the caller must supply it."""
    if explicit_ms is not None:
        if explicit_ms <= 0:
            raise ValueError("--duration-ms must be > 0")
        return int(explicit_ms)

    source = str(local_path) if local_path is not None else url
    if runner is None and shutil.which("ffprobe"):
        runner = _ffprobe_runner
    if runner is not None:
        command = [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", source,
        ]
        try:
            output = runner(command)
            first_line = str(output).strip().splitlines()[0]
            seconds = float(first_line)
            if seconds > 0:
                LOG.info("ffprobe duration: %.3f s (%s)", seconds, source)
                return round(seconds * 1000)
        except (IndexError, ValueError, OSError, subprocess.CalledProcessError) as exc:
            LOG.debug("ffprobe failed for %s: %s", source, exc)
            LOG.warning("ffprobe could not read %s; falling back to local MP4 metadata", source)

    suffix = local_path.suffix.lower() if local_path is not None else ""
    if suffix in (".mp4", ".m4v", ".mov", ".webm", ".mkv"):
        try:
            if suffix in (".webm", ".mkv"):
                with local_path.open("rb") as handle:
                    value = webm_duration_ms(handle.read(512 * 1024))
                label = "webm Duration"
            else:
                value = mp4_duration_ms(local_path.read_bytes())
                label = "mp4 mvhd"
        except OSError as exc:
            LOG.error("cannot read video file %s: %s", local_path, exc)
            raise
        if value is not None and value > 0:
            LOG.info("%s duration: %d ms (%s)", label, value, local_path)
            return value
    return None


# ---------------------------------------------------------------------------
# Video URL resolution
# ---------------------------------------------------------------------------

def video_stream_url(object_id: int, base_path: str = DEFAULT_VIDEO_BASE_PATH) -> str:
    return f"{base_path.rstrip('/')}/{object_id}/stream"


def upload_via_admin(path: Path, admin_url: str, token: str) -> dict:
    """Upload a local video through the admin API; returns its JSON response."""
    if not token:
        raise ValueError("admin token is required for local video upload (--admin-token or ADMIN_TOKEN)")
    boundary = "----shadowing" + uuid.uuid4().hex
    content_type = mimetypes.guess_type(path.name)[0] or "video/mp4"
    body = io.BytesIO()
    body.write(f"--{boundary}\r\n".encode())
    body.write(
        f'Content-Disposition: form-data; name="file"; filename="{path.name}"\r\n'.encode()
    )
    body.write(f"Content-Type: {content_type}\r\n\r\n".encode())
    payload = path.read_bytes()
    body.write(payload)
    body.write(f"\r\n--{boundary}--\r\n".encode())

    endpoint = admin_url.rstrip("/") + VIDEO_UPLOAD_PATH
    LOG.info("uploading %s (%d bytes, %s) to %s", path, len(payload), content_type, endpoint)
    request = urllib.request.Request(
        endpoint,
        data=body.getvalue(),
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Authorization": f"Bearer {token}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            result = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(f"admin upload failed: HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"admin upload failed: {exc.reason}") from exc
    if not isinstance(result, dict) or not result.get("video_url"):
        raise RuntimeError(f"admin upload returned no video_url: {result!r}")
    LOG.info("uploaded: video_object_id=%s video_url=%s",
             result.get("video_object_id"), result["video_url"])
    return result


def resolve_video_url(
    source: VideoSource, uploader: Callable[[Path], dict] | None = None
) -> tuple[str, Path | None]:
    """Return (video_url, local path usable for duration probing)."""
    choices = sum((bool(source.url.strip()), source.object_id > 0,
                   source.local_path is not None))
    if source.object_id < 0 or choices != 1:
        raise ValueError("provide exactly one of --video-url, --video-object-id, --video")
    if source.url.strip():
        return source.url.strip(), None
    if source.object_id > 0:
        return video_stream_url(source.object_id, source.base_path), None
    if source.local_path is None:
        raise ValueError("local video path is missing")
    if uploader is None:
        raise ValueError("local video upload requires an uploader")
    response = uploader(source.local_path)
    video_url = response.get("video_url") or video_stream_url(
        int(response["video_object_id"]), source.base_path
    )
    return str(video_url), source.local_path


# ---------------------------------------------------------------------------
# Lesson pack rewriting
# ---------------------------------------------------------------------------

def update_lesson(
    lesson: dict,
    video_url: str,
    duration_ms: int,
    alignment: Alignment,
    subtitle_name: str,
    audio_url: str | None,
) -> dict:
    """Return a copy of the lesson with video config and calibrated timings."""
    updated = json.loads(json.dumps(lesson))
    config = dict(updated.get("shadowing_config") or {})
    config["media_type"] = "video"
    config["media_url"] = video_url
    config["video_url"] = video_url
    config["media_duration_ms"] = int(duration_ms)
    config["timing_source"] = alignment.method

    source = dict(config.get("source") or {})
    if alignment.method == "subtitle" and subtitle_name:
        source["subtitle_source"] = subtitle_name
    elif alignment.method == "linear_scale":
        source["subtitle_source"] = (
            str(source.get("subtitle_source") or "manual timings")
            + " (linearly scaled to video duration)"
        )
    config["source"] = source

    if audio_url:
        updated["audio_url"] = audio_url
        config["audio_url"] = audio_url
    updated["shadowing_config"] = config
    updated["video_url"] = video_url
    updated["shadowing_enabled"] = True
    if not updated.get("shadowing_version"):
        updated["shadowing_version"] = 1

    sentences = updated.get("sentences") or []
    if len(sentences) != len(alignment.ranges):
        raise ValueError(
            f"sentence count {len(sentences)} != calibrated range count {len(alignment.ranges)}"
        )
    for sentence, (start, end) in zip(sentences, alignment.ranges):
        sentence["start_ms"] = start
        sentence["end_ms"] = end
    return updated


def _select_lesson(lessons: list[dict], title: str) -> tuple[int, dict]:
    if title:
        for index, lesson in enumerate(lessons):
            if lesson.get("title") == title:
                return index, lesson
        raise ValueError(f"lesson title not found in pack: {title}")
    if len(lessons) == 1:
        return 0, lessons[0]
    raise ValueError("pack has multiple lessons; pass --title to choose one")


def _check_source_fields(config: dict) -> None:
    source = config.get("source")
    missing = [
        field for field in REQUIRED_SOURCE_FIELDS
        if not isinstance(source, dict) or not str(source.get(field, "")).strip()
    ]
    if missing:
        raise ValueError(
            "shadowing_config.source is missing required fields: " + ", ".join(missing)
        )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pack", required=True, help="input lesson material pack JSON")
    parser.add_argument("--title", default="", help="lesson title (required for multi-lesson packs)")
    parser.add_argument("--output", default="", help="output JSON path")
    parser.add_argument("--in-place", action="store_true", help="overwrite the input pack")
    video = parser.add_mutually_exclusive_group()
    video.add_argument("--video-url", default="", help="existing video URL or stream path")
    video.add_argument("--video-object-id", type=int, default=0,
                       help="existing video_objects.id")
    video.add_argument("--video", default="", help="local video file to upload via admin API")
    parser.add_argument("--video-base-path", default=DEFAULT_VIDEO_BASE_PATH,
                        help=f"stream base path (default: {DEFAULT_VIDEO_BASE_PATH})")
    parser.add_argument("--subtitle", default="", help="SRT/VTT subtitle file")
    parser.add_argument("--duration-ms", type=int, default=None,
                        help="override the probed media duration in milliseconds")
    parser.add_argument("--audio-url", default="",
                        help="replace audio_url with a WAV aligned to the new timeline")
    parser.add_argument("--admin-url", default=os.environ.get("ADMIN_BASE_URL", DEFAULT_ADMIN_URL),
                        help="admin API base URL (default: ADMIN_BASE_URL or %(default)s)")
    parser.add_argument("--admin-token", default=os.environ.get("ADMIN_TOKEN", ""),
                        help="admin Bearer token (default: ADMIN_TOKEN)")
    parser.add_argument("--dry-run", action="store_true", help="print the plan without writing")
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
        pack_path = Path(args.pack)
        lessons = json.loads(pack_path.read_text(encoding="utf-8"))
        if not isinstance(lessons, list) or not lessons:
            raise ValueError("pack must be a non-empty JSON array of lessons")
        index, lesson = _select_lesson(lessons, args.title)
        config = lesson.get("shadowing_config") or {}
        if not isinstance(config, dict):
            raise ValueError("shadowing_config must be an object")
        _check_source_fields(config)
        LOG.info("input pack=%s lesson=%s sentences=%d", pack_path, lesson.get("title"),
                 len(lesson.get("sentences") or []))

        source = VideoSource(
            url=args.video_url,
            object_id=args.video_object_id,
            local_path=Path(args.video) if args.video else None,
            base_path=args.video_base_path,
        )
        uploader = None
        if source.local_path is not None:
            if not source.local_path.is_file():
                raise ValueError(f"video file does not exist: {source.local_path}")
            uploader = lambda path: upload_via_admin(path, args.admin_url, args.admin_token)
        video_url, probe_path = resolve_video_url(source, uploader)
        LOG.info("video_url=%s", video_url)

        duration_ms = probe_duration_ms(
            explicit_ms=args.duration_ms, local_path=probe_path, url=video_url
        )
        if duration_ms is None:
            raise ValueError(
                "cannot determine video duration; install ffprobe, use a local "
                ".mp4/.webm, or pass --duration-ms"
            )

        cues: list[Cue] | None = None
        subtitle_name = ""
        if args.subtitle:
            subtitle_path = Path(args.subtitle)
            cues = parse_subtitles(subtitle_path.read_text(encoding="utf-8-sig"))
            subtitle_name = subtitle_path.name
            LOG.info("subtitles=%s cues=%d", subtitle_path, len(cues))

        sentences = lesson.get("sentences") or []
        if not sentences:
            raise ValueError("lesson has no sentences to calibrate")
        old_duration_ms = int(config.get("media_duration_ms") or sentences[-1]["end_ms"])
        alignment = calibrate(sentences, cues, duration_ms, old_duration_ms)
        for warning in alignment.warnings:
            LOG.warning("%s", warning)
        LOG.info("calibration: method=%s duration %d -> %d ms mismatches=%d",
                 alignment.method, old_duration_ms, duration_ms, alignment.mismatches)

        if not args.audio_url and abs(duration_ms - old_duration_ms) > 1000:
            LOG.warning(
                "audio_url stays %s but the timeline changed by %d ms; automatic scoring "
                "slices that WAV with the new timestamps. Supply --audio-url with a WAV "
                "extracted from this video (same duration), or scoring will be wrong.",
                lesson.get("audio_url"), duration_ms - old_duration_ms,
            )

        updated = update_lesson(
            lesson, video_url, duration_ms, alignment, subtitle_name, args.audio_url or None
        )
        _check_source_fields(updated["shadowing_config"])
        new_lessons = list(lessons)
        new_lessons[index] = updated

        for position, (before, (start, end)) in enumerate(zip(sentences, alignment.ranges)):
            LOG.debug("sentence %d: %d-%d -> %d-%d", position,
                      before["start_ms"], before["end_ms"], start, end)

        if args.in_place and args.output:
            raise ValueError("--output and --in-place are mutually exclusive")
        output_path = pack_path if args.in_place else Path(args.output) if args.output else None
        if output_path is None:
            raise ValueError("pass --output or --in-place to write the result")

        if args.dry_run:
            LOG.info("dry-run: would write %s (%d lessons)", output_path, len(new_lessons))
            print(json.dumps(updated["shadowing_config"], ensure_ascii=False, indent=2))
            return 0

        output_path.write_text(
            json.dumps(new_lessons, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        LOG.info("wrote %s", output_path)
        print(f"OK: {output_path}")
        print(f"  media_type=video media_duration_ms={duration_ms} timing={alignment.method}")
        print("  next: python3 scripts/validate_lessons_shadowing.py --file "
              f"{output_path}")
        print("  then: go run ./backend/cmd/appctl import-lessons-postgres "
              f"--file {output_path}")
        return 0
    except (ValueError, KeyError, TypeError, OSError, RuntimeError,
            json.JSONDecodeError) as exc:
        LOG.error("import_shadowing_video failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
