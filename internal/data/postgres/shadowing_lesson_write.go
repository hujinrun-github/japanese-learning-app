package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"unicode/utf8"

	"japanese-learning-app/internal/module/lesson"
)

var ErrShadowingLessonExists = errors.New("a lesson with this title and JLPT level already exists")

// CreateVideoShadowingLesson publishes a new lesson and its sentences together.
// The uniqueness constraint prevents repeated or simultaneous requests from
// replacing a published lesson and invalidating its learners' progress.
func CreateVideoShadowingLesson(ctx context.Context, db *sql.DB, item lesson.Lesson, videoID, audioID int64) (int64, error) {
	config, err := json.Marshal(item.ShadowingConfig)
	if err != nil {
		return 0, fmt.Errorf("encode shadowing config: %w", err)
	}
	charCount := 0
	for _, sentence := range item.Sentences {
		for _, token := range sentence.Tokens {
			charCount += utf8.RuneCountInString(token.Surface)
		}
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("begin shadowing lesson publication: %w", err)
	}
	defer func() {
		if err := tx.Rollback(); err != nil && !errors.Is(err, sql.ErrTxDone) {
			slog.Error("rollback shadowing lesson", "err", err)
		}
	}()
	var id int64
	err = tx.QueryRowContext(ctx, `
		INSERT INTO lessons (title, jlpt_level, tags, char_count, video_object_id, audio_object_id,
		                     shadowing_enabled, shadowing_config_json)
		VALUES ($1, $2, ARRAY['shadowing'], $3, $4, $5, true, $6::jsonb)
		ON CONFLICT (title, jlpt_level) DO NOTHING
		RETURNING id`, item.Title, item.JLPTLevel, charCount, videoID, audioID, config).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrShadowingLessonExists
	}
	if err != nil {
		return 0, fmt.Errorf("insert shadowing lesson: %w", err)
	}
	for _, sentence := range item.Sentences {
		tokens, err := json.Marshal(sentence.Tokens)
		if err != nil {
			return 0, fmt.Errorf("encode shadowing sentence %d: %w", sentence.Index, err)
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO lesson_sentences (lesson_id, position, tokens, chinese, start_ms, end_ms)
			VALUES ($1, $2, $3::jsonb, $4, $5, $6)`, id, sentence.Index, tokens, sentence.Chinese, sentence.StartMS, sentence.EndMS)
		if err != nil {
			return 0, fmt.Errorf("insert shadowing sentence %d: %w", sentence.Index, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("commit shadowing lesson: %w", err)
	}
	return id, nil
}
