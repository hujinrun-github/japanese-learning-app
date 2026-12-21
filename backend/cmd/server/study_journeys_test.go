//go:build studybrowser

package main

import (
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/study"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestV2Journeys(t *testing.T) {
	t.Setenv("STUDY_V2", "on")
	db := newMigratedPostgresServerDB(t)
	if os.Getenv("CASE_MANUAL") == "1" {
		if _, err := db.Exec(`INSERT INTO lessons(id,title,jlpt_level) VALUES(1,'私の一日','N5');
 INSERT INTO lesson_sentences(lesson_id,position,tokens,chinese) VALUES
 (1,0,'[{"surface":"朝です。","reading":""}]','早上了。'),(1,1,'[{"surface":"起きます。","reading":""}]','起床。')`); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec("INSERT INTO words(id,kanji_form,reading,part_of_speech,meaning,jlpt_level) VALUES (1,'改札口','かいさつぐち','名词','检票口','N5')"); err != nil {
		t.Fatal(err)
	}
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 6, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: rand.Text(), JWTExpireHours: 2}
	app, closeApp, err := buildPostgresServerMux(t.Context(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	if err != nil {
		t.Fatal(err)
	}
	defer closeApp()
	var days atomic.Int64
	now := func() time.Time {
		return time.Date(2026, 12, 19+int(days.Load()), 10, 0, 0, 0, time.UTC)
	}
	studio, err := study.NewWithClock(db, time.UTC, now)
	if err != nil {
		t.Fatal(err)
	}
	api := http.NewServeMux()
	studio.Register(api)
	mux := http.NewServeMux()
	mux.Handle("/api/v1/study", user.AuthMiddleware(cfg.JWTSecret, api))
	mux.HandleFunc("POST /api/test/next", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Study-Case") != "local" {
			w.WriteHeader(403)
			return
		}
		days.Add(1)
		w.WriteHeader(204)
	})
	// Only the signed-in user can seed their own old queue, once per schema.
	mux.Handle("POST /api/test/due", user.AuthMiddleware(cfg.JWTSecret, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid, ok := user.UserIDFromContext(r.Context())
		if !ok {
			w.WriteHeader(401)
			return
		}
		if _, err := db.ExecContext(r.Context(), `INSERT INTO word_records(user_id,word_id,next_review_at,updated_at)
 VALUES($1,1,now()-interval '2 days',now()-interval '3 days')`, uid); err != nil {
			t.Errorf("seed old queue: %v", err)
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(204)
	})))
	// Seed only the scheduling preconditions. Never replace an existing profile.
	mux.Handle("POST /api/test/plan/{name}", user.AuthMiddleware(cfg.JWTSecret, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid, ok := user.UserIDFromContext(r.Context())
		if !ok {
			w.WriteHeader(401)
			return
		}
		name := r.PathValue("name")
		last := map[string]int{"budget": 1, "quiet": 1, "sound": 1, "gap2": 3, "gap3": 4, "gap5": 6, "early": 1, "empty5": 6}[name]
		if last == 0 {
			w.WriteHeader(400)
			return
		}
		day := now()
		due := map[string]study.Schedule{}
		if name == "early" {
			due["commuteExtra"] = study.Schedule{ID: "extra", Day: day.AddDate(0, 0, 7).Format(time.DateOnly), Stage: 2}
		} else if name != "empty5" {
			for target, id := range map[string]string{"commute": "day0", "v32": "v32", "exist": "exist", "reply": "reply"} {
				if name == "sound" && target != "commute" || name == "quiet" && target != "commute" && target != "v32" {
					continue
				}
				due[target] = study.Schedule{ID: id, Day: day.Format(time.DateOnly)}
			}
		}
		raw, err := json.Marshal(map[string]any{"Due": due, "LastPractice": day.AddDate(0, 0, -last).Format(time.DateOnly)})
		if err != nil {
			t.Errorf("encode plan: %v", err)
			w.WriteHeader(500)
			return
		}
		res, err := db.ExecContext(r.Context(), `INSERT INTO study_profiles(user_id,revision,state)
 SELECT $1, revision, $2 FROM study_catalog ON CONFLICT DO NOTHING`, uid, string(raw))
		if err != nil {
			t.Errorf("seed plan: %v", err)
			w.WriteHeader(500)
			return
		}
		if n, err := res.RowsAffected(); err != nil || n != 1 {
			w.WriteHeader(409)
			return
		}
		w.WriteHeader(204)
	})))
	mux.Handle("/", app)
	server := httptest.NewServer(mux)
	defer server.Close()
	home := "on"
	if os.Getenv("CASE_MANUAL") == "1" && os.Getenv("VITE_STUDY_HOME") == "off" {
		home = "off"
	}
	runStudyBrowser(t, server.URL, "scripts/study-journeys.cjs", home)
	if os.Getenv("CASE_MANUAL") == "1" {
		return
	}
	for _, tc := range []struct {
		sql  string
		want int
	}{
		{`SELECT count(*) FROM study_attempts a JOIN users u ON u.id=a.user_id WHERE u.email='umbrella@example.test' AND a.first_try AND a.result->>'Formal'='true'`, 2},
		{`SELECT count(*) FROM study_commands c JOIN users u ON u.id=c.user_id WHERE u.email='umbrella@example.test' AND c.event->>'Op'='submit'`, 2},
		{`SELECT count(*) FROM word_records WHERE word_id=1 AND jsonb_array_length(review_history_json)=1`, 1},
		{`SELECT count(*) FROM study_plan_task_completions WHERE task_id='words'`, 1},
		{`SELECT count(*) FROM study_attempts WHERE item='gateRead0' AND first_try`, 1},
	} {
		var n int
		if err := db.QueryRow(tc.sql).Scan(&n); err != nil || n != tc.want {
			t.Fatalf("%s got %d want %d: %v", tc.sql, n, tc.want, err)
		}
		t.Logf("verified %d: %s", n, tc.sql)
	}
}
