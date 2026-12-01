package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"japanese-learning-app/internal/module/lesson"
)

func (s *LessonStore) ListTranslationQuestions(ctx context.Context, lessonID int64) ([]lesson.TranslationQuestion, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT sentence_index, source_text, reference_translation, gradable
		FROM lesson_translation_questions WHERE lesson_id = $1 ORDER BY sentence_index`, lessonID)
	if err != nil {
		return nil, fmt.Errorf("list lesson translation questions: %w", err)
	}
	defer rows.Close()
	var questions []lesson.TranslationQuestion
	for rows.Next() {
		var question lesson.TranslationQuestion
		if err := rows.Scan(&question.Index, &question.Source, &question.Reference, &question.Gradable); err != nil {
			return nil, fmt.Errorf("scan lesson translation question: %w", err)
		}
		questions = append(questions, question)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read lesson translation questions: %w", err)
	}
	return questions, nil
}

func (s *LessonStore) GetTranslationProgress(ctx context.Context, userID, lessonID int64) (lesson.TranslationProgress, error) {
	progress := lesson.TranslationProgress{SentenceIndexes: []int{}, Submissions: []lesson.TranslationSubmission{}}
	rows, err := s.db.QueryContext(ctx, `
		SELECT q.sentence_index, q.source_text, q.reference_translation, a.answer, a.assessment, a.score
		FROM lesson_translation_questions q
		LEFT JOIN lesson_translation_submissions a
		  ON a.user_id = $1 AND a.lesson_id = q.lesson_id AND a.sentence_index = q.sentence_index
		 AND a.source_text = q.source_text AND a.reference_translation = q.reference_translation
		WHERE q.lesson_id = $2 AND q.gradable ORDER BY q.sentence_index`, userID, lessonID)
	if err != nil {
		return progress, fmt.Errorf("load lesson translation progress: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var answer sql.NullString
		var score sql.NullInt16
		var assessment []byte
		var submission lesson.TranslationSubmission
		if err := rows.Scan(&submission.Index, &submission.Source, &submission.Reference, &answer, &assessment, &score); err != nil {
			return progress, fmt.Errorf("scan lesson translation progress: %w", err)
		}
		progress.SentenceIndexes = append(progress.SentenceIndexes, submission.Index)
		if !answer.Valid {
			continue
		}
		if err := json.Unmarshal(assessment, &submission.Assessment); err != nil {
			return progress, fmt.Errorf("decode saved lesson translation assessment: %w", err)
		}
		submission.Answer = answer.String
		if score.Valid {
			value := int(score.Int16)
			submission.Score = &value
		}
		progress.Submissions = append(progress.Submissions, submission)
	}
	if err := rows.Err(); err != nil {
		return progress, fmt.Errorf("read lesson translation progress: %w", err)
	}
	return progress, nil
}

func (s *LessonStore) SaveTranslationSubmissions(ctx context.Context, userID, lessonID int64, submissions []lesson.TranslationSubmission, importing bool) (int64, error) {
	if len(submissions) == 0 {
		return 0, nil
	}
	encoded, err := json.Marshal(submissions)
	if err != nil {
		return 0, fmt.Errorf("encode lesson translation submissions: %w", err)
	}
	result, err := s.db.ExecContext(ctx, `
		INSERT INTO lesson_translation_submissions AS saved
			(user_id, lesson_id, sentence_index, source_text, reference_translation, answer, assessment, score)
		SELECT $1, $2, input.sentence_index, input.source, input.reference_translation, input.answer, input.assessment, input.score
		FROM jsonb_to_recordset($3::jsonb) AS input (
			sentence_index integer, source text, reference_translation text, answer text, assessment jsonb, score smallint
		)
		JOIN lesson_translation_questions q ON q.lesson_id = $2 AND q.sentence_index = input.sentence_index
		 AND q.gradable AND q.source_text = input.source AND q.reference_translation = input.reference_translation
		ORDER BY input.sentence_index
		ON CONFLICT (user_id, lesson_id, sentence_index) DO UPDATE SET
			source_text = EXCLUDED.source_text, reference_translation = EXCLUDED.reference_translation,
			answer = EXCLUDED.answer, assessment = EXCLUDED.assessment, score = EXCLUDED.score
		WHERE NOT $4::boolean OR saved.source_text <> EXCLUDED.source_text
		 OR saved.reference_translation <> EXCLUDED.reference_translation`, userID, lessonID, string(encoded), importing)
	if err != nil {
		return 0, fmt.Errorf("save lesson translation submissions: %w", err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("count saved lesson translation submissions: %w", err)
	}
	return count, nil
}
