# 视频影子跟读素材脚本

在仓库根目录运行 `go run ./scripts/shadowing_material`。依赖项目的 Go 工具链、`ffmpeg`、`ffprobe` 和 Python 3。仅在本地转写时需要 `whisper-cli` 和本地模型文件。

## 准备和校对

```bash
go run ./scripts/shadowing_material prepare \
  --video ~/Downloads/lesson.mp4 --out /tmp/my-shadowing-lesson \
  --title '我的日语跟读练习' --level N3 \
  --model "$WHISPER_MODEL"
```

- 默认处理整片。`--start 4m22s --duration 41s` 可截取片段。`--vad-model` 可指定本地 Whisper VAD 模型。
- 已有字幕时，用 `--subtitles` 指定 SRT、VTT 或 JSON 文件，时间从输出视频的 0 秒起算。JSON 格式与生成的 `captions.json` 相同。
- 可选 `--ollama-model` 使用本机 `127.0.0.1:11434` 上已安装的模型生成中文草稿。已有中文会保留。也可直接填写中文，无需模型或 API Token。
- 校对 `captions.json` 中的日文、中文和时间戳。需要覆盖词典读音时，为该句填写 `tokens`，例如 `[{"surface":"駅弁","reading":"えきべん"},{"surface":"です。","reading":""}]`。有手工 tokens 时，拼接后的原文必须与 `japanese` 一致。
- `source.json` 保存来源和许可。可先用 `--source` 传入，或在准备完成后填写。共享环境应记录 `source_type`、`source_name`、`license`、`permission_note` 和 `subtitle_source`。开放许可素材还需填写 `source_url`。

```bash
go run ./scripts/shadowing_material build --out /tmp/my-shadowing-lesson
```

`build` 补齐词典假名并生成通过现有校验器的 `lesson.json` 和 `validation-report.json`。报告列出过长、过短和词典缺少读音的字幕编号。校对后可重复运行 `build`，素材目录内容会保留。转写原样输出另存为 `transcript.json` 和 `transcript.srt`。

## 指定写入的存储

执行导入前，目标 PostgreSQL 应已运行应用迁移。用 `--database-env` 指定存放连接串的环境变量名。可加 `--expect-database` 检查数据库名。导入会先重建并校验素材包。

### 本地文件和 PostgreSQL

`--static-dir` 和 `--audio-dir` 分别对应目标学习端的 `TEMPLATE_DIR` 和 `AUDIO_STORE_PATH`。使用本机预览时，选独立的本地测试库。

```bash
go run ./scripts/shadowing_material import \
  --out /tmp/my-shadowing-lesson --reviewed --target local \
  --database-env DATABASE_URL_TEST \
  --static-dir /path/to/preview/dist --audio-dir /path/to/preview/audio
```

### MinIO 和 PostgreSQL

用 `--minio-endpoint`、`--video-bucket`、`--audio-bucket` 指定对象存储，桶应已存在。凭据通过环境变量 `MINIO_ACCESS_KEY`、`MINIO_SECRET_KEY` 和可选的 `MINIO_SESSION_TOKEN` 提供。目标学习端的 MinIO 配置需能读取所选桶。

```bash
go run ./scripts/shadowing_material import \
  --out /tmp/my-shadowing-lesson --reviewed --target minio \
  --database-env SHADOWING_DATABASE_URL \
  --minio-endpoint https://minio.example.com \
  --video-bucket lesson-videos --audio-bucket lesson-audio
```

MinIO 导入使用审核过的来源记录。来源类型可用 `owned`、`licensed`、`open_license`、`tts_generated` 或 `user_supplied_file`。用户提供的文件使用 `user_supplied_file`，如实记录许可信息与用户的导入指示。审核后加 `--reviewed` 才会写入。

完成后打印课程 ID、跟读页面和音视频地址。相同内容与目标可重跑并复用原课程。遇到同标题、同级别但内容或目标不同的现有课程时，脚本会报错。对象存储上传成功、数据库提交失败时可直接重跑，已校验的对象会复用。
