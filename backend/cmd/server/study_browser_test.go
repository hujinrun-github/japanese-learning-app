//go:build studybrowser

package main

import (
	"context"
	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/study"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// TestStudyBrowser runs Vite against this schema only. The clock override is
// compiled into the test binary only, never registered on the application mux.
func TestStudyBrowser(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	if _, err := db.Exec("INSERT INTO words(id,kanji_form,reading,part_of_speech,meaning,jlpt_level) VALUES (1,'東口','ひがしぐち','名词','东出口','N5')"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO lessons(id,title,jlpt_level) VALUES(1,'私の一日','N5')"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO lesson_sentences(lesson_id,position,tokens,chinese) VALUES
 (1,0,'[{"surface":"朝です。","reading":""}]','早上了。'),(1,1,'[{"surface":"朝ご飯を食べます。","reading":""}]','吃早饭。')`); err != nil {
		t.Fatal(err)
	}
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 6, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: "browser-only", JWTExpireHours: 72}
	app, closeApp, err := buildPostgresServerMux(context.Background(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	if err != nil {
		t.Fatal(err)
	}
	defer closeApp()
	var offset atomic.Int64
	studio, err := study.NewWithClock(db, time.UTC, func() time.Time { return time.Date(2026, 12, 19+int(offset.Load()), 10, 0, 0, 0, time.UTC) })
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	internal := http.NewServeMux()
	studio.Register(internal)
	mux.Handle("/api/v1/study", user.AuthMiddleware(cfg.JWTSecret, internal))
	mux.HandleFunc("POST /api/test/next", func(w http.ResponseWriter, r *http.Request) { offset.Add(1); w.WriteHeader(204) })
	mux.Handle("/", app)
	server := httptest.NewServer(mux)
	defer server.Close()
	runStudyBrowser(t, server.URL, "scripts/study-browser.cjs", "off")
	for _, table := range []string{"study_plan_task_completions", "lesson_translation_submissions"} {
		var count int
		if err := db.QueryRow("SELECT count(*) FROM " + table).Scan(&count); err != nil || count != 0 {
			t.Fatalf("unintended writes to %s: %d (%v)", table, count, err)
		}
	}
	var records, events int
	if err := db.QueryRow("SELECT count(*),coalesce(sum(jsonb_array_length(review_history_json)),0) FROM word_records").Scan(&records, &events); err != nil || records != 1 || events != 1 {
		t.Fatalf("expected one rated word after lost response, records=%d events=%d err=%v", records, events, err)
	}
}

func runStudyBrowser(t *testing.T, url, script, home string) {
	t.Helper()
	dir, err := filepath.Abs("../../../front/react")
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), "node", script)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "LEARNER_API_URL="+url, "VITE_STUDY_HOME="+home, "VITE_STUDY_V2=on")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}

func TestStudyBrowserHome(t *testing.T) {
	t.Setenv("STUDY_V2", "on")
	db := newMigratedPostgresServerDB(t)
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 6, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: "browser-home-only", JWTExpireHours: 12}
	app, closeApp, err := buildPostgresServerMux(t.Context(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	if err != nil {
		t.Fatal(err)
	}
	defer closeApp()
	server := httptest.NewServer(app)
	defer server.Close()
	runStudyBrowser(t, server.URL, "scripts/study-home.cjs", "on")
}
