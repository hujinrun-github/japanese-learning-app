package data

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"japanese-learning-app/internal/module/lesson"
)

type LessonCatalog struct {
	db    *sql.DB
	query string
}

func NewLessonCatalog(db *sql.DB) *LessonCatalog {
	tags := "array_to_json(tags)::text"
	matches := `strpos(lower(title), lower($2)) > 0 OR EXISTS (
 SELECT 1 FROM unnest(tags) AS tag WHERE strpos(lower(tag), lower($2)) > 0
 )`
	query := fmt.Sprintf(`WITH completed AS (
		SELECT q.lesson_id
		FROM (SELECT DISTINCT lesson_id FROM lesson_translation_submissions WHERE user_id = $6) started
		JOIN lesson_translation_questions q ON q.lesson_id = started.lesson_id AND q.gradable
		LEFT JOIN lesson_translation_submissions a
		  ON a.user_id = $6 AND a.lesson_id = q.lesson_id AND a.sentence_index = q.sentence_index
		 AND a.source_text = q.source_text AND a.reference_translation = q.reference_translation
		GROUP BY q.lesson_id HAVING bool_and(a.user_id IS NOT NULL)
	), filtered AS (
		SELECT l.id, title, jlpt_level, %s AS tags, char_count, c.lesson_id IS NOT NULL AS completed
		FROM lessons l LEFT JOIN completed c ON c.lesson_id = l.id
		WHERE speaking_material_id IS NULL
		AND ($1 = '' OR jlpt_level = $1) AND ($2 = '' OR %s)
		AND CASE $5::text
			WHEN 'completed' THEN c.lesson_id IS NOT NULL
			WHEN 'incomplete' THEN c.lesson_id IS NULL
			ELSE true
		END
	), page AS (
		SELECT * FROM filtered ORDER BY id LIMIT $3 OFFSET $4
	)
	SELECT p.id, p.title, p.jlpt_level, p.tags, p.char_count, COALESCE(p.completed, false), totals.count
	FROM (SELECT count(*) AS count FROM filtered) AS totals
	LEFT JOIN page AS p ON true ORDER BY p.id`, tags, matches)
	return &LessonCatalog{db: db, query: query}
}

func (s *LessonCatalog) ListCatalog(ctx context.Context, query lesson.CatalogQuery) (lesson.CatalogPage, error) {
	page := lesson.CatalogPage{Items: []lesson.CatalogItem{}, Page: query.Page, Size: query.Size}
	offset := int64(query.Page-1) * int64(query.Size)
	rows, err := s.db.QueryContext(ctx, s.query, query.Level, query.Search, query.Size, offset, query.Status, query.UserID)
	if err != nil {
		return page, fmt.Errorf("query lesson catalog: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, chars sql.NullInt64
		var title, level, tags sql.NullString
		var completed bool
		if err := rows.Scan(&id, &title, &level, &tags, &chars, &completed, &page.Total); err != nil {
			return page, fmt.Errorf("scan lesson catalog: %w", err)
		}
		if !id.Valid {
			continue
		}
		item := lesson.CatalogItem{ID: id.Int64, Title: title.String, JLPTLevel: lesson.JLPTLevel(level.String), CharCount: int(chars.Int64), Completed: completed}
		if err := json.Unmarshal([]byte(tags.String), &item.Tags); err != nil {
			return page, fmt.Errorf("parse lesson %d catalog tags: %w", item.ID, err)
		}
		page.Items = append(page.Items, item)
	}
	if err := rows.Err(); err != nil {
		return page, fmt.Errorf("read lesson catalog: %w", err)
	}
	return page, nil
}
