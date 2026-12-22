package postgres

import (
	"context"
	"database/sql"
	"testing"
	"time"

	pgschema "japanese-learning-app/internal/data/migrations/postgres"
	"japanese-learning-app/internal/testdb"
)

type studyQueryCounter struct {
	*sql.DB
	reads int
}

func (c *studyQueryCounter) QueryContext(ctx context.Context, q string, args ...any) (*sql.Rows, error) {
	c.reads++
	return c.DB.QueryContext(ctx, q, args...)
}
func (c *studyQueryCounter) QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row {
	c.reads++
	return c.DB.QueryRowContext(ctx, q, args...)
}

func TestStudyUpgradeFrom031(t *testing.T) {
	db := testdb.Open(t, nil)
	ctx := t.Context()
	conn, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := ensureSchemaMigrationsTable(ctx, conn); err != nil {
		t.Fatal(err)
	}
	names, err := embeddedMigrationNames()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		if name >= "032_" {
			break
		}
		raw, err := pgschema.SchemaFS.ReadFile("schema/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if err := applyMigrationFile(ctx, conn, name, canonicalMigrationChecksum(raw), string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	if err := conn.Close(); err != nil {
		t.Fatal(err)
	}
	exec := func(statement string) {
		t.Helper()
		if _, err := db.ExecContext(ctx, statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}
	for _, stmt := range []string{
		"INSERT INTO users(id,email,password_hash) VALUES(1,'old@example.test','test')",
		"INSERT INTO words(id,kanji_form,reading,meaning,part_of_speech,jlpt_level) VALUES(1,'東口','ひがしぐち','东出口','名词','N5')",
		"INSERT INTO word_bookmarks(user_id,word_id) VALUES(1,1)",
		`INSERT INTO word_records(user_id,word_id,mastery_level,next_review_at,review_history_json) VALUES(1,1,3,'2026-12-25','[{"reviewed_at":"2026-12-18T12:00:00Z"}]')`,
		"INSERT INTO lessons(id,title,jlpt_level) VALUES(1,'朝の話','N5')",
		`INSERT INTO lesson_sentences(lesson_id,position,tokens,chinese) VALUES(1,0,'[{"surface":"朝です。"}]','早上了。'),(1,1,'[{"surface":"起きます。"}]','起床。')`,
		`INSERT INTO lesson_translation_submissions(user_id,lesson_id,sentence_index,source_text,reference_translation,answer,assessment) VALUES(1,1,0,'朝です。','早上了。','早上了。','{"result":"unrecognized"}')`,
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"Asia/Shanghai","slots":[{"id":"night","goal":8}]}','plan')`,
		"INSERT INTO study_plan_task_completions(user_id,study_date,slot_id,task_id) VALUES(1,'2026-12-19','night','manual')",
	} {
		exec(stmt)
	}
	// Synthetic rows exercise pagination without relying on any local bank.
	exec(`INSERT INTO words(id,kanji_form,reading,meaning,part_of_speech,jlpt_level)
 SELECT n,'標識'||n,'ひょうしき'||n,'标记'||n,'名词','N5' FROM generate_series(2,5000) n`)
	exec(`INSERT INTO word_records(user_id,word_id,next_review_at,updated_at)
 SELECT 1,n,'2021-01-01','2020-12-30' FROM generate_series(2,2500) n`)
	measure := func(stage string) int {
		counter := &studyQueryCounter{DB: db}
		store := newPostgresWordStoreForDB(counter)
		start := time.Now()
		queue, err := store.ListReviewCandidates(1, "N5", 12, 8)
		if err != nil || len(queue) != 20 || counter.reads > 3 {
			t.Fatalf("%s candidates=%d reads=%d err=%v", stage, len(queue), counter.reads, err)
		}
		for _, offset := range []int{0, 2000, 4980} {
			rows, count, err := store.ListAll("N5", "", offset, 20)
			if err != nil || count != 5000 || len(rows) != 20 {
				t.Fatalf("%s offset=%d count=%d got=%d err=%v", stage, offset, count, len(rows), err)
			}
		}
		t.Logf("%s queue and three pages in %d reads, %v", stage, counter.reads, time.Since(start))
		return counter.reads
	}
	before := measure("031")
	for range 2 {
		if err := (Adapter{}).RunMigrations(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	if after := measure("034"); after > before || after > 12 {
		t.Errorf("unexpected page queries %d -> %d", before, after)
	}
	for _, tc := range []struct {
		query string
		want  int
	}{
		{`SELECT count(*) FROM practice_events WHERE user_id=1 AND kind='word' AND item_id=1 AND practiced_at='2026-12-18T12:00:00Z'`, 1},
		{"SELECT count(*) FROM word_records WHERE mastery_level=3 AND next_review_at='2026-12-25' AND jsonb_array_length(review_history_json)=1", 1},
		{"SELECT count(*) FROM word_bookmarks WHERE word_id=1 AND user_id=1", 1},
		{"SELECT count(*) FROM study_plan_task_completions WHERE slot_id='night'", 1},
		{"SELECT count(*) FROM study_plans WHERE plan_json::jsonb#>>'{slots,0,goal}'='8'", 1},
		{"SELECT count(*) FROM lesson_translation_submissions WHERE answer='早上了。' AND assessment->>'result'='unrecognized'", 1},
		{"SELECT count(*) FROM study_profiles", 0}, {"SELECT count(*) FROM study_attempts", 0},
	} {
		var n int
		if err := db.QueryRowContext(ctx, tc.query).Scan(&n); err != nil || n != tc.want {
			t.Fatalf("%s: %d %v", tc.query, n, err)
		}
	}
	exec(`INSERT INTO lesson_translation_submissions(user_id,lesson_id,sentence_index,source_text,reference_translation,answer,assessment) SELECT 1,lesson_id,sentence_index,source_text,reference_translation,'起床。','{"result":"exact"}' FROM lesson_translation_questions WHERE lesson_id=1 AND sentence_index=1`)
	exec("DELETE FROM study_plan_task_completions WHERE user_id=1 AND slot_id='night' AND task_id='manual'")
	var translated, manual int
	if err := db.QueryRow("SELECT (SELECT count(*) FROM lesson_translation_submissions),(SELECT count(*) FROM study_plan_task_completions)").Scan(&translated, &manual); err != nil || translated != 2 || manual != 0 {
		t.Fatal(translated, manual, err)
	}
}
