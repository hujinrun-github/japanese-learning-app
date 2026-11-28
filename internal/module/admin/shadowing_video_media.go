package admin

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"japanese-learning-app/internal/audio"
)

const (
	maxShadowingVideoBytes = 200 << 20
	maxShadowingMediaMS    = 10 * 60 * 1000
	maxShadowingDraftBytes = 2 << 20
)

func (h *Handler) shadowingMinIOClient() (*minio.Client, error) {
	endpoint, secure, err := adminMinIOEndpoint(h.cfg.MinIOEndpoint, h.cfg.MinIOUseSSL)
	if err != nil {
		return nil, fmt.Errorf("parse MinIO endpoint: %w", err)
	}
	if endpoint == "" || h.cfg.MinIOAccessKey == "" || h.cfg.MinIOSecretKey == "" {
		return nil, fmt.Errorf("video storage requires MinIO configuration")
	}
	client, err := newAdminMinIOClient(endpoint, h.cfg.MinIOAccessKey, h.cfg.MinIOSecretKey, secure)
	if err != nil {
		return nil, fmt.Errorf("connect to MinIO: %w", err)
	}
	return client, nil
}

func newAdminMinIOClient(endpoint, accessKey, secretKey string, secure bool) (*minio.Client, error) {
	return minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure: secure,
	})
}

func extractShadowingVideoAudio(ctx context.Context, client *minio.Client, bucket, key string) ([]byte, int64, error) {
	dir, err := os.MkdirTemp("", "shadowing-video-*")
	if err != nil {
		return nil, 0, fmt.Errorf("create media workspace: %w", err)
	}
	defer func() {
		if err := os.RemoveAll(dir); err != nil {
			slog.Error("remove media workspace", "err", err)
		}
	}()
	object, err := client.GetObject(ctx, bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, 0, fmt.Errorf("open stored video: %w", err)
	}
	defer func() {
		if err := object.Close(); err != nil {
			slog.Error("close stored video", "err", err)
		}
	}()
	videoFile, err := os.Create(filepath.Join(dir, "input"))
	if err != nil {
		return nil, 0, fmt.Errorf("create temporary video: %w", err)
	}
	size, copyErr := io.Copy(videoFile, io.LimitReader(object, maxShadowingVideoBytes+1))
	closeErr := videoFile.Close()
	if copyErr != nil {
		return nil, 0, fmt.Errorf("read stored video: %w", copyErr)
	}
	if closeErr != nil {
		return nil, 0, fmt.Errorf("close temporary video: %w", closeErr)
	}
	if size > maxShadowingVideoBytes {
		return nil, 0, fmt.Errorf("video exceeds 200 MiB")
	}

	wavPath := filepath.Join(dir, "reference.wav")
	// Keep audio timestamps aligned with video playback, including files whose
	// audio track starts after the first video frame.
	cmd := exec.CommandContext(ctx, "ffmpeg", "-nostdin", "-v", "error",
		"-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,avi,mpegts,flv,ogg,asf,mpeg",
		"-copyts", "-start_at_zero", "-i", videoFile.Name(),
		"-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-t", "601",
		"-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath)
	if output, err := cmd.CombinedOutput(); err != nil {
		return nil, 0, fmt.Errorf("extract audio with FFmpeg: %w: %s", err, bytes.TrimSpace(output))
	}
	wav, err := os.ReadFile(wavPath)
	if err != nil {
		return nil, 0, fmt.Errorf("read extracted WAV: %w", err)
	}
	duration, err := audio.WAVDuration(wav)
	if err != nil {
		return nil, 0, fmt.Errorf("read extracted WAV duration: %w", err)
	}
	if duration.Milliseconds() < 1 || duration.Milliseconds() > maxShadowingMediaMS {
		return nil, 0, fmt.Errorf("video must have audio and be within 10 minutes")
	}
	return wav, duration.Milliseconds(), nil
}

func (h *Handler) transcribeShadowingVideo(ctx context.Context, wav []byte) (string, error) {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	fields := [][2]string{{"language", "ja"}, {"response_format", "srt"}, {"temperature", "0"}}
	if h.cfg.ShadowingASRProvider == "whisper_cpp" {
		fields = append(fields, [2]string{"no_context", "true"})
	} else {
		fields = append(fields, [2]string{"model", h.cfg.ShadowingASRModel})
	}
	for _, field := range fields {
		if err := form.WriteField(field[0], field[1]); err != nil {
			return "", fmt.Errorf("write ASR field: %w", err)
		}
	}
	file, err := form.CreateFormFile("file", "speech.wav")
	if err != nil {
		return "", fmt.Errorf("create ASR audio part: %w", err)
	}
	if _, err := file.Write(wav); err != nil {
		return "", fmt.Errorf("write ASR audio: %w", err)
	}
	if err := form.Close(); err != nil {
		return "", fmt.Errorf("finish ASR request: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, h.cfg.ShadowingASRURL, &body)
	if err != nil {
		return "", fmt.Errorf("create ASR request: %w", err)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	if h.cfg.ShadowingASRAPIKey != "" {
		req.Header.Set("Authorization", "Bearer "+h.cfg.ShadowingASRAPIKey)
	}
	timeout := h.cfg.ShadowingASRTimeout
	if timeout <= 0 {
		timeout = 2 * time.Minute
	}
	client := http.Client{Timeout: timeout}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("call ASR endpoint: %w", err)
	}
	defer func() {
		if err := resp.Body.Close(); err != nil {
			slog.Error("close ASR response", "err", err)
		}
	}()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("ASR endpoint returned HTTP %d", resp.StatusCode)
	}
	subtitles, err := io.ReadAll(io.LimitReader(resp.Body, maxShadowingDraftBytes+1))
	if err != nil {
		return "", fmt.Errorf("read ASR subtitles: %w", err)
	}
	if len(subtitles) > maxShadowingDraftBytes {
		return "", fmt.Errorf("ASR subtitles are too large")
	}
	return string(subtitles), nil
}

func saveShadowingReferenceAudio(ctx context.Context, db *sql.DB, client *minio.Client, bucket string, wav []byte) (int64, error) {
	sum := fmt.Sprintf("%x", sha256.Sum256(wav))
	key := "lessons/shadowing/reference/" + sum + ".wav"
	if _, err := client.PutObject(ctx, bucket, key, bytes.NewReader(wav), int64(len(wav)), minio.PutObjectOptions{ContentType: "audio/wav"}); err != nil {
		return 0, fmt.Errorf("store shadowing reference WAV: %w", err)
	}
	var id int64
	err := db.QueryRowContext(ctx, `
		INSERT INTO audio_objects (bucket, object_key, kind, visibility, content_sha256, size_bytes, mime_type)
		VALUES ($1, $2, 'lesson_shadowing', 'public', $3, $4, 'audio/wav')
		ON CONFLICT (bucket, object_key) DO UPDATE SET deleted_at = NULL
		WHERE audio_objects.kind = EXCLUDED.kind AND audio_objects.content_sha256 = EXCLUDED.content_sha256
		    AND audio_objects.visibility = EXCLUDED.visibility
		RETURNING id`, bucket, key, sum, len(wav)).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("register shadowing reference audio: %w", err)
	}
	return id, nil
}
