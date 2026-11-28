#!/usr/bin/env python3
"""Turn a local video into a viewable shadowing (影子跟读) demo page.

The generated HTML is self-contained: no backend, database, MinIO or build
step is needed. Open it through scripts/serve_shadowing_demo.py so that the
video supports HTTP Range requests (needed for sentence jumping and looping).

Sentence content, in priority order:
  1. --subtitle SRT/VTT cues (Japanese text + timings come from the cues,
     Chinese glosses are reused from --pack when available).
  2. --pack lesson sentences, whose timings are linearly scaled to the real
     video duration. These are real lesson texts but NOT a transcript of the
     video; the page labels them as demonstration data.

Examples (each command is one line):
  python3 scripts/make_shadowing_demo.py --video /path/to/lesson.webm --output data/video/shadowing/shadowing_demo.html
  python3 scripts/make_shadowing_demo.py --video /path/to/lesson.webm --subtitle /path/to/lesson.srt --pack data/seed/lessons_shadowing_pilot.json --output data/video/shadowing/shadowing_demo.html
  python3 scripts/serve_shadowing_demo.py --root data/video/shadowing --port 8765
"""

from __future__ import annotations

import argparse
import html
import itertools
import json
import logging
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import import_shadowing_video as base  # noqa: E402

LOG = logging.getLogger("make_shadowing_demo")

DEFAULT_OUTPUT = Path("data/video/shadowing/shadowing_demo.html")
DEFAULT_PACK = Path("data/seed/lessons_shadowing_pilot.json")
CHINESE_PLACEHOLDER = "（待补中文释义）"

HTML_TEMPLATE = r"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__ · 影子跟读</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f6f7fb; --card: #ffffff; --ink: #1d2433; --muted: #6b7387;
    --line: #e3e7f0; --accent: #4f6bed; --accent-soft: #eef1ff;
    --active: #fff4e5; --active-line: #f0a04b; --ok: #2f9e6b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink);
    font: 15px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 20px 48px; }
  header h1 { margin: 0 0 6px; font-size: 22px; }
  .meta { color: var(--muted); font-size: 13px; }
  .notice { margin: 16px 0; padding: 12px 14px; border-radius: 10px;
    background: #fff8e8; border: 1px solid #f2d9a5; color: #7a5a1e; font-size: 13px; }
  .grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 16px; }
  @media (max-width: 860px) { .grid { grid-template-columns: 1fr; } }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px;
    padding: 16px; box-shadow: 0 2px 8px rgba(30,40,80,.04); }
  .card h2 { margin: 0 0 12px; font-size: 14px; color: var(--muted); font-weight: 600; }
  video { width: 100%; border-radius: 10px; background: #111; display: block; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  button { font: inherit; cursor: pointer; border: 1px solid var(--line); background: #fff;
    color: var(--ink); padding: 7px 12px; border-radius: 9px; }
  button:hover { border-color: var(--accent); }
  button.on { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
  button:disabled { opacity: .45; cursor: default; }
  .current { min-height: 168px; }
  .ja { font-size: 25px; line-height: 1.6; margin: 8px 0 14px; word-break: break-word; }
  .zh { color: var(--muted); font-size: 15px; }
  .range { margin-top: 16px; color: var(--muted); font-size: 12px;
    font-variant-numeric: tabular-nums; }
  .rate { display: flex; align-items: center; gap: 8px; margin-top: 14px; font-size: 13px; color: var(--muted); }
  .rate button { padding: 4px 9px; }
  .selfRate { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
  .recState { margin-top: 10px; font-size: 13px; color: var(--muted); min-height: 20px; }
  ol.timeline { list-style: none; padding: 0; margin: 0; max-height: 380px; overflow: auto; }
  ol.timeline li { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px;
    border: 1px solid transparent; border-radius: 10px; cursor: pointer; margin-bottom: 6px; }
  ol.timeline li:hover { background: #f8f9fd; }
  ol.timeline li.active { background: var(--active); border-color: var(--active-line); }
  .idx { flex: 0 0 26px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .line { flex: 1; min-width: 0; }
  .line .t { font-size: 13px; }
  .line .c { color: var(--muted); font-size: 12px; }
  .line .clock { color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .mark { flex: 0 0 auto; font-size: 13px; }
  .hint { color: var(--muted); font-size: 12px; margin-top: 14px; }
  .attribution { margin-top: 18px; color: var(--muted); font-size: 12px; word-break: break-word; }
  a { color: var(--accent); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>🎙 影子跟读 · <span id="title"></span></h1>
    <div class="meta" id="meta"></div>
  </header>
  <div class="notice" id="notice"></div>

  <div class="grid">
    <section class="card">
      <h2>📺 视频</h2>
      <video id="video" controls preload="metadata" playsinline></video>
      <div class="controls">
        <button id="prev">上一句</button>
        <button id="replay">重播本句</button>
        <button id="next">下一句</button>
        <button id="loop">🔁 循环本句</button>
        <button id="stopAtEnd" class="on">句末暂停</button>
      </div>
      <div class="rate">
        <span>速度</span>
        <button data-rate="0.75">0.75×</button>
        <button data-rate="1" class="on">1.0×</button>
        <button data-rate="1.25">1.25×</button>
        <span id="progress"></span>
      </div>
    </section>

    <section class="card current">
      <h2>📝 当前句 <span id="counter"></span></h2>
      <div class="ja" id="ja"></div>
      <div class="zh" id="zh"></div>
      <div class="range" id="range"></div>
      <div class="controls">
        <button id="record">🎙 开始录音</button>
        <button id="playRecord" disabled>回放录音</button>
      </div>
      <div class="recState" id="recState">录音仅保存在本页，不会上传。</div>
      <div class="selfRate">
        <button data-score="ok">✅ 跟上了</button>
        <button data-score="slow">🐢 还需慢练</button>
        <button data-score="retry">🔁 再来一次</button>
      </div>
    </section>
  </div>

  <section class="card" style="margin-top:16px">
    <h2>🕒 字幕时间轴（点击任意句跳转）</h2>
    <ol class="timeline" id="timeline"></ol>
    <div class="hint">快捷键：空格 播放/暂停 · ← → 切句 · R 重播本句 · L 切换循环</div>
  </section>

  <div class="attribution" id="attribution"></div>
</div>

<script>
const LESSON = __DATA__;
const video = document.getElementById('video');
const timeline = document.getElementById('timeline');
const sentences = LESSON.sentences;
let active = 0, loop = false, stopAtEnd = true, recorder = null, chunks = [], recordURL = '';

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function mm(ms) { return (ms / 1000).toFixed(1) + 's'; }

video.src = LESSON.videoSrc;
document.title = LESSON.title + ' · 影子跟读';
document.getElementById('title').textContent = LESSON.title;
document.getElementById('meta').textContent =
  LESSON.timingSource + ' · ' + sentences.length + ' 句 · ' + mm(LESSON.durationMs);
document.getElementById('notice').textContent = LESSON.notice;
document.getElementById('attribution').textContent = LESSON.attribution;

function renderTimeline() {
  timeline.innerHTML = '';
  sentences.forEach((s, i) => {
    const li = document.createElement('li');
    li.dataset.index = i;
    const idx = document.createElement('span'); idx.className = 'idx'; idx.textContent = String(i + 1).padStart(2, '0');
    const line = document.createElement('div'); line.className = 'line';
    const t = document.createElement('div'); t.className = 't'; t.textContent = s.ja;
    const c = document.createElement('div'); c.className = 'c'; c.textContent = s.zh;
    const cl = document.createElement('div'); cl.className = 'clock';
    cl.textContent = clock(s.startMs) + ' – ' + clock(s.endMs);
    line.append(t, c, cl);
    const mark = document.createElement('span'); mark.className = 'mark'; mark.id = 'mark-' + i;
    li.append(idx, line, mark);
    li.addEventListener('click', () => jump(i));
    timeline.appendChild(li);
  });
}
function paint(i) {
  active = i;
  const s = sentences[i];
  document.getElementById('ja').textContent = s.ja;
  document.getElementById('zh').textContent = s.zh;
  document.getElementById('counter').textContent = (i + 1) + ' / ' + sentences.length;
  document.getElementById('range').textContent = mm(s.startMs) + ' → ' + mm(s.endMs);
  [...timeline.children].forEach((li, n) => li.classList.toggle('active', n === i));
  const el = timeline.children[i];
  if (el) el.scrollIntoView({ block: 'nearest' });
}
function jump(i, autoplay) {
  const n = Math.max(0, Math.min(sentences.length - 1, i));
  const s = sentences[n];
  video.currentTime = s.startMs / 1000;
  paint(n);
  if (autoplay) video.play().catch(() => {});
}
function replay() { jump(active, true); }

video.addEventListener('timeupdate', () => {
  const ms = video.currentTime * 1000;
  document.getElementById('progress').textContent = mm(ms) + ' / ' + mm(LESSON.durationMs);
  const s = sentences[active];
  if (ms >= s.endMs) {
    if (loop) { video.currentTime = s.startMs / 1000; return; }
    if (stopAtEnd) { video.pause(); }
    const next = active + 1;
    if (next < sentences.length && ms >= sentences[next].startMs) paint(next);
    return;
  }
  if (ms < s.startMs) {
    for (let i = sentences.length - 1; i >= 0; i--) {
      if (ms >= sentences[i].startMs) { paint(i); break; }
    }
    return;
  }
});

document.getElementById('prev').addEventListener('click', () => jump(active - 1));
document.getElementById('next').addEventListener('click', () => jump(active + 1));
document.getElementById('replay').addEventListener('click', replay);
document.getElementById('loop').addEventListener('click', (e) => {
  loop = !loop; e.currentTarget.classList.toggle('on', loop);
});
document.getElementById('stopAtEnd').addEventListener('click', (e) => {
  stopAtEnd = !stopAtEnd; e.currentTarget.classList.toggle('on', stopAtEnd);
});
document.querySelectorAll('[data-rate]').forEach((b) => b.addEventListener('click', () => {
  video.playbackRate = Number(b.dataset.rate);
  document.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-score]').forEach((b) => b.addEventListener('click', () => {
  const label = { ok: '✅', slow: '🐢', retry: '🔁' }[b.dataset.score];
  document.getElementById('mark-' + active).textContent = label;
}));

const recBtn = document.getElementById('record');
const playBtn = document.getElementById('playRecord');
const recState = document.getElementById('recState');
recBtn.addEventListener('click', async () => {
  if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    recState.textContent = '当前浏览器不支持录音；请用 Chrome/Edge 打开。'; return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      if (recordURL) URL.revokeObjectURL(recordURL);
      recordURL = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      playBtn.disabled = false;
      recBtn.textContent = '🎙 开始录音';
      recState.textContent = '录音完成，可以回放对比。';
      stream.getTracks().forEach((t) => t.stop());
    };
    recorder.start();
    recBtn.textContent = '🛑 停止录音';
    recState.textContent = '录音中… 跟读当前句后点「停止录音」。';
  } catch (err) {
    recState.textContent = '无法使用麦克风：' + err.message + '（可跳过录音，只做听读跟读）';
  }
});
playBtn.addEventListener('click', () => { if (recordURL) new Audio(recordURL).play(); });

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.code === 'Space') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
  else if (e.key === 'ArrowLeft') jump(active - 1);
  else if (e.key === 'ArrowRight') jump(active + 1);
  else if (e.key.toLowerCase() === 'r') replay();
  else if (e.key.toLowerCase() === 'l') document.getElementById('loop').click();
});

renderTimeline();
paint(0);
</script>
</body>
</html>
"""


@dataclass(frozen=True)
class DemoSource:
    title: str
    license: str
    source_name: str
    source_url: str


def build_sentences(
    cues: list[base.Cue] | None,
    pack_sentences: list[dict] | None,
    duration_ms: int,
    pack_duration_ms: int,
    chinese_placeholder: str = CHINESE_PLACEHOLDER,
) -> tuple[list[dict], str]:
    """Produce display sentences plus the label describing the timing source."""
    if duration_ms <= 0:
        raise ValueError("media duration must be positive")
    pack_sentences = pack_sentences or []

    if cues:
        ranges = base.normalize_ranges([(c.start_ms, c.end_ms) for c in cues], duration_ms)
        base.validate_ranges(ranges, duration_ms)
        japanese = [c.text for c in cues]
        chinese = [
            str(pack_sentences[i].get("chinese") or chinese_placeholder)
            if i < len(pack_sentences) else chinese_placeholder
            for i in range(len(cues))
        ]
        timing_source = "字幕时间轴"
    elif pack_sentences:
        ranges = [(int(s["start_ms"]), int(s["end_ms"])) for s in pack_sentences]
        base_duration = pack_duration_ms or (ranges[-1][1] if ranges else duration_ms)
        ranges = base.scale_ranges(ranges, base_duration, duration_ms)
        base.validate_ranges(ranges, duration_ms)
        japanese = [base.sentence_text(s) for s in pack_sentences]
        chinese = [str(s.get("chinese") or chinese_placeholder) for s in pack_sentences]
        timing_source = "教材句按视频时长缩放（演示数据）"
    else:
        raise ValueError("need --subtitle or --pack to provide sentence text")

    return [
        {
            "index": i,
            "ja": japanese[i],
            "zh": chinese[i],
            "startMs": start,
            "endMs": end,
        }
        for i, (start, end) in enumerate(ranges)
    ], timing_source


def link_video(video: Path, output_dir: Path, copy: bool = False) -> str:
    """Make the video reachable next to the HTML without touching its source."""
    if not video.is_file():
        raise ValueError(f"video file does not exist: {video}")
    output_dir.mkdir(parents=True, exist_ok=True)
    if video.parent.resolve() == output_dir.resolve():
        return video.name

    target = output_dir / video.name
    if target.exists() or target.is_symlink():
        if target.is_symlink() and target.resolve() == video.resolve():
            return target.name
        for n in itertools.count(1):
            candidate = output_dir / f"{video.stem}-{n}{video.suffix}"
            if not candidate.exists() and not candidate.is_symlink():
                target = candidate
                break
    if copy:
        shutil.copy2(video, target)
    else:
        target.symlink_to(video.resolve())
    LOG.info("video %s -> %s (%s)", video, target, "copy" if copy else "symlink")
    return target.name


def render_html(
    *,
    video_src: str,
    title: str,
    duration_ms: int,
    sentences: list[dict],
    timing_source: str,
    source: DemoSource,
    notice: str,
) -> str:
    attribution = f"素材：{source.source_name}｜许可：{source.license}"
    if source.source_url:
        attribution += f"｜来源：{source.source_url}"
    data = {
        "videoSrc": video_src,
        "title": title,
        "durationMs": duration_ms,
        "sentences": sentences,
        "timingSource": timing_source,
        "notice": notice,
        "attribution": attribution,
    }
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    return (HTML_TEMPLATE
            .replace("__TITLE__", html.escape(title))
            .replace("__DATA__", payload))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--video", required=True, help="local video file (.webm/.mp4/.mov/.mkv)")
    parser.add_argument("--subtitle", default="", help="optional SRT/VTT file")
    parser.add_argument("--pack", default="", help="lesson pack JSON supplying texts/glosses")
    parser.add_argument("--title", default="", help="demo title (default: video file name)")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT), help="output HTML path")
    parser.add_argument("--duration-ms", type=int, default=None, help="override probed duration")
    parser.add_argument("--video-url", default="", help="use this URL instead of a local file link")
    parser.add_argument("--copy-video", action="store_true", help="copy instead of symlink")
    parser.add_argument("--source-name", default="", help="attribution label")
    parser.add_argument("--license", default="", help="license label")
    parser.add_argument("--source-url", default="", help="source page URL")
    parser.add_argument("--chinese-placeholder", default=CHINESE_PLACEHOLDER)
    parser.add_argument("--verbose", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s", stream=sys.stderr)
    try:
        video = Path(args.video).expanduser().resolve()
        duration_ms = base.probe_duration_ms(
            explicit_ms=args.duration_ms, local_path=video)
        if duration_ms is None:
            raise ValueError(
                "cannot determine video duration; pass --duration-ms or install ffprobe")
        LOG.info("video=%s duration=%d ms", video, duration_ms)

        cues: list[base.Cue] | None = None
        subtitle_name = ""
        if args.subtitle:
            subtitle_path = Path(args.subtitle).expanduser().resolve()
            cues = base.parse_subtitles(subtitle_path.read_text(encoding="utf-8-sig"))
            if not cues:
                raise ValueError(f"no cues parsed from {subtitle_path}")
            subtitle_name = subtitle_path.name
            LOG.info("subtitles=%s cues=%d", subtitle_path, len(cues))

        pack_path = Path(args.pack).expanduser().resolve() if args.pack else None
        pack_sentences: list[dict] = []
        pack_duration_ms = 0
        pack_config: dict = {}
        if pack_path is None and not cues:
            pack_path = DEFAULT_PACK.resolve()
        if pack_path is not None:
            lessons = json.loads(pack_path.read_text(encoding="utf-8"))
            if not isinstance(lessons, list) or not lessons:
                raise ValueError(f"pack must be a non-empty JSON array: {pack_path}")
            pack_sentences = lessons[0].get("sentences") or []
            pack_config = lessons[0].get("shadowing_config") or {}
            pack_duration_ms = int(pack_config.get("media_duration_ms") or 0)
            LOG.info("pack=%s sentences=%d", pack_path, len(pack_sentences))

        sentences, timing_source = build_sentences(
            cues, pack_sentences, duration_ms, pack_duration_ms,
            args.chinese_placeholder)

        pack_source = pack_config.get("source") or {}
        source = DemoSource(
            title=args.title or video.stem,
            license=args.license or str(pack_source.get("license") or "未提供许可信息"),
            source_name=args.source_name or str(pack_source.get("source_name") or video.name),
            source_url=args.source_url or str(pack_source.get("source_url") or ""),
        )

        if cues:
            notice = (f"字幕来自 {subtitle_name}。中文释义"
                      + ("复用教材包，顺序对应，需人工核对。" if pack_sentences else "为占位符，请补齐。")
                      + " 本页为影子跟读演示，未接入后端自动评分；评分需要 WAV 参考音频。")
        else:
            notice = ("句子来自本地教材包，时间轴按视频真实时长线性缩放，"
                      "并非该视频的真实转写，音画内容不对应 —— 仅用于演示交互。"
                      " 本页未接入后端自动评分；评分需要 WAV 参考音频。")

        output = Path(args.output).expanduser().resolve()
        video_src = args.video_url or link_video(video, output.parent, args.copy_video)
        html = render_html(video_src=video_src, title=source.title,
                           duration_ms=duration_ms, sentences=sentences,
                           timing_source=timing_source, source=source, notice=notice)
        output.write_text(html, encoding="utf-8")
        LOG.info("wrote %s (%d sentences)", output, len(sentences))
        print(f"OK: {output}")
        print(f"  {len(sentences)} 句 / {duration_ms} ms / {timing_source} / video={video_src}")
        print(f"  next: python3 scripts/serve_shadowing_demo.py --root {output.parent} --port 8765")
        return 0
    except (ValueError, KeyError, TypeError, OSError, RuntimeError,
            json.JSONDecodeError) as exc:
        LOG.error("make_shadowing_demo failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
