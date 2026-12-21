package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestStudyRollback(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	for _, stmt := range []string{
		"INSERT INTO users(id,email,password_hash) VALUES (1,'learner@sample.test','password')",
		"INSERT INTO words(id,kanji_form,reading,part_of_speech,meaning,jlpt_level) VALUES (1,'東口','ひがしぐち','名词','东出口','N5')",
		"INSERT INTO word_bookmarks(user_id,word_id) VALUES(1,1)",
		"INSERT INTO word_records(user_id,word_id,next_review_at) VALUES(1,1,'2026-12-30')",
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"Asia/Shanghai"}','rollback')`,
		"INSERT INTO study_plan_task_completions(user_id,study_date,slot_id,task_id) VALUES(1,'2026-12-10','night','manual')",
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 5, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: "test-secret"}
	token, _, err := user.SignToken(1, cfg.JWTSecret, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	for n, mode := range []string{"off", "on", "off", "on"} {
		t.Setenv("STUDY_V2", mode)
		mux, cleanup, err := buildPostgresServerMux(context.Background(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
		if err != nil {
			t.Fatal(err)
		}
		call := func(method, path string, body []byte, want int) []byte {
			t.Helper()
			req := httptest.NewRequest(method, path, bytes.NewReader(body))
			req.Header.Set("Authorization", "Bearer "+token)
			res := httptest.NewRecorder()
			mux.ServeHTTP(res, req)
			if res.Code != want {
				t.Fatalf("%s got %d, want %d: %s", path, res.Code, want, res.Body.String())
			}
			return res.Body.Bytes()
		}
		call(http.MethodGet, "/api/v1/favorites", nil, 200)
		call(http.MethodGet, "/api/v1/study-plan/check-ins?month=2026-12", nil, 200)
		if mode == "off" {
			call("GET", "/api/v1/study", nil, 404)
		} else {
			var response struct {
				Data struct {
					Revision string
					Version  int
				}
			}
			if err := json.Unmarshal(call("GET", "/api/v1/study", nil, 200), &response); err != nil {
				t.Fatal(err)
			}
			if n == 3 && response.Data.Version != 1 {
				t.Fatal("study progress reset")
			}
			body, err := json.Marshal(map[string]any{"Key": "same-request", "Revision": response.Data.Revision, "Op": "submit", "Inputs": []map[string]string{{"ID": "v32", "Answer": "かいさつくち"}}})
			if err != nil {
				t.Fatal(err)
			}
			call("POST", "/api/v1/study", body, 200)
		}
		cleanup()
	}
	for _, stmt := range []string{"SELECT count(*) FROM study_attempts", "SELECT count(*) FROM study_catalog", "SELECT count(*) FROM word_bookmarks", "SELECT count(*) FROM word_records WHERE next_review_at='2026-12-30'", "SELECT count(*) FROM study_plan_task_completions", "SELECT count(*) FROM mistakes WHERE wrong_count=1"} {
		var count int
		if err := db.QueryRow(stmt).Scan(&count); err != nil || count != 1 {
			t.Fatalf("%s: %d %v", stmt, count, err)
		}
	}
}
