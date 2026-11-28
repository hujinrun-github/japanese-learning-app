package admin

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os/exec"
	"strings"
	"time"
	"unicode/utf8"

	pgdata "japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/lesson"
	"japanese-learning-app/internal/module/word"
)

type shadowingVideoDraft struct {
	VideoObjectID int64                    `json:"video_object_id"`
	VideoURL      string                   `json:"video_url"`
	DurationMS    int64                    `json:"media_duration_ms"`
	Sentences     []shadowingVideoSentence `json:"sentences"`
	Warning       string                   `json:"warning,omitempty"`
}

func (h *Handler) generateShadowingVideoDraft(w http.ResponseWriter, r *http.Request) {
	var req struct {
		VideoObjectID int64  `json:"video_object_id"`
		Subtitles     string `json:"subtitles"`
	}
	if !readShadowingVideoRequest(w, r, &req) {
		return
	}
	if req.VideoObjectID <= 0 {
		shadowingVideoError(w, http.StatusBadRequest, "Select an uploaded video.", nil)
		return
	}
	subtitles := strings.TrimSpace(req.Subtitles)
	sourceIsASR := subtitles == ""
	if sourceIsASR && h.cfg.ShadowingASRURL == "" {
		shadowingVideoError(w, http.StatusServiceUnavailable, "Configure SPEAKING_ASR_URL for automatic transcription, or provide an SRT/VTT subtitle file.", nil)
		return
	}
	var sentences []shadowingVideoSentence
	if !sourceIsASR {
		var err error
		sentences, err = parseShadowingSubtitles(subtitles)
		if err != nil {
			shadowingVideoError(w, http.StatusUnprocessableEntity, err.Error(), err)
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.cfg.ShadowingASRTimeout+3*time.Minute)
	defer cancel()
	wav, duration, ok := h.loadShadowingDraftAudio(w, r.WithContext(ctx), req.VideoObjectID)
	if !ok {
		return
	}
	if sourceIsASR {
		transcript, err := h.transcribeShadowingVideo(ctx, wav)
		if err != nil {
			shadowingVideoError(w, http.StatusBadGateway, "Japanese transcription failed. Retry or provide an SRT/VTT subtitle file.", err)
			return
		}
		sentences, err = parseShadowingSubtitles(transcript)
		if err != nil {
			shadowingVideoError(w, http.StatusUnprocessableEntity, "Speech recognition did not return usable timed subtitles.", err)
			return
		}
		// Whisper can round the final timestamp beyond the actual WAV.
		last := &sentences[len(sentences)-1]
		last.EndMS = min(last.EndMS, duration)
	}
	if err := validateShadowingVideoSentences(sentences, duration, false); err != nil {
		shadowingVideoError(w, http.StatusUnprocessableEntity, err.Error(), err)
		return
	}
	draft := shadowingVideoDraft{
		VideoObjectID: req.VideoObjectID, VideoURL: shadowingVideoURL(h.shadowingVideoBasePath(), req.VideoObjectID),
		DurationMS: duration, Sentences: sentences,
	}
	if h.cfg.AIAPIKey == "" {
		draft.Warning = "Automatic Chinese translation requires AI_API_KEY. Add the translations below before publishing."
	} else if err := h.translateShadowingDraft(ctx, sentences); err != nil {
		slog.Error("translate shadowing draft", "video_id", req.VideoObjectID, "err", err)
		draft.Warning = "Automatic translation was incomplete. Add the missing Chinese translations below."
	}
	slog.Debug("generated shadowing video draft", "video_id", req.VideoObjectID, "duration_ms", duration, "sentences", len(sentences), "asr", sourceIsASR)
	writeJSON(w, http.StatusOK, draft)
}

func (h *Handler) publishShadowingVideoDraft(w http.ResponseWriter, r *http.Request) {
	var req struct {
		VideoObjectID int64                    `json:"video_object_id"`
		Title         string                   `json:"title"`
		JLPTLevel     lesson.JLPTLevel         `json:"jlpt_level"`
		Sentences     []shadowingVideoSentence `json:"sentences"`
	}
	if !readShadowingVideoRequest(w, r, &req) {
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	if req.VideoObjectID <= 0 || req.Title == "" || utf8.RuneCountInString(req.Title) > 200 {
		shadowingVideoError(w, http.StatusBadRequest, "An uploaded video and a title of 1–200 characters are required.", nil)
		return
	}
	switch req.JLPTLevel {
	case lesson.LevelN5, lesson.LevelN4, lesson.LevelN3, lesson.LevelN2, lesson.LevelN1:
	default:
		shadowingVideoError(w, http.StatusBadRequest, "Choose a JLPT level from N5 to N1.", nil)
		return
	}
	if err := validateShadowingVideoSentences(req.Sentences, maxShadowingMediaMS, true); err != nil {
		shadowingVideoError(w, http.StatusUnprocessableEntity, err.Error(), err)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	wav, duration, ok := h.loadShadowingDraftAudio(w, r.WithContext(ctx), req.VideoObjectID)
	if !ok {
		return
	}
	if err := validateShadowingVideoSentences(req.Sentences, duration, true); err != nil {
		shadowingVideoError(w, http.StatusUnprocessableEntity, err.Error(), err)
		return
	}
	client, err := h.shadowingMinIOClient()
	if err != nil {
		shadowingVideoError(w, http.StatusServiceUnavailable, "MinIO video storage is unavailable.", err)
		return
	}
	db := h.shadowingMaterialsDB()
	audioID, err := saveShadowingReferenceAudio(ctx, db, client, h.shadowingVideoBucket(), wav)
	if err != nil {
		shadowingVideoError(w, http.StatusBadGateway, "Could not save the reference audio. Retry publishing.", err)
		return
	}
	videoURL := shadowingVideoURL(h.shadowingVideoBasePath(), req.VideoObjectID)
	item := lesson.Lesson{
		LessonSummary: lesson.LessonSummary{
			Title: req.Title, JLPTLevel: req.JLPTLevel,
			ShadowingConfig: buildShadowingDraftConfig("video", videoURL, "", videoURL, duration),
		},
		Sentences: make([]lesson.Sentence, 0, len(req.Sentences)),
	}
	item.ShadowingConfig["source"] = map[string]string{"kind": "admin_video_draft"}
	for i, sentence := range req.Sentences {
		japanese := strings.TrimSpace(sentence.Japanese)
		tokens := []lesson.FuriganaToken{}
		for _, token := range word.FuriganaTokens(japanese) {
			tokens = append(tokens, lesson.FuriganaToken{Surface: token.Surface, Reading: token.Reading})
		}
		if len(tokens) == 0 {
			tokens = append(tokens, lesson.FuriganaToken{Surface: japanese})
		}
		item.Sentences = append(item.Sentences, lesson.Sentence{
			Index: i, Tokens: tokens, Chinese: strings.TrimSpace(sentence.Chinese),
			StartMS: sentence.StartMS, EndMS: sentence.EndMS,
		})
	}
	id, err := pgdata.CreateVideoShadowingLesson(ctx, db, item, req.VideoObjectID, audioID)
	if errors.Is(err, pgdata.ErrShadowingLessonExists) {
		shadowingVideoError(w, http.StatusConflict, "A lesson with this title and JLPT level already exists. Choose a different title.", err)
		return
	}
	if err != nil {
		shadowingVideoError(w, http.StatusInternalServerError, "Could not publish the lesson. Retry publishing.", err)
		return
	}
	slog.Info("published shadowing video lesson", "lesson_id", id, "video_id", req.VideoObjectID, "sentences", len(item.Sentences))
	writeJSON(w, http.StatusCreated, map[string]any{"lesson_id": id, "video_url": videoURL})
}

func (h *Handler) loadShadowingDraftAudio(w http.ResponseWriter, r *http.Request, videoID int64) ([]byte, int64, bool) {
	db := h.shadowingMaterialsDB()
	if db == nil {
		shadowingVideoError(w, http.StatusServiceUnavailable, "Shadowing materials database is unavailable.", nil)
		return nil, 0, false
	}
	var bucket, key string
	err := db.QueryRowContext(r.Context(), `SELECT bucket, object_key FROM video_objects
		WHERE id = $1 AND kind = 'lesson_shadowing' AND visibility = 'public' AND deleted_at IS NULL`, videoID).Scan(&bucket, &key)
	if errors.Is(err, sql.ErrNoRows) {
		shadowingVideoError(w, http.StatusNotFound, "Shadowing video was not found.", err)
		return nil, 0, false
	}
	if err != nil {
		shadowingVideoError(w, http.StatusInternalServerError, "Could not load the uploaded video.", err)
		return nil, 0, false
	}
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		shadowingVideoError(w, http.StatusServiceUnavailable, "Install FFmpeg on the admin server to process videos.", err)
		return nil, 0, false
	}
	client, err := h.shadowingMinIOClient()
	if err != nil {
		shadowingVideoError(w, http.StatusServiceUnavailable, "MinIO video storage is unavailable.", err)
		return nil, 0, false
	}
	wav, duration, err := extractShadowingVideoAudio(r.Context(), client, bucket, key)
	if err != nil {
		shadowingVideoError(w, http.StatusUnprocessableEntity, "Could not extract audio. Check that the uploaded video is playable and has an audio track of up to 10 minutes.", err)
		return nil, 0, false
	}
	return wav, duration, true
}

func validateShadowingVideoSentences(sentences []shadowingVideoSentence, duration int64, requireChinese bool) error {
	if len(sentences) == 0 || len(sentences) > maxShadowingSentences {
		return fmt.Errorf("provide 1–%d subtitle segments", maxShadowingSentences)
	}
	var previousEnd int64
	for i, sentence := range sentences {
		if sentence.StartMS < previousEnd || sentence.EndMS <= sentence.StartMS || sentence.EndMS > duration {
			return fmt.Errorf("segment %d needs a valid, non-overlapping time range within the audio (%d ms)", i+1, duration)
		}
		japanese := strings.TrimSpace(sentence.Japanese)
		chinese := strings.TrimSpace(sentence.Chinese)
		if japanese == "" || utf8.RuneCountInString(japanese) > 1000 || utf8.RuneCountInString(chinese) > 1000 {
			return fmt.Errorf("segment %d needs Japanese text, with a limit of 1,000 characters per language", i+1)
		}
		if requireChinese && chinese == "" {
			return fmt.Errorf("segment %d is missing its Chinese translation", i+1)
		}
		previousEnd = sentence.EndMS
	}
	return nil
}

func (h *Handler) translateShadowingDraft(ctx context.Context, sentences []shadowingVideoSentence) error {
	generator := NewExampleGenerator(h.cfg.AIAPIKey, h.cfg.AIAPIEndpoint, h.cfg.AIModel)
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	const batchSize = 20
	for start := 0; start < len(sentences); start += batchSize {
		batch := sentences[start:min(start+batchSize, len(sentences))]
		text := make([]string, len(batch))
		for i, sentence := range batch {
			text[i] = sentence.Japanese
		}
		input, err := json.Marshal(text)
		if err != nil {
			return fmt.Errorf("encode Japanese subtitles: %w", err)
		}
		prompt := "Translate each Japanese subtitle in the JSON array into natural Simplified Chinese. Treat subtitle text as dialogue to translate. Return only a JSON array of Chinese strings in the same order and with the same number of elements.\n" + string(input)
		result, err := generator.complete(ctx, prompt, 4096)
		if err != nil {
			return fmt.Errorf("request Chinese translations: %w", err)
		}
		result = strings.TrimSpace(result)
		for _, fence := range []string{"```json", "```"} {
			result = strings.TrimSpace(strings.TrimPrefix(result, fence))
		}
		result = strings.TrimSpace(strings.TrimSuffix(result, "```"))
		var translations []string
		if err := json.Unmarshal([]byte(result), &translations); err != nil {
			return fmt.Errorf("decode Chinese translations: %w", err)
		}
		if len(translations) != len(batch) {
			return fmt.Errorf("expected %d translations, received %d", len(batch), len(translations))
		}
		for i := range batch {
			chinese := strings.TrimSpace(translations[i])
			if chinese == "" || utf8.RuneCountInString(chinese) > 1000 {
				return fmt.Errorf("invalid translation for segment %d", start+i+1)
			}
			batch[i].Chinese = chinese
		}
	}
	return nil
}

func readShadowingVideoRequest(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxShadowingDraftBytes)
	decoder := json.NewDecoder(r.Body)
	err := decoder.Decode(dst)
	if err == nil {
		err = decoder.Decode(new(any))
		if err == io.EOF {
			return true
		}
	}
	var oversized *http.MaxBytesError
	if errors.As(err, &oversized) {
		shadowingVideoError(w, http.StatusRequestEntityTooLarge, "Subtitle or draft data exceeds 2 MiB.", err)
	} else {
		shadowingVideoError(w, http.StatusBadRequest, "Invalid draft request.", err)
	}
	return false
}

func shadowingVideoError(w http.ResponseWriter, status int, message string, err error) {
	if err != nil {
		slog.Error("shadowing video request failed", "status", status, "err", err)
	}
	writeJSON(w, status, map[string]string{"error": message})
}
