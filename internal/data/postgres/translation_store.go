package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"japanese-learning-app/internal/module/mistake"
	"japanese-learning-app/internal/module/translation"
	"japanese-learning-app/internal/store"
)

type TranslationStore struct {
	db       queryer
	now      func() time.Time
	location *time.Location
}

func NewTranslationStore(db queryer, deps store.StoreDeps) *TranslationStore {
	return &TranslationStore{
		db:       db,
		now:      currentTimeFunc(deps.Clock),
		location: appLocation(deps.AppTimezone),
	}
}

func (s *TranslationStore) GetDailyProgress(ctx context.Context, userID int64, resolveTarget translation.StudyPlanTarget) (translation.DailyProgress, error) {
	var dailyGoals, profileLevels string
	var rawPlan sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT u.daily_goals_json::text, p.plan_json::text, to_json(u.jlpt_levels)::text
		FROM users u LEFT JOIN study_plans p ON p.user_id = u.id
		WHERE u.id = $1`, userID).Scan(&dailyGoals, &rawPlan, &profileLevels)
	if err != nil {
		return translation.DailyProgress{}, fmt.Errorf("read translation targets: %w", translateError(err))
	}

	goal := parseDailyGoals(dailyGoals)["translation"]
	now := s.now().In(s.location)
	if rawPlan.Valid && resolveTarget != nil {
		target, loc, err := resolveTarget(rawPlan.String, now)
		if err != nil {
			return translation.DailyProgress{}, fmt.Errorf("resolve scheduled translation target: %w", err)
		}
		if target > 0 {
			goal = target
			now = now.In(loc)
		}
	}

	levels := translationLevelScope(profileLevels)
	completed, err := countTranslationsToday(ctx, s.db, userID, now, levels)
	if err != nil {
		return translation.DailyProgress{}, err
	}
	slog.DebugContext(ctx, "resolved daily translation progress", "user_id", userID, "date", now.Format(time.DateOnly), "goal", goal, "completed", completed, "levels", levels)
	return translation.DailyProgress{Goal: goal, Completed: completed, Levels: levels}, nil
}

func translationLevelScope(profileLevels string) []string {
	var valid []string
	for _, level := range parseJLPTLevels(profileLevels) {
		switch level {
		case "N5", "N4", "N3", "N2", "N1":
			if !slices.Contains(valid, level) {
				valid = append(valid, level)
			}
		}
	}
	if len(valid) == 0 {
		return []string{"N5"}
	}
	return valid
}

func countTranslationsToday(ctx context.Context, db queryer, userID int64, now time.Time, levels []string) (int, error) {
	start, end := dayWindow(now)
	count, err := countRows(ctx, db, `SELECT COUNT(*)
		FROM translation_records r JOIN translation_sentences s ON s.id = r.sentence_id
		WHERE r.user_id = $1 AND r.practiced_at >= $2 AND r.practiced_at < $3
		  AND s.jlpt_level = ANY(string_to_array($4, ','))`, userID, start.UTC(), end.UTC(), strings.Join(levels, ","))
	if err != nil {
		return 0, fmt.Errorf("count today's translations: %w", err)
	}
	return count, nil
}

func (s *TranslationStore) ListAllSentences(sourceID int64, direction string, offset, limit int) ([]translation.TranslationSentence, int, error) {
	where, args := buildTranslationSentenceFilter(sourceID, direction)

	total, err := countRows(context.Background(), s.db, `SELECT COUNT(*) FROM translation_sentences `+where, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("postgres.TranslationStore.ListAllSentences count: %w", err)
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf(
		`SELECT id, source_id, direction, source_text, reference_translation, position, jlpt_level
		 FROM translation_sentences
		 %s
		 ORDER BY updated_at DESC, id DESC
		 LIMIT $%d OFFSET $%d`,
		where,
		len(args)-1,
		len(args),
	)

	rows, err := s.db.QueryContext(context.Background(), query, args...)
	if err != nil {
		return nil, 0, fmt.Errorf("postgres.TranslationStore.ListAllSentences query: %w", translateError(err))
	}
	defer rows.Close()

	items, err := scanTranslationSentences(rows)
	if err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func (s *TranslationStore) SaveSentence(sent translation.TranslationSentence) (int64, error) {
	sourceID, err := s.ensureSourceID(sent.SourceID)
	if err != nil {
		return 0, err
	}

	var id int64
	err = s.db.QueryRowContext(
		context.Background(),
		`INSERT INTO translation_sentences (source_id, direction, source_text, reference_translation, position, jlpt_level, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7)
		 RETURNING id`,
		sourceID,
		sent.Direction,
		sent.SourceText,
		sent.ReferenceTranslation,
		sent.Position,
		sent.JLPTLevel,
		s.now().UTC(),
	).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("postgres.TranslationStore.SaveSentence: %w", translateError(err))
	}
	return id, nil
}

func (s *TranslationStore) UpdateSentence(sent translation.TranslationSentence) error {
	sourceID, err := s.ensureSourceID(sent.SourceID)
	if err != nil {
		return err
	}

	_, err = s.db.ExecContext(
		context.Background(),
		`UPDATE translation_sentences
		 SET source_id = $2,
		     direction = $3,
		     source_text = $4,
		     reference_translation = $5,
		     position = $6,
		     updated_at = $7
		 WHERE id = $1`,
		sent.ID,
		sourceID,
		sent.Direction,
		sent.SourceText,
		sent.ReferenceTranslation,
		sent.Position,
		s.now().UTC(),
	)
	if err != nil {
		return fmt.Errorf("postgres.TranslationStore.UpdateSentence: %w", translateError(err))
	}
	return nil
}

func (s *TranslationStore) DeleteSentence(id int64) error {
	return withQueryerTx(context.Background(), s.db, func(tx queryer) error {
		if _, err := tx.ExecContext(context.Background(), `DELETE FROM translation_records WHERE sentence_id = $1`, id); err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSentence delete records: %w", translateError(err))
		}
		if _, err := tx.ExecContext(context.Background(), `DELETE FROM translation_sentences WHERE id = $1`, id); err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSentence delete sentence: %w", translateError(err))
		}
		return nil
	})
}

func (s *TranslationStore) ensureSourceID(sourceID int64) (int64, error) {
	if sourceID > 0 {
		return sourceID, nil
	}

	var id int64
	err := s.db.QueryRowContext(
		context.Background(),
		`INSERT INTO translation_sources (title, source_type, source_url, api_endpoint, raw_content, created_at)
		 VALUES ($1, 'manual', '', '', '', $2)
		 RETURNING id`,
		"Admin Manual",
		s.now().UTC(),
	).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("postgres.TranslationStore.ensureSourceID: %w", translateError(err))
	}
	return id, nil
}

func buildTranslationSentenceFilter(sourceID int64, direction string) (string, []any) {
	var clauses []string
	var args []any
	if sourceID > 0 {
		args = append(args, sourceID)
		clauses = append(clauses, fmt.Sprintf("source_id = $%d", len(args)))
	}
	if direction != "" {
		args = append(args, direction)
		clauses = append(clauses, fmt.Sprintf("direction = $%d", len(args)))
	}
	if len(clauses) == 0 {
		return "", args
	}
	return "WHERE " + strings.Join(clauses, " AND "), args
}

// ── App-side methods (translation.StoreInterface) ──────────────────────────

func (s *TranslationStore) SaveSource(src translation.TranslationSource) (int64, error) {
	if src.SourceType == "" {
		src.SourceType = "manual"
	}

	var id int64
	err := s.db.QueryRowContext(
		context.Background(),
		`INSERT INTO translation_sources (title, source_type, source_url, api_endpoint, raw_content, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING id`,
		src.Title,
		src.SourceType,
		src.SourceURL,
		src.APIEndpoint,
		src.RawContent,
		s.now().UTC(),
	).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("postgres.TranslationStore.SaveSource: %w", translateError(err))
	}
	return id, nil
}

func (s *TranslationStore) ListSources() ([]translation.TranslationSource, error) {
	rows, err := s.db.QueryContext(
		context.Background(),
		`SELECT s.id, s.title, s.source_type, s.source_url, s.api_endpoint, s.raw_content, s.created_at,
		        COALESCE(levels.jlpt_levels, '[]'::json)::text
		 FROM translation_sources s
		 CROSS JOIN LATERAL (
		     SELECT json_agg(DISTINCT jlpt_level ORDER BY jlpt_level DESC) AS jlpt_levels
		     FROM translation_sentences
		     WHERE source_id = s.id AND jlpt_level IN ('N5','N4','N3','N2','N1')
		 ) levels
		 ORDER BY s.created_at DESC, s.id DESC`,
	)
	if err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListSources query: %w", translateError(err))
	}
	defer rows.Close()

	var items []translation.TranslationSource
	for rows.Next() {
		var item translation.TranslationSource
		var levelsJSON string
		if err := rows.Scan(
			&item.ID,
			&item.Title,
			&item.SourceType,
			&item.SourceURL,
			&item.APIEndpoint,
			&item.RawContent,
			&item.CreatedAt,
			&levelsJSON,
		); err != nil {
			return nil, fmt.Errorf("postgres.TranslationStore.ListSources scan: %w", translateError(err))
		}
		if err := json.Unmarshal([]byte(levelsJSON), &item.JLPTLevels); err != nil {
			return nil, fmt.Errorf("postgres.TranslationStore.ListSources decode levels: %w", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListSources rows: %w", translateError(err))
	}
	if items == nil {
		items = make([]translation.TranslationSource, 0)
	}
	return items, nil
}

func (s *TranslationStore) ListSentencesBySource(sourceID int64) ([]translation.TranslationSentence, error) {
	rows, err := s.db.QueryContext(
		context.Background(),
		// 练习题乱序返回，避免按 position 连续出题时相邻句子互相泄露上下文。
		`SELECT id, source_id, direction, source_text, reference_translation, position, jlpt_level
		 FROM translation_sentences
		 WHERE source_id = $1
		 ORDER BY RANDOM()`,
		sourceID,
	)
	if err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListSentencesBySource query: %w", translateError(err))
	}
	defer rows.Close()

	items, err := scanTranslationSentences(rows)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = make([]translation.TranslationSentence, 0)
	}
	return items, nil
}

func (s *TranslationStore) GetSentenceByID(id int64) (*translation.TranslationSentence, error) {
	var item translation.TranslationSentence
	var pointsJSON string
	err := s.db.QueryRowContext(
		context.Background(),
		`SELECT id, source_id, direction, source_text, reference_translation, position, jlpt_level, array_to_json(points)::text
		 FROM translation_sentences WHERE id = $1`,
		id,
	).Scan(
		&item.ID,
		&item.SourceID,
		&item.Direction,
		&item.SourceText,
		&item.ReferenceTranslation,
		&item.Position,
		&item.JLPTLevel,
		&pointsJSON,
	)
	if err != nil {
		if errors.Is(translateError(err), sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("postgres.TranslationStore.GetSentenceByID: %w", translateError(err))
	}
	if err := json.Unmarshal([]byte(pointsJSON), &item.GrammarPoints); err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.GetSentenceByID grammar points: %w", err)
	}
	return &item, nil
}

func (s *TranslationStore) ListUnpracticedSentences(ctx context.Context, userID, sourceID int64, limit int, levels []string) ([]translation.TranslationSentence, error) {
	rows, err := s.db.QueryContext(
		ctx,
		`WITH practiced AS (
		    SELECT DISTINCT ts.direction, TRIM(ts.source_text) AS prompt
		    FROM translation_records tr
		    JOIN translation_sentences ts ON ts.id = tr.sentence_id
		    WHERE tr.user_id = $1
		 ), candidates AS (
		    SELECT ts.id, ts.source_id, ts.direction, ts.source_text, ts.reference_translation, ts.position, ts.jlpt_level,
		    ROW_NUMBER() OVER (
		        PARTITION BY ts.direction, TRIM(ts.source_text) ORDER BY ts.position, ts.id
		    ) AS prompt_rank
		    FROM translation_sentences ts
		    WHERE ($2::bigint = 0 OR ts.source_id = $2)
		      AND ($4::text = '' OR ts.jlpt_level = ANY(string_to_array($4, ',')))
		      AND NOT EXISTS (
		          SELECT 1 FROM practiced p
		          WHERE p.direction = ts.direction AND p.prompt = TRIM(ts.source_text)
		      )
		 )
		 SELECT id, source_id, direction, source_text, reference_translation, position, jlpt_level
		 FROM candidates
		 WHERE prompt_rank = 1
		 ORDER BY RANDOM()
		 LIMIT NULLIF($3::int, 0)`,
		userID, sourceID, limit, strings.Join(levels, ","),
	)
	if err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListUnpracticedSentences query: %w", translateError(err))
	}
	defer rows.Close()

	items, err := scanTranslationSentences(rows)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = make([]translation.TranslationSentence, 0)
	}
	return items, nil
}

func (s *TranslationStore) SaveRecord(r translation.TranslationRecord) (int64, error) {
	feedbackJSON := []byte("{}")
	if r.AIFeedback != nil {
		raw, err := json.Marshal(r.AIFeedback)
		if err != nil {
			return 0, fmt.Errorf("postgres.TranslationStore.SaveRecord marshal ai_feedback: %w", err)
		}
		feedbackJSON = raw
	}

	var assessmentJSON *string
	if r.Assessment != nil {
		raw, err := json.Marshal(r.Assessment)
		if err != nil {
			return 0, fmt.Errorf("postgres.TranslationStore.SaveRecord marshal local assessment: %w", err)
		}
		serialized := string(raw)
		assessmentJSON = &serialized
	}

	sent, err := s.GetSentenceByID(r.SentenceID)
	if err != nil {
		return 0, err
	}
	if sent == nil {
		return 0, fmt.Errorf("postgres.TranslationStore.SaveRecord sentence %d: %w", r.SentenceID, sql.ErrNoRows)
	}

	reference := sent.ReferenceTranslation
	if r.Assessment != nil {
		reference = r.ReferenceTranslation
	}

	practicedAt := r.PracticedAt
	if practicedAt.IsZero() {
		practicedAt = s.now().UTC()
	}

	ctx := context.Background()
	var id int64
	saveAttempt := func(db queryer) error {
		err := db.QueryRowContext(
			ctx,
			`INSERT INTO translation_records
			 (user_id, sentence_id, user_translation, score, rule_score, ai_feedback_json,
			  source_text_snapshot, direction_snapshot, reference_translation_snapshot, position_snapshot, practiced_at, local_assessment_json)
			 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12::jsonb)
			 RETURNING id`,
			r.UserID,
			r.SentenceID,
			r.UserTranslation,
			r.Score,
			r.RuleScore,
			string(feedbackJSON),
			sent.SourceText,
			sent.Direction,
			reference,
			sent.Position,
			practicedAt.UTC(),
			assessmentJSON,
		).Scan(&id)
		if err != nil {
			return fmt.Errorf("postgres.TranslationStore.SaveRecord insert: %w", translateError(err))
		}
		return nil
	}

	if r.Assessment == nil || r.Assessment.Result != translation.AssessmentMeaningChanged {
		if err := saveAttempt(s.db); err != nil {
			return 0, err
		}
		return id, nil
	}

	err = withQueryerTx(ctx, s.db, func(tx queryer) error {
		if err := saveAttempt(tx); err != nil {
			return err
		}
		explanation := "译文改变了原句的肯定或否定。"
		if r.Assessment.Issue == translation.AssessmentIssueParticipant {
			explanation = "译文改变了原句中明确的人物。"
		}
		_, err := mistake.NewStore(tx).Save(ctx, r.UserID, mistake.Input{
			Module:        "translation",
			ItemKey:       fmt.Sprintf("translation:%d", r.SentenceID),
			Prompt:        sent.SourceText,
			UserAnswer:    r.UserTranslation,
			CorrectAnswer: reference,
			Explanation:   explanation,
			SourcePath:    fmt.Sprintf("/translation/practice?sentence_id=%d", r.SentenceID),
		})
		return err
	})
	if err != nil {
		return 0, fmt.Errorf("postgres.TranslationStore.SaveRecord save attempt and mistake: %w", err)
	}

	return id, nil
}

func (s *TranslationStore) GetRecord(id int64) (*translation.TranslationRecord, error) {
	row := s.db.QueryRowContext(
		context.Background(),
		`SELECT id, user_id, sentence_id, user_translation, score, rule_score, ai_feedback_json::text, practiced_at,
		        reference_translation_snapshot, direction_snapshot, local_assessment_json::text
		 FROM translation_records WHERE id = $1`,
		id,
	)
	record, err := scanTranslationRecord(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, fmt.Errorf("postgres.TranslationStore.GetRecord %d: %w", id, sql.ErrNoRows)
		}
		return nil, err
	}
	return record, nil
}

func (s *TranslationStore) ListRecords(userID int64) ([]translation.TranslationRecord, error) {
	rows, err := s.db.QueryContext(
		context.Background(),
		`SELECT id, user_id, sentence_id, user_translation, score, rule_score, ai_feedback_json::text, practiced_at,
		        reference_translation_snapshot, direction_snapshot, local_assessment_json::text
		 FROM translation_records WHERE user_id = $1
		 ORDER BY practiced_at DESC, id DESC`,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListRecords query: %w", translateError(err))
	}
	defer rows.Close()

	items := make([]translation.TranslationRecord, 0)
	for rows.Next() {
		record, err := scanTranslationRecord(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, *record)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("postgres.TranslationStore.ListRecords rows: %w", translateError(err))
	}
	return items, nil
}

func (s *TranslationStore) DeleteSource(id int64) error {
	return withQueryerTx(context.Background(), s.db, func(tx queryer) error {
		if _, err := tx.ExecContext(
			context.Background(),
			`DELETE FROM translation_records
			 WHERE sentence_id IN (SELECT id FROM translation_sentences WHERE source_id = $1)`,
			id,
		); err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSource delete records: %w", translateError(err))
		}
		if _, err := tx.ExecContext(
			context.Background(),
			`DELETE FROM translation_sentences WHERE source_id = $1`,
			id,
		); err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSource delete sentences: %w", translateError(err))
		}
		result, err := tx.ExecContext(context.Background(), `DELETE FROM translation_sources WHERE id = $1`, id)
		if err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSource delete source: %w", translateError(err))
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return fmt.Errorf("postgres.TranslationStore.DeleteSource rows affected: %w", translateError(err))
		}
		if affected == 0 {
			return fmt.Errorf("postgres.TranslationStore.DeleteSource: source %d: %w", id, sql.ErrNoRows)
		}
		return nil
	})
}

// scanTranslationRecord scans a single translation record row. The caller must
// guarantee the column order matches the query used above.
func scanTranslationRecord(row interface {
	Scan(dest ...any) error
}) (*translation.TranslationRecord, error) {
	var record translation.TranslationRecord
	var feedbackJSON string
	var assessmentJSON sql.NullString
	if err := row.Scan(
		&record.ID,
		&record.UserID,
		&record.SentenceID,
		&record.UserTranslation,
		&record.Score,
		&record.RuleScore,
		&feedbackJSON,
		&record.PracticedAt,
		&record.ReferenceTranslation,
		&record.Direction,
		&assessmentJSON,
	); err != nil {
		return nil, fmt.Errorf("postgres.scanTranslationRecord scan: %w", translateError(err))
	}
	if feedbackJSON != "" && feedbackJSON != "null" && feedbackJSON != "{}" {
		var feedback translation.TranslationFeedback
		if err := json.Unmarshal([]byte(feedbackJSON), &feedback); err != nil {
			return nil, fmt.Errorf("postgres.scanTranslationRecord unmarshal ai_feedback: %w", err)
		}
		record.AIFeedback = &feedback
	}
	if assessmentJSON.Valid {
		var assessment translation.TranslationAssessment
		if err := json.Unmarshal([]byte(assessmentJSON.String), &assessment); err != nil {
			return nil, fmt.Errorf("postgres.scanTranslationRecord unmarshal local assessment: %w", err)
		}
		record.Assessment = &assessment
	}
	return &record, nil
}

func scanTranslationSentences(rows *sql.Rows) ([]translation.TranslationSentence, error) {
	var items []translation.TranslationSentence
	for rows.Next() {
		var item translation.TranslationSentence
		if err := rows.Scan(
			&item.ID,
			&item.SourceID,
			&item.Direction,
			&item.SourceText,
			&item.ReferenceTranslation,
			&item.Position,
			&item.JLPTLevel,
		); err != nil {
			return nil, fmt.Errorf("postgres.scanTranslationSentences scan: %w", translateError(err))
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("postgres.scanTranslationSentences rows: %w", translateError(err))
	}
	return items, nil
}
