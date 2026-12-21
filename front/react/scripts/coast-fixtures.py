"""Offline synthetic audio for two independent, test-only listening lessons."""
import json
import subprocess
import sys
import wave
from pathlib import Path

root = Path(sys.argv[1])
(root/'lessons').mkdir(exist_ok=True)
items = []
for name, title, text in [
    ('market', '朝の市場', [('市場で赤いりんごを買いました。', '在市场买了红苹果。'), ('一つ百円でした。', '一个一百日元。')]),
    ('library', '図書館の休み', [('駅の隣に図書館があります。', '车站旁有图书馆。'), ('水曜日は休みです。', '星期三休息。')])
]:
    segments = []
    elapsed = 0
    with wave.open(str(root/'lessons'/(name+'.wav')), 'wb') as target:
        for i, (ja, zh) in enumerate(text):
            tmp = root/'part.wav'
            subprocess.run(['say', '-v', 'Kyoko', '--data-format=LEI16@22050', '-o', str(tmp), ja], check=True)
            with wave.open(str(tmp)) as audio:
                if i == 0:
                    target.setparams(audio.getparams())
                target.writeframes(audio.readframes(audio.getnframes()))
                end = round(target.getnframes()*1000/audio.getframerate())
            tmp.unlink()
            phrases = {'一つ百円でした。': ['一つ', '百円', 'でした。'],
                       '水曜日は休みです。': ['水曜日は', '休み', 'です。']}.get(ja, [ja])
            assert ''.join(phrases) == ja
            segments.append(dict(index=i, tokens=[dict(surface=p, reading='') for p in phrases], chinese=zh,
                                 start_ms=elapsed, end_ms=end, paragraph=0))
            elapsed = end
    items.append(dict(title=title, jlpt_level='N5', audio_url='/audio/lessons/'+name+'.wav',
                      shadowing_enabled=True, shadowing_version=1, sentences=segments,
                      shadowing_config=dict(media_type='audio', media_duration_ms=elapsed, loop_count=3)))
(root/'fixtures.json').write_text(json.dumps(items))
