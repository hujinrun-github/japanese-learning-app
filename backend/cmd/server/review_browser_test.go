//go:build studybrowser

package main

import (
	"compress/gzip"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"japanese-learning-app/internal/config"
	"japanese-learning-app/internal/module/study"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

// Run after building front/react. All browser traffic goes to this test schema.
func TestReviewBrowser(t *testing.T) {
	t.Setenv("STUDY_V2", "on")
	db := newMigratedPostgresServerDB(t)
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	sql := func(q string, args ...any) { t.Helper(); _, err := db.Exec(q, args...); check(err) }
	loc, err := time.LoadLocation("Asia/Shanghai")
	check(err)
	cfg := &config.Config{DatabaseURL: testdb.URL(t, db), DBMaxOpenConns: 25, DBMaxIdleConns: 25, AppTimezone: loc, JWTSecret: rand.Text(), JWTExpireHours: 1, AudioStorePath: t.TempDir()}
	app, cleanup, err := buildPostgresServerMux(t.Context(), cfg, t.TempDir(), t.TempDir(), &user.StubMailer{}, "http://localhost")
	check(err)
	defer cleanup()
	pw := rand.Text()
	sql("INSERT INTO users(id,email,password_hash) VALUES(1,'one@example.test',$1),(2,'two@example.test',$1)", user.HashPassword(pw))
	now := time.Now().In(loc)
	sql(`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,$1,$2)`, fmt.Sprintf(`{"title":"晚间学习","start_date":"%s","end_date":"%s","time":"20:00","timezone":"Asia/Shanghai","duration_minutes":20,"reminder_minutes":10,"weekdays":[0,1,2,3,4,5,6],"words":20,"time_slots":[{"id":"evening","title":"晚间学习","time":"20:00","duration_minutes":20,"tasks":[{"id":"words","title":"复习20个单词","path":"/words/review?level=all","minutes":20,"practice_target":20}]}]}`, now.AddDate(0, 0, -1).Format(time.DateOnly), now.AddDate(0, 0, 10).Format(time.DateOnly)), rand.Text())
	// Use the same built-in examples for both variants. Suffixes keep the keys unique.
	seed, err := os.ReadFile("../../../data/seed/words_n5.json")
	check(err)
	sql(`WITH material AS MATERIALIZED (
 SELECT i, $1::jsonb->((i-1)%jsonb_array_length($1::jsonb)) AS w FROM generate_series(1,6000)i
 ), inserted AS (
 INSERT INTO words(id,kanji_form,reading,part_of_speech,meaning,jlpt_level,reading_type)
 SELECT i,(w->>'kanji_form')||i,w->>'reading',w->>'part_of_speech',w->>'meaning','N'||(1+i%5),coalesce(w->>'reading_type','')
 FROM material RETURNING id
 )
 INSERT INTO word_examples(word_id,position,japanese,chinese,furigana_html)
 SELECT id,0,w#>>'{examples,0,japanese}',w#>>'{examples,0,chinese}',coalesce(w#>>'{examples,0,furigana_html}','')
 FROM inserted JOIN material ON id=i`, string(seed))
	sql(`INSERT INTO word_records(user_id,word_id,next_review_at,updated_at)
 SELECT 1,id,now()+(CASE WHEN id<=3000 THEN -2 ELSE 2 END)*interval '1 day'+id*interval '1 second',now()-interval '4 days' FROM words;
 ANALYZE words; ANALYZE word_examples`)
	baseline := os.Getenv("REVIEW_BASELINE") == "1"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Review-Delay") == r.URL.Path {
			time.Sleep(300 * time.Millisecond)
		}
		if r.Header.Get("X-Review-Encoding") == "identity" {
			r.Header.Set("Accept-Encoding", "identity")
		}
		// Reproduce the previous report's gateway compression only on the old build.
		if baseline && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") && (r.URL.Path == "/api/v1/study" || r.URL.Path == "/api/v1/words/queue") {
			rec := httptest.NewRecorder()
			app.ServeHTTP(rec, r)
			for k, v := range rec.Header() {
				w.Header()[k] = v
			}
			if rec.Header().Get("Content-Encoding") == "" && rec.Body.Len() >= 1024 {
				w.Header().Set("Content-Encoding", "gzip")
				w.WriteHeader(rec.Code)
				z := gzip.NewWriter(w)
				_, _ = z.Write(rec.Body.Bytes())
				_ = z.Close()
			} else {
				w.WriteHeader(rec.Code)
				_, _ = w.Write(rec.Body.Bytes())
			}
			return
		}
		app.ServeHTTP(w, r)
	}))
	defer srv.Close()
	dir, err := filepath.Abs("../../../front/react")
	check(err)
	type fixture struct {
		name         string
		events, work int
	}
	cases := []fixture{{"large", 20, 1000}}
	if os.Getenv("REVIEW_BENCH") != "" {
		cases = append([]fixture{{"light", 1, 0}, {"medium", 5, 200}, {"many", 20, 0}}, cases...)
	}
	for _, c := range cases {
		sql(`UPDATE word_records r SET review_history_json=(SELECT jsonb_agg(jsonb_build_object('reviewed_at',now()-(d*4+4+r.word_id%12)*interval '1 day'-r.word_id*interval '1 second','rating','normal','request_id',gen_random_uuid()::text) ORDER BY d DESC) FROM generate_series(0,$1::integer-1) d)`, c.events)
		sql("DELETE FROM study_attempts WHERE user_id=1; DELETE FROM study_profiles WHERE user_id=1; ANALYZE word_records")
		if c.work > 0 {
			m := map[string]study.Practice{}
			for i := 1; i <= c.work; i++ {
				id := fmt.Sprintf("word:%d:3", i+3000)
				day := now.AddDate(0, 0, -(4 + i%25)).Format(time.DateOnly)
				a := study.Attempt{Input: study.Input{ID: id, Answer: "みず"}, First: true, Correct: true, Formal: true, Target: id, Result: "独立", Day: day, Correction: "みず"}
				m[id] = study.Practice{ID: id, Title: "水", Path: fmt.Sprintf("/words/review?level=all&queue=review&plan_slot=evening&plan_task=words&limit=20&at=%d", i+3000), First: a, Last: a, Step: "done", Changed: i}
			}
			raw, err := json.Marshal(map[string]any{"Practice": m})
			check(err)
			sql("INSERT INTO study_profiles(user_id,revision,version,state) SELECT 1,revision,$1,$2 FROM study_catalog", c.work, raw)
			sql(`INSERT INTO study_attempts(user_id,revision,item,day,first_try,result)
   SELECT 1,revision,ev.key,(ev.value->'First'->>'Day')::date,true,ev.value->'First' FROM study_profiles CROSS JOIN LATERAL jsonb_each(state->'Practice') ev`)
		}
		sql("ANALYZE study_profiles; ANALYZE study_attempts")
		if !baseline {
			sql("ANALYZE practice_events")
		}
		cmd := exec.CommandContext(t.Context(), "node", "scripts/review-browser.cjs")
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), "LEARNER_API_URL="+srv.URL, "REVIEW_TEST_PASSWORD="+pw, "REVIEW_CASE="+c.name)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		check(cmd.Run())
		if !baseline && c.name == "large" {
			var answers, ratings, other int
			check(db.QueryRow(`SELECT (SELECT count(*) FROM study_attempts WHERE user_id=1 AND item='word:1:3' AND first_try AND result->>'Answer'='みず'),
           (SELECT jsonb_array_length(review_history_json) FROM word_records WHERE user_id=1 AND word_id=1),
           (SELECT count(*) FROM word_records WHERE user_id=2)`).Scan(&answers, &ratings, &other))
			if answers != 1 || ratings != c.events+1 || other != 0 {
				t.Fatalf("answers=%d history=%d other=%d", answers, ratings, other)
			}
		}
	}
}
