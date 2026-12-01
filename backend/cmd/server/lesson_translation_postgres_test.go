package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestPostgresLessonSentenceTranslation(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	var lessonID, userID int64
	if err := db.QueryRow(`INSERT INTO lessons (title, jlpt_level) VALUES ('翻訳練習', 'N5') RETURNING id`).Scan(&lessonID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`INSERT INTO users (email, password_hash) VALUES ('lesson-translator@example.test', 'test') RETURNING id`).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO lesson_sentences (lesson_id, position, tokens, chinese) VALUES
		($1, 2, '[{"surface":"彼は","reading":"かれは"},{"surface":"行きません。","reading":"いきません。"}]', '他不去。'),
		($1, 5, '[{"surface":"彼はとても大きな声で話した。","reading":""}]', '他说得很大声。'),
		($1, 8, '[{"surface":"おはよう。","reading":""}]', '')`, lessonID); err != nil {
		t.Fatal(err)
	}
	cfg := &config.Config{
		DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 4, DBMaxIdleConns: 2,
		DBConnMaxLifetime: time.Minute, AppTimezone: time.UTC, JWTSecret: "lesson-translation-test-secret",
	}
	mux, cleanup, err := buildPostgresServerMux(context.Background(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup()
	token, _, err := user.SignToken(userID, cfg.JWTSecret, time.Minute)
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		name, index, body, reference, assessment, issue string
		status, score                                   int
		anonymous                                       bool
	}{
		{name: "exact answer", index: "2", body: `{"user_translation":"他不去"}`, reference: "他不去。", assessment: "reference_match", status: 200, score: 100},
		{name: "equivalent answer", index: "5", body: `{"user_translation":"他用非常大的声音说话了。","reference_translation":"irrelevant"}`, reference: "他说得很大声。", assessment: "equivalent", status: 200, score: 100},
		{name: "polarity changed", index: "2", body: `{"user_translation":"他要去"}`, reference: "他不去。", assessment: "meaning_changed", issue: "polarity", status: 200, score: 0},
		{name: "uncertain answer", index: "2", body: `{"user_translation":"他不打算前往"}`, reference: "他不去。", assessment: "unrecognized", status: 200, score: -1},
		{name: "missing reference", index: "8", body: `{"user_translation":"早安。"}`, assessment: "no_reference", status: 200, score: -1},
		{name: "unknown sentence", index: "0", body: `{"user_translation":"他不去"}`, status: 404},
		{name: "invalid position", index: "-1", body: `{"user_translation":"他不去"}`, status: 400},
		{name: "empty submission", index: "2", body: `{"user_translation":"  "}`, status: 400},
		{name: "large submission", index: "2", body: fmt.Sprintf(`{"user_translation":%q}`, strings.Repeat("字", 2001)), status: 400},
		{name: "authentication required", index: "2", body: `{"user_translation":"他不去"}`, status: 401, anonymous: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := fmt.Sprintf("/api/v1/lessons/%d/sentences/%s/translation", lessonID, tc.index)
			req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(tc.body))
			req.Header.Set("Content-Type", "application/json")
			if !tc.anonymous {
				req.Header.Set("Authorization", "Bearer "+token)
			}
			resp := httptest.NewRecorder()
			mux.ServeHTTP(resp, req)
			if resp.Code != tc.status {
				t.Fatalf("status = %d, want %d; body = %s", resp.Code, tc.status, resp.Body)
			}
			if resp.Code != http.StatusOK {
				return
			}
			var reply struct {
				Data struct {
					Reference  string `json:"reference_translation"`
					Score      *int   `json:"score"`
					Assessment struct{ Result, Issue string }
				}
			}
			if err := json.Unmarshal(resp.Body.Bytes(), &reply); err != nil {
				t.Fatal(err)
			}
			data := reply.Data
			score := -1
			if data.Score != nil {
				score = *data.Score
			}
			if data.Reference != tc.reference || data.Assessment.Result != tc.assessment || data.Assessment.Issue != tc.issue || score != tc.score {
				t.Fatalf("unexpected assessment: %s", resp.Body)
			}
		})
	}
}
