package studyplan

import (
	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/testdb"
	"testing"
	"time"
)

func TestPracticeDatesSparseAndCorrectedHistory(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	exec := func(q string) {
		t.Helper()
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO users(id,email,password_hash) VALUES(1,'one@test.invalid','test'),(2,'two@test.invalid','test');
 INSERT INTO words(id,kanji_form,reading,meaning,jlpt_level) VALUES(1,'水','みず','水','N5');
 INSERT INTO grammar_points(id,name,meaning,jlpt_level) VALUES(1,'はず','应该','N3');
 INSERT INTO grammar_records(user_id,grammar_point_id,quiz_history_json) VALUES(1,1,'[{"attempted_at":"2026-11-01T16:01:00Z"}]');
 INSERT INTO word_records(user_id,word_id,review_history_json)
 SELECT 1,1,jsonb_agg(jsonb_build_object('reviewed_at','2026-10-01T16:30:00Z'::timestamptz-n*interval '14 days')) FROM generate_series(0,34)n;
 INSERT INTO word_records(user_id,word_id,review_history_json) VALUES(2,1,'[{"reviewed_at":"2026-11-11T12:00:00Z"}]')`)
	for _, tc := range []struct{ zone, first, second string }{{"UTC", "2026-11-01", "2026-10-01"}, {"Asia/Shanghai", "2026-11-02", "2026-10-02"}, {"America/New_York", "2026-11-01", "2026-10-01"}} {
		loc, err := time.LoadLocation(tc.zone)
		if err != nil {
			t.Fatal(err)
		}
		tx, err := db.Begin()
		if err != nil {
			t.Fatal(err)
		}
		dates, err := PracticeDates(t.Context(), tx, 1, time.Date(2026, 12, 1, 0, 0, 0, 0, loc))
		tx.Rollback()
		if err != nil || len(dates) != 30 || dates[0] != tc.first || dates[1] != tc.second {
			t.Fatalf("%s %v %v", tc.zone, dates, err)
		}
	}
	exec(`UPDATE word_records SET review_history_json='[{"reviewed_at":"2026-01-03T10:00:00Z"},{"reviewed_at":"2026-01-03T10:00:00Z"},{"reviewed_at":""}]' WHERE user_id=1;
 DELETE FROM grammar_records WHERE user_id=1`)
	var n int
	if err := db.QueryRow("SELECT count(*) FROM practice_events WHERE user_id=1").Scan(&n); err != nil || n != 1 {
		t.Fatalf("events=%d %v", n, err)
	}
}
