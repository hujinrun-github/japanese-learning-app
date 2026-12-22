package main

import (
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestReviewAssets(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"index.html", "assets/index-A_z0y8_1.js", "assets/file.css"} {
		if err := os.WriteFile(filepath.Join(dir, f), []byte(f), 0644); err != nil {
			t.Fatal(err)
		}
	}
	mux := http.NewServeMux()
	registerStaticHandlers(mux, dir, dir)
	for _, tc := range []struct {
		path      string
		immutable bool
	}{
		{"/words/review?level=all", false}, {"/", false}, {"/assets/index-A_z0y8_1.js", true}, {"/assets/file.css", false}, {"/assets/stale-aaaaaaaa.js", false},
	} {
		r := httptest.NewRecorder()
		mux.ServeHTTP(r, httptest.NewRequest("GET", tc.path, nil))
		cc := r.Header().Get("Cache-Control")
		if strings.Contains(cc, "immutable") != tc.immutable || (!tc.immutable && cc != "no-cache") {
			t.Errorf("%s cache=%q", tc.path, cc)
		}
	}
}

func TestWordReviewRequests(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	t.Setenv("STUDY_V2", "on")
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 4, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: "test-only"}
	app, closeApp, err := buildPostgresServerMux(t.Context(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	if err != nil {
		t.Fatal(err)
	}
	defer closeApp()
	_, err = db.Exec(`
 INSERT INTO users(id,email,password_hash) VALUES(1,'one@test.invalid','test'),(2,'two@test.invalid','test');
 INSERT INTO words(id,kanji_form,reading,meaning,jlpt_level) SELECT n,'語'||n,'ご','词',CASE WHEN n%2=0 THEN 'N5' ELSE 'N4' END FROM generate_series(1,30)n;
 INSERT INTO word_records(user_id,word_id,next_review_at,updated_at,review_history_json)
 SELECT 1,id,now()-interval '1 day'*(1+id/2),now()-interval '21 days','[{"rating":"easy","reviewed_at":"2025-01-01T10:00:00Z"}]' FROM words;
 INSERT INTO study_profiles(user_id,revision,version,state) SELECT 1,revision,9,
 '{"Practice":{"word:30:3":{"ID":"word:30:3","Draft":"ご","Changed":8},"word:29:3":{"ID":"word:29:3","Step":"done","First":{"First":true,"Answer":"答"}},"word:1:3":{"Draft":"unrelated"}}}' FROM study_catalog`)
	if err != nil {
		t.Fatal(err)
	}
	get := func(uid int64, path, encoding string, compressed bool) []byte {
		t.Helper()
		token, _, err := user.SignToken(uid, cfg.JWTSecret, time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("GET", "/api/v1/"+path, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Accept-Encoding", encoding)
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, req)
		if rec.Code != 200 {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		if (rec.Header().Get("Content-Encoding") == "gzip") != compressed || !strings.Contains(strings.Join(rec.Header().Values("Vary"), ","), "Accept-Encoding") {
			t.Errorf("%s %s headers=%v", path, encoding, rec.Header())
		}
		var body io.Reader = rec.Body
		if rec.Header().Get("Content-Encoding") == "gzip" {
			z, err := gzip.NewReader(body)
			if err != nil {
				t.Fatal(err)
			}
			defer z.Close()
			body = z
		}
		b, err := io.ReadAll(body)
		if err != nil {
			t.Fatal(err)
		}
		if !json.Valid(b) {
			t.Fatal("invalid json")
		}
		return b
	}
	for _, tc := range []struct {
		uid         int64
		query       string
		id, version int
		value       string
	}{
		{1, "review=all", 30, 9, "ご"}, {1, "review=N4", 29, 9, "答"}, {1, "review=all&at=29", 29, 9, "答"}, {2, "review=all", 0, 0, ""},
	} {
		b := get(tc.uid, "study?"+tc.query, "identity", false)
		var r struct {
			Data struct {
				ReviewWordID       *int
				Version            int
				Revision           string
				Practice           map[string]json.RawMessage
				History, Materials []json.RawMessage
			}
		}
		if err := json.Unmarshal(b, &r); err != nil {
			t.Fatal(err)
		}
		d := r.Data
		if d.ReviewWordID == nil || *d.ReviewWordID != tc.id || d.Version != tc.version || d.Revision == "" || len(d.Practice) > 1 || len(d.History)+len(d.Materials) > 0 || !strings.Contains(string(b), tc.value) || strings.Contains(string(b), "unrelated") {
			t.Errorf("unexpected scoped view %s (%d bytes)", tc.query, len(b))
		}
	}
	path := "words/queue?level=all&queue=review&limit=20"
	// Equal due times break ties by ascending ID, even at the limit.
	wantIDs := []int{30, 28, 29, 26, 27, 24, 25, 22, 23, 20, 21, 18, 19, 16, 17, 14, 15, 12, 13, 10}
	type queueResponse struct {
		Data []struct {
			Word   struct{ ID int }
			Record json.RawMessage
		}
	}
	checkQueue := func(b []byte, legacy bool) {
		t.Helper()
		var q queueResponse
		if err := json.Unmarshal(b, &q); err != nil {
			t.Fatal(err)
		}
		if len(q.Data) != len(wantIDs) {
			t.Fatalf("legacy=%t got %d cards, want %d", legacy, len(q.Data), len(wantIDs))
		}
		for i, card := range q.Data {
			if card.Word.ID != wantIDs[i] || (card.Record != nil) != legacy {
				t.Errorf("legacy=%t card %d got id=%d record=%t, want id=%d", legacy, i, card.Word.ID, card.Record != nil, wantIDs[i])
			}
		}
	}
	for _, tc := range []struct {
		encoding string
		gzip     bool
	}{{"br, gzip", true}, {"gzip;q=0, *;q=1", false}, {"GZip;q=0.8", true}, {"*;q=0.6", true}, {"xgzip", false}, {"", false}} {
		checkQueue(get(1, path+"&view=cards", tc.encoding, tc.gzip), false)
	}
	legacy := get(1, path, "", false)
	checkQueue(legacy, true)
	if !strings.Contains(string(legacy), "review_history") {
		t.Fatal("legacy record lost")
	}
	if !strings.Contains(string(get(1, "study", "gzip", true)), "unrelated") {
		t.Fatal("full state lost")
	}
}
