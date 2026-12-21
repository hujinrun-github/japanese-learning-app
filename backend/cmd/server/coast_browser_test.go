//go:build studybrowser

package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"japanese-learning-app/internal/cli"
	"japanese-learning-app/internal/config"
	pgdata "japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/admin"
	"japanese-learning-app/internal/module/errata"
	"japanese-learning-app/internal/module/study"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/store"
	"japanese-learning-app/internal/testdb"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sync/atomic"
	"testing"
	"time"
)

func TestCoastBrowser(t *testing.T) {
	db := newMigratedPostgresServerDB(t)
	t.Setenv("STUDY_V2", "on")
	audio := t.TempDir()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.CommandContext(t.Context(), "python3", "../../../front/react/scripts/coast-fixtures.py", audio)
	cmd.Stderr = os.Stderr
	check(cmd.Run())
	base := "../../../data/seed/"
	wordFile := base + "words_n5.json"
	b, err := os.ReadFile(wordFile)
	check(err)
	var words []struct {
		Form     string `json:"kanji_form"`
		Reading  string
		Part     string `json:"part_of_speech"`
		Meaning  string
		Examples []struct{ Japanese, Chinese string }
	}
	check(json.Unmarshal(b, &words))
	han := regexp.MustCompile(`\p{Han}`)
	for i, w := range words {
		if w.Form == "" || w.Reading == "" || w.Part == "" || !han.MatchString(w.Meaning) || len(w.Examples) == 0 || w.Examples[0].Japanese == "" || w.Examples[0].Chinese == "" {
			t.Fatalf("N5 item %d incomplete", i)
		}
	}
	_, err = cli.ImportWordsFromFile(db, wordFile, false)
	check(err)
	_, err = cli.ImportGrammarFromFile(db, base+"grammar_n5.json")
	check(err)
	_, err = cli.ImportSpeakingFromFile(db, base+"speaking_materials.json")
	check(err)
	_, err = cli.ImportWritingFromFile(db, base+"writing_questions.json")
	check(err)
	for _, f := range []string{base + "lessons_n5.json", base + "lessons_shadowing_pilot.json", filepath.Join(audio, "fixtures.json")} {
		_, err = cli.ImportLessonsToPostgresFromFile(db, f)
		check(err)
	}
	_, err = pgdata.SeedListeningQuestions(t.Context(), db)
	check(err)
	_, err = db.Exec(`INSERT INTO listening_questions(id,lesson_id,position,prompt,options_json,correct_option_index,explanation,evidence_sentence_index) VALUES
	('market-price',6,0,'苹果单价是多少？','["三百日元","一百日元"]',1,'百円是一百日元。',1),
	('library-day',7,0,'哪一天闭馆？','["周末","周三"]',1,'水曜日是星期三。',1)`)
	check(err)
	cfg := &config.Config{AudioStorePath: audio, DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 6, DBMaxIdleConns: 2, AppTimezone: time.UTC, JWTSecret: rand.Text(), JWTExpireHours: 72}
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
	// Loopback-only fixtures in the test binary. No reset message is sent or logged.
	mux.Handle("POST /api/test/setup/{kind}", user.AuthMiddleware(cfg.JWTSecret, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid, ok := user.UserIDFromContext(r.Context())
		if !ok {
			w.WriteHeader(401)
			return
		}
		kind := r.PathValue("kind")
		var e error
		var value any = true
		switch kind {
		case "reset", "expired":
			secret := rand.Text()
			until := time.Now().Add(time.Hour)
			if kind == "expired" {
				until = time.Now().Add(-time.Hour)
			}
			_, e = db.ExecContext(r.Context(), "INSERT INTO password_reset_tokens (token,user_id,expires_at,used) VALUES ($1,$2,$3,FALSE)", secret, uid, until)
			value = secret
		case "due":
			_, e = db.ExecContext(r.Context(), `INSERT INTO word_records(user_id,word_id,next_review_at,updated_at)
VALUES($1,1,now()-interval '2 days',now()-interval '4 days'),($1,2,now()-interval '3 days',now()-interval '5 days')`, uid)
		case "references":
			result, err := db.ExecContext(r.Context(), `UPDATE translation_sentences SET reference_translation=CASE source_text
                 WHEN '彼女は大きな声で話します。' THEN '她讲话很大声。'
                 WHEN '今天不去。' THEN '今日は行きません。' END
                 WHERE source_text IN ('彼女は大きな声で話します。','今天不去。')`)
			e = err
			if e == nil {
				value, e = result.RowsAffected()
			}
		case "today":
			offset.Store(0)
		case "gap2":
			offset.Store(3)
		case "gap3":
			offset.Store(4)
		case "gap5":
			offset.Store(6)
		case "day2":
			offset.Store(1)
		default:
			w.WriteHeader(400)
			return
		}
		if e != nil {
			t.Errorf("setup %s failed", kind)
			w.WriteHeader(500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(value); err != nil {
			t.Error(err)
		}
	})))
	mux.Handle("/", app)
	server := httptest.NewServer(mux)
	defer server.Close()
	runtime, err := (pgdata.Adapter{}).NewStoreRuntime(db, store.StoreDeps{AppTimezone: time.UTC})
	check(err)
	token := rand.Text()
	h := admin.NewHandler(admin.HandlerConfig{AdminToken: token, WordStore: runtime.Admin.Words, GrammarStore: runtime.Admin.Grammar, SpeakingStore: runtime.Admin.Speaking, WritingStore: runtime.Admin.Writing, TranslationStore: runtime.Admin.Translation, PracticeLinks: pgdata.NewPracticeLinkStore(db), UserStore: runtime.Admin.Users, ErrataStore: errata.NewStore(db), DB: db, AudioStorePath: audio, ShadowingMaterialsDB: db})
	management := httptest.NewServer(h.RegisterRoutes())
	defer management.Close()
	t.Setenv("COAST_ADMIN", management.URL)
	t.Setenv("COAST_KEY", token)
	runStudyBrowser(t, server.URL, "scripts/coast-browser.cjs", "on")
	for _, table := range []string{"study_attempts", "word_records", "lesson_translation_submissions", "study_profiles", "listening_attempts"} {
		var count int
		check(db.QueryRow("SELECT count(*) FROM " + table).Scan(&count))
		t.Log(table, count)
	}
}
