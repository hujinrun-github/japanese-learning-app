# Video Storage

This project stores video binaries outside PostgreSQL. PostgreSQL stores only
metadata and lesson references.

## PostgreSQL Schema

- `video_objects` stores video object metadata:
  - `bucket`
  - `object_key`
  - `kind`
  - `visibility`
  - `content_sha256`
  - `size_bytes`
  - `mime_type`
  - `metadata_json`
  - `owner_user_id`
  - `deleted_at`
- `lessons.video_object_id` references `video_objects(id)`.
- `lessons.shadowing_config_json` may also contain URL-based media fields:
  - `media_type: "video"`
  - `media_url`
  - `video_url`

## Runtime Contract

Lesson APIs expose both `audio_url` and `video_url`.

- Audio lessons use `audio_url`.
- Video lessons use `video_url`.
- For video material packs, the Postgres importer copies top-level `video_url`
  into `shadowing_config_json.video_url`.
- If `shadowing_config.media_type` is `video` and no `media_url` exists, the
  importer also sets `shadowing_config_json.media_url` to the same video URL.
- If a lesson references `video_object_id`, the Postgres lesson store exposes
  `/api/v1/videos/{id}/stream` as the fallback `video_url`.
- `/api/v1/videos/{id}/stream` streams public `video_objects` from MinIO. The
  endpoint requires `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, and
  `MINIO_SECRET_KEY`; missing storage configuration returns
  `ERR_VIDEO_STORAGE_UNAVAILABLE`.

## Create a video shadowing lesson

1. Open **Shadowing** in the admin navigation. In **Create a shadowing lesson
   from video**, select a video and select **Upload and generate draft**. You
   can also enter an existing uploaded video ID. Optionally attach a UTF-8 SRT
   or WebVTT file to use its text and time ranges.
2. Preview the video and review the Japanese, Chinese translations and
   timestamps. Enter a title and JLPT level.
3. Select **Publish shadowing lesson**. The learner app can open the new
   lesson immediately. Publishing adds furigana from the Japanese dictionary
   and stores a WAV reference track in MinIO for pronunciation scoring.
   A title and level that already exist are rejected.

The admin host requires `ffmpeg` on its PATH and write access to the configured
`MINIO_BUCKET_VIDEO` bucket. Uploads are limited to 200 MiB and a 10-minute audio
track. Without a subtitle file, configure `SPEAKING_ASR_URL`,
`SPEAKING_ASR_PROVIDER` and `SPEAKING_ASR_MODEL` for a Japanese Whisper endpoint
that supports SRT responses. Set `SHADOWING_ASR_API_KEY` if that endpoint needs
a bearer token. Set `AI_API_KEY`, `AI_API_ENDPOINT` and `AI_MODEL` to generate
Simplified Chinese translations. If automatic translation is unavailable,
provide the translations in the draft before publishing.
