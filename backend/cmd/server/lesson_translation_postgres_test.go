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
	"japanese-learning-app/internal/module/lesson"
	"japanese-learning-app/internal/module/translation"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestPostgresLessonTranslationNumberEquivalence(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	var lessonID, userID int64
	if err := db.QueryRow(`INSERT INTO lessons (title, jlpt_level) VALUES ('私の一日', 'N5') RETURNING id`).Scan(&lessonID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`INSERT INTO users (email, password_hash) VALUES ('number-translator@example.test', 'test') RETURNING id`).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO lesson_sentences (lesson_id, position, tokens, chinese) VALUES
		($1, 0, '[{"surface":"毎朝、七時に起きます。","reading":""}]', '每天早上七点起床。')`, lessonID); err != nil {
		t.Fatal(err)
	}
	cfg := &config.Config{
		DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 4, DBMaxIdleConns: 2,
		DBConnMaxLifetime: time.Minute, AppTimezone: time.UTC, JWTSecret: "number-translation-test-secret",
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
	request := func(method, path, body string, dest any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		resp := httptest.NewRecorder()
		mux.ServeHTTP(resp, req)
		if resp.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", resp.Code, resp.Body)
		}
		if err := json.Unmarshal(resp.Body.Bytes(), dest); err != nil {
			t.Fatal(err)
		}
	}
	var reply struct {
		Data lesson.SentenceTranslationResult
	}
	request(http.MethodPost, fmt.Sprintf("/api/v1/lessons/%d/sentences/0/translation", lessonID),
		`{"user_translation":"每天早上，7点起床。"}`, &reply)
	if reply.Data.Assessment.Result != "equivalent" || reply.Data.Score == nil || *reply.Data.Score != 100 {
		t.Errorf("reported answer = %+v, want equivalent and 100", reply.Data)
	}
	// Reproduce a previously saved result from before the rules were fixed.
	if _, err := db.Exec(`UPDATE lesson_translation_submissions SET assessment='{"result":"unrecognized"}', score=NULL
		WHERE user_id=$1 AND lesson_id=$2`, userID, lessonID); err != nil {
		t.Fatal(err)
	}
	var saved struct{ Data lesson.TranslationProgress }
	request(http.MethodGet, fmt.Sprintf("/api/v1/lessons/%d/translation-progress", lessonID), "", &saved)
	if len(saved.Data.Submissions) != 1 {
		t.Fatalf("saved submissions = %+v", saved.Data.Submissions)
	}
	submission := saved.Data.Submissions[0]
	if submission.Answer != "每天早上，7点起床。" || submission.Assessment.Result != "equivalent" ||
		submission.Score == nil || *submission.Score != 100 {
		t.Errorf("saved answer = %+v, want original answer with equivalent and 100", submission)
	}
	var persistedAnswer, persistedResult string
	if err := db.QueryRow(`SELECT answer, assessment->>'result' FROM lesson_translation_submissions
		WHERE user_id=$1 AND lesson_id=$2`, userID, lessonID).Scan(&persistedAnswer, &persistedResult); err != nil {
		t.Fatal(err)
	}
	if persistedAnswer != submission.Answer || persistedResult != "unrecognized" {
		t.Errorf("loading progress changed persisted submission: answer=%q, result=%q", persistedAnswer, persistedResult)
	}
}

func TestPostgresLessonTranslationAcceptedAnswers(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	var lessonID, userID int64
	if err := db.QueryRow(`INSERT INTO lessons (title, jlpt_level) VALUES ('はじめまして', 'N5') RETURNING id`).Scan(&lessonID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(`INSERT INTO users (email, password_hash) VALUES ('alternative-translation@example.test', 'test') RETURNING id`).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO lesson_sentences (lesson_id, position, tokens, chinese) VALUES
		($1, 0, '[{"surface":"趣味は音楽を聴くことです。"}]', '爱好是听音乐。'),
		($1, 1, '[{"surface":"私は田中と申します。"}]', '我叫田中（敬语）。'),
		($1, 2, '[{"surface":"私は田中と申します。"}]', '旧题的参考译文。'),
		($1, 3, '[{"surface":"私は佐藤と申します。"}]', '我叫田中（敬语）。')`, lessonID); err != nil {
		t.Fatal(err)
	}
	const screenshotAnswer = "兴趣是听音乐。"
	const acceptedName = "我叫田中。"
	if _, err := db.Exec(`INSERT INTO lesson_translation_submissions
		(user_id, lesson_id, sentence_index, source_text, reference_translation, answer, assessment)
		VALUES ($1,$2,0,'趣味は音楽を聴くことです。','爱好是听音乐。',$3,'{"result":"unrecognized"}'),
		       ($1,$2,1,'私は田中と申します。','我叫田中（敬语）。',$4,'{"result":"unrecognized"}')`,
		userID, lessonID, screenshotAnswer, acceptedName); err != nil {
		t.Fatal(err)
	}

	cfg := &config.Config{
		DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 4, DBMaxIdleConns: 2,
		DBConnMaxLifetime: time.Minute, AppTimezone: time.UTC, JWTSecret: "alternative-translation-test-secret",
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
	request := func(t *testing.T, method, path, body string, status int, dst any) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		resp := httptest.NewRecorder()
		mux.ServeHTTP(resp, req)
		if resp.Code != status {
			t.Fatalf("status = %d, want %d: %s", resp.Code, status, resp.Body)
		}
		if dst != nil {
			if err := json.Unmarshal(resp.Body.Bytes(), dst); err != nil {
				t.Fatal(err)
			}
		}
	}
	progressPath := fmt.Sprintf("/api/v1/lessons/%d/translation-progress", lessonID)
	t.Run("historical answers are regraded on read", func(t *testing.T) {
		var reply struct{ Data lesson.TranslationProgress }
		request(t, http.MethodGet, progressPath, "", http.StatusOK, &reply)
		want := []string{screenshotAnswer, acceptedName}
		if len(reply.Data.Submissions) != len(want) {
			t.Fatalf("submissions = %+v", reply.Data.Submissions)
		}
		for i, submission := range reply.Data.Submissions {
			if submission.Answer != want[i] || submission.Assessment.Result != "equivalent" ||
				submission.Score == nil || *submission.Score != 100 {
				t.Errorf("answer %d was not regraded: %+v", i, submission)
			}
		}
		var unchanged int
		if err := db.QueryRow(`SELECT count(*) FROM lesson_translation_submissions
			WHERE user_id=$1 AND lesson_id=$2 AND score IS NULL AND assessment->>'result'='unrecognized'`,
			userID, lessonID).Scan(&unchanged); err != nil || unchanged != len(want) {
			t.Fatalf("persisted assessments changed: rows=%d error=%v", unchanged, err)
		}
	})
	for _, tc := range []struct {
		name, answer, result, issue string
		index, score                int
	}{
		{"screenshot answer", screenshotAnswer, "equivalent", "", 0, 100},
		{"configured answer", acceptedName, "equivalent", "", 1, 100},
		{"changed activity", "兴趣是看电影。", "meaning_changed", "activity", 0, 0},
		{"unknown activity", "兴趣是听歌剧。", "unrecognized", "", 0, -1},
		{"different reference", acceptedName, "unrecognized", "", 2, -1},
		{"different original", acceptedName, "unrecognized", "", 3, -1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var reply struct {
				Data lesson.SentenceTranslationResult
			}
			path := fmt.Sprintf("/api/v1/lessons/%d/sentences/%d/translation", lessonID, tc.index)
			request(t, http.MethodPost, path, fmt.Sprintf(`{"user_translation":%q}`, tc.answer), http.StatusOK, &reply)
			score := -1
			if reply.Data.Score != nil {
				score = *reply.Data.Score
			}
			if reply.Data.Assessment.Result != translation.AssessmentResult(tc.result) ||
				reply.Data.Assessment.Issue != translation.AssessmentIssue(tc.issue) || score != tc.score {
				t.Errorf("assessment=%+v score=%d, want result=%q issue=%q score=%d",
					reply.Data.Assessment, score, tc.result, tc.issue, tc.score)
			}
		})
	}
}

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
	t.Run("another session can resume and sees the catalog completion", func(t *testing.T) {
		token, _, err := user.SignToken(userID, cfg.JWTSecret, 2*time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		get := func(path string, uidToken string) string {
			t.Helper()
			req := httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer "+uidToken)
			resp := httptest.NewRecorder()
			mux.ServeHTTP(resp, req)
			if resp.Code != http.StatusOK {
				t.Fatalf("%s: status %d: %s", path, resp.Code, resp.Body)
			}
			return resp.Body.String()
		}
		progressPath := fmt.Sprintf("/api/v1/lessons/%d/translation-progress", lessonID)
		progress := get(progressPath, token)
		if !strings.Contains(progress, `"sentence_indexes":[2,5]`) || !strings.Contains(progress, "他不打算前往") {
			t.Fatalf("unexpected saved progress: %s", progress)
		}
		catalog := get("/api/v1/lessons/catalog?status=completed", token)
		if !strings.Contains(catalog, `"completed":true`) || !strings.Contains(catalog, "翻訳練習") {
			t.Fatalf("unexpected completed catalog: %s", catalog)
		}
		var otherID int64
		if err := db.QueryRow(`INSERT INTO users (email,password_hash) VALUES ('other-lesson-translator@example.test','test') RETURNING id`).Scan(&otherID); err != nil {
			t.Fatal(err)
		}
		otherToken, _, err := user.SignToken(otherID, cfg.JWTSecret, time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		if progress := get(progressPath, otherToken); !strings.Contains(progress, `"submissions":[]`) {
			t.Fatalf("another account got saved submissions: %s", progress)
		}
		if catalog := get("/api/v1/lessons/catalog?status=completed", otherToken); !strings.Contains(catalog, `"total":0`) {
			t.Fatalf("another account got completed lessons: %s", catalog)
		}
		importLegacy := func(body string) {
			t.Helper()
			req := httptest.NewRequest(http.MethodPost, progressPath+"/import", strings.NewReader(body))
			req.Header.Set("Authorization", "Bearer "+otherToken)
			resp := httptest.NewRecorder()
			mux.ServeHTTP(resp, req)
			if resp.Code != http.StatusNoContent {
				t.Fatalf("import status %d: %s", resp.Code, resp.Body)
			}
		}
		importLegacy(`{"completed":true,"submissions":[
			{"sentence_index":2,"source":"彼は行きません。","reference_translation":"他不去。","answer":"他要去。","score":100},
			{"sentence_index":5,"source":"旧版本","reference_translation":"他说得很大声。","answer":"他说得很大声。"}]}`)
		partial := get(progressPath, otherToken)
		if !strings.Contains(partial, `"score":0`) || strings.Contains(partial, `"sentence_index":5`) {
			t.Fatalf("expected a regraded result with the stale submission ignored: %s", partial)
		}
		if catalog := get("/api/v1/lessons/catalog?status=completed", otherToken); !strings.Contains(catalog, `"total":0`) {
			t.Fatalf("partial migration counted as complete: %s", catalog)
		}
		importLegacy(`{"submissions":[
			{"sentence_index":2,"source":"彼は行きません。","reference_translation":"他不去。","answer":"他不去。"},
			{"sentence_index":5,"source":"彼はとても大きな声で話した。","reference_translation":"他说得很大声。","answer":"他说得很大声。"}]}`)
		if finished := get(progressPath, otherToken); !strings.Contains(finished, `"score":0`) || !strings.Contains(finished, `"sentence_index":5`) {
			t.Fatalf("import overwrote a saved answer or missed a new one: %s", finished)
		}
		if catalog := get("/api/v1/lessons/catalog?status=completed", otherToken); !strings.Contains(catalog, `"total":1`) {
			t.Fatalf("finished import did not complete reading: %s", catalog)
		}
		if _, err := db.Exec(`UPDATE lesson_sentences SET chinese = '他小声说话。' WHERE lesson_id=$1 AND position=5`, lessonID); err != nil {
			t.Fatal(err)
		}
		if catalog := get("/api/v1/lessons/catalog?status=completed", otherToken); !strings.Contains(catalog, `"total":0`) {
			t.Fatalf("changed exercise still counted as complete: %s", catalog)
		}
	})
}
