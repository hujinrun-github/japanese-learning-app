#!/usr/bin/env python3
"""Generate missing Japanese study example WAVs in the application's audio store."""
import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

import edge_tts

from tts_minio_apply import PITCH, RATE, VOICE, convert_and_trim, tts_input


async def generate(sentences: list[str], audio_root: Path) -> None:
    examples = audio_root / "examples"
    examples.mkdir(parents=True, exist_ok=True)
    limit = asyncio.Semaphore(3)

    async def write_example(sentence: str) -> bool:
        key = hashlib.sha256(sentence.encode("utf-8")).hexdigest()[:16]
        target = examples / f"{key}.wav"
        if target.is_file() and target.stat().st_size > 44:
            return True
        async with limit:
            for attempt in range(3):
                try:
                    await synthesize(examples, target, sentence)
                    return True
                except Exception as error:
                    if attempt == 2:
                        print(f"{key}: {error}", file=sys.stderr)
                    else:
                        await asyncio.sleep(attempt + 1)
        return False

    completed = await asyncio.gather(*(write_example(sentence) for sentence in sentences))
    if not all(completed):
        raise RuntimeError(f"{completed.count(False)} example audio files could not be generated")


async def synthesize(examples: Path, target: Path, sentence: str) -> None:
    with tempfile.TemporaryDirectory(prefix=".study-tts-", dir=examples) as name:
        work = Path(name)
        mp3 = work / "raw.mp3"
        speech = edge_tts.Communicate(tts_input(sentence), VOICE, rate=RATE, pitch=PITCH,
                                     connect_timeout=10, receive_timeout=30)
        await speech.save(str(mp3))
        wav = convert_and_trim(mp3, work)
        ready = work / "ready.wav"
        ready.write_bytes(wav)
        # A second worker or a manual correction may have written this hash meanwhile.
        try:
            os.link(ready, target)
        except FileExistsError:
            if target.stat().st_size <= 44:
                raise RuntimeError(f"existing example audio is incomplete: {target}") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio-root", type=Path, required=True)
    args = parser.parse_args()
    sentences = json.load(sys.stdin)
    if not isinstance(sentences, list) or any(not isinstance(text, str) or not text.strip() for text in sentences):
        parser.error("stdin must be a JSON array of nonempty Japanese sentences")
    asyncio.run(generate(sentences, args.audio_root))


if __name__ == "__main__":
    main()
