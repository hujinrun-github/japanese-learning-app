package study

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"testing"
	"time"

	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

// The handler's default zone stays UTC. Only the saved plan crosses midnight.
type studyFixture struct {
	db     *sql.DB
	now    time.Time
	api    http.Handler
	secret string
}

func newStudyFixture(t *testing.T) *studyFixture {
	t.Helper()
	f := &studyFixture{db: testdb.Open(t, (postgres.Adapter{}).RunMigrations), now: time.Date(2026, 12, 19, 15, 59, 0, 0, time.UTC), secret: rand.Text()}
	for _, stmt := range []string{
		"INSERT INTO users(id,email,password_hash) VALUES(1,'a@example.test','x'),(2,'b@example.test','x')",
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"Asia/Shanghai"}','plan-a')`,
	} {
		if _, err := f.db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	h, err := NewWithClock(f.db, time.UTC, func() time.Time { return f.now })
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	h.Register(mux)
	f.api = user.AuthMiddleware(f.secret, mux)
	return f
}

func (f *studyFixture) device(t *testing.T, id int64) string {
	t.Helper()
	token, _, err := user.SignToken(id, f.secret, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func (f *studyFixture) request(t *testing.T, token string, cmd *Command, want int, dst any) {
	t.Helper()
	method := http.MethodGet
	var buf bytes.Buffer
	if cmd != nil {
		method = http.MethodPost
		if err := json.NewEncoder(&buf).Encode(cmd); err != nil {
			t.Fatal(err)
		}
	}
	r := httptest.NewRequest(method, "/api/v1/study", &buf)
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	f.api.ServeHTTP(w, r)
	var reply struct {
		Data json.RawMessage
		Code string
	}
	if err := json.Unmarshal(w.Body.Bytes(), &reply); err != nil {
		t.Fatal(err)
	}
	if w.Code != want || (want == 409 && reply.Code != "STUDY_CONFLICT") {
		t.Fatalf("%s %+v: HTTP %d (%s), want %d", method, cmd, w.Code, reply.Code, want)
	}
	if dst != nil {
		if err := json.Unmarshal(reply.Data, dst); err != nil {
			t.Fatal(err)
		}
	}
}

func (f *studyFixture) read(t *testing.T, token string) View {
	t.Helper()
	var v View
	f.request(t, token, nil, 200, &v)
	return v
}

func (f *studyFixture) count(t *testing.T, stmt string, want int) {
	t.Helper()
	var n int
	if err := f.db.QueryRow(stmt).Scan(&n); err != nil || n != want {
		t.Fatalf("%s got %d want %d: %v", stmt, n, want, err)
	}
}

func TestV2LostResponseAtPlanMidnight(t *testing.T) {
	f := newStudyFixture(t)
	a, b, other := f.device(t, 1), f.device(t, 1), f.device(t, 2)
	f.request(t, "", nil, 401, nil)
	start := f.read(t, a)
	if start.Day != "2026-12-19" || len(start.First) != 0 || start.Version != 0 {
		t.Fatal(start.Day, start.First, start.Version)
	}
	lost := Command{Revision: start.Revision, Version: start.Version, Key: "original-A", Op: "submit", Inputs: []Input{{ID: "place1", Answer: "车站"}}, Plays: []Play{{Track: "all1", Rate: 1, End: 11090, Complete: true}}}
	f.request(t, a, &lost, 200, nil) // Client A discards the committed receipt.
	f.count(t, "SELECT count(*) FROM study_attempts WHERE first_try AND day='2026-12-19' AND user_id=1", 1)
	f.now = f.now.Add(2 * time.Minute)
	stale := lost
	stale.Key = "another-B"
	stale.Inputs = []Input{{ID: "place1", Answer: "书店"}}
	f.request(t, b, &stale, 409, nil)
	before := f.read(t, b)
	for range 2 {
		var version int
		f.request(t, a, &lost, 200, &version)
		if version != 1 {
			t.Fatal(version)
		}
	}
	stale.Key = lost.Key
	f.request(t, b, &stale, 409, nil)
	stale.Version = 1
	f.request(t, other, &stale, 409, nil)
	foreign := f.read(t, other)
	if foreign.Version != 0 || len(foreign.First)+len(foreign.History)+len(foreign.Due) != 0 {
		t.Fatal("another account saw an attempt")
	}
	for _, token := range []string{a, b} {
		v := f.read(t, token)
		first, d := v.First["place1"], v.Due["place1"]
		if v.Version != 1 || v.Day != "2026-12-20" || !slices.Equal(v.Days, []string{"2026-12-19"}) || len(v.History) != 1 || !reflect.DeepEqual(v.History[0], first) || !reflect.DeepEqual(before.State, v.State) || first.Answer != "车站" || first.Day != "2026-12-19" || !first.Formal || first.Result != "错误" || d.Day != "2026-12-20" || d.Stage != 0 || d.Weak != "place1" || v.Plan.Next["place1"] != "voice1" {
			t.Fatalf("day=%s v=%d practice=%v first=%+v due=%+v plan=%+v", v.Day, v.Version, v.Days, first, d, v.Plan)
		}
	}
	f.count(t, "SELECT count(*) FROM study_attempts", 1)
	f.count(t, "SELECT count(*) FROM study_commands", 1)
	f.count(t, "SELECT count(*) FROM study_profiles", 1)
	f.count(t, "SELECT count(*) FROM mistakes", 1)
	f.count(t, "SELECT wrong_count FROM mistakes WHERE user_id=1 AND module='study' AND item_key='place1'", 1)
	// The same key belongs to a different namespace for account 2.
	stale.Version = 0
	f.request(t, other, &stale, 200, nil)
	if f.read(t, other).First["place1"].Result != "独立" || !reflect.DeepEqual(before.State, f.read(t, a).State) {
		t.Fatal("request isolation failed")
	}
}

func TestV2RejectedPairIsAtomic(t *testing.T) {
	f := newStudyFixture(t)
	token := f.device(t, 1)
	v := f.read(t, token)
	c := Command{Op: "submit", Key: "pair-key", Revision: v.Revision, Inputs: []Input{{ID: "place1", Answer: "学校"}, {ID: "time1", Answer: " "}}, Plays: []Play{{Track: "all1", Rate: 1, Complete: true, End: 11090}}}
	f.request(t, token, &c, 409, nil)
	for _, table := range []string{"study_attempts", "mistakes", "study_commands", "study_profiles"} {
		f.count(t, "SELECT count(*) FROM "+table, 0)
	}
	if !reflect.DeepEqual(v.State, f.read(t, token).State) {
		t.Fatal("partial submit leaked evidence")
	}
	c.Inputs[1].Answer = "明天早上"
	f.request(t, token, &c, 200, nil)
	after := f.read(t, token)
	if after.Version != 1 || after.First["time1"].Result != "独立" || after.First["place1"].Result != "错误" {
		t.Fatal(after.First)
	}
	f.count(t, "SELECT count(*) FROM study_attempts", 2)
	f.count(t, "SELECT count(*) FROM mistakes", 1)
}

func TestV2ExhaustedPlaceAfterEarlyCheck(t *testing.T) {
	for _, tc := range []struct {
		name, answer, clock string
		rate                float64
		clear               bool
	}{
		{"pass", "面包店", "今天晚上", 1, true},
		{"placeOnly", "面包店", "明天早上", 1, true},
		{"slow", "面包店", "今天晚上", .8, false},
		{"wrongThenFixed", "学校", "今天晚上", 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newStudyFixture(t)
			token := f.device(t, 1)
			send := func(c Command) View {
				t.Helper()
				v := f.read(t, token)
				c.Key, c.Revision, c.Version = rand.Text(), v.Revision, v.Version
				f.request(t, token, &c, 200, nil)
				return f.read(t, token)
			}
			wrong := send(Command{Op: "submit", Inputs: []Input{{ID: "place1", Answer: "车站"}, {ID: "time1", Answer: tc.clock}}, Plays: []Play{{Track: "all1", Rate: 1, Complete: true, End: 11090}}})
			if tc.clock == "明天早上" && (wrong.First["time1"].Result != "独立" || wrong.Due["time1"].Day != "2026-12-22") {
				t.Fatal(wrong.Due)
			}
			if wrong.Due["place1"].Weak != "place1" || wrong.Plan.Next["place1"] != "voice1" {
				t.Fatal(wrong.Due, wrong.Plan)
			}
			v := send(Command{Op: "submit", Inputs: []Input{{ID: "voice1", Answer: tc.answer}}, Plays: []Play{{Track: "testL1", Rate: tc.rate, Complete: true, End: 6895}}})
			if tc.answer == "学校" {
				v = send(Command{Op: "submit", Mode: "retry", Inputs: []Input{{ID: "voice1", Answer: "面包店"}}})
				if v.Last["voice1"].Result != "已纠正" || v.First["voice1"].Correct {
					t.Fatal(v.Last, v.First)
				}
			}
			a, d := v.First["voice1"], v.Due["place1"]
			if a.Formal || !a.Early || !a.New || (a.Result == "独立") != tc.clear || (d.Weak == "") != tc.clear || (d.ResolvedBy == "voice1") != tc.clear || d.Day != "2026-12-20" || d.Stage != 0 || v.Due["time1"] != wrong.Due["time1"] {
				t.Fatalf("check=%+v due=%+v", a, v.Due)
			}
			f.now = f.now.Add(2 * time.Minute)
			next := f.read(t, token)
			if next.Day != d.Day || next.Plan.Held["place1"] != "待新题" || next.Plan.Next["place1"] != "" || len(next.Plan.List) != 0 {
				t.Fatal(next.Day, next.Plan)
			}
			after := send(Command{Op: "submit", Mode: "retry", Inputs: []Input{{ID: "place1", Answer: "书店"}}})
			last := after.Last["place1"]
			if last.Formal || last.New || last.First || last.Result != "已纠正" || !reflect.DeepEqual(after.First, v.First) || !reflect.DeepEqual(after.Due, v.Due) || after.Plan.Held["place1"] != "待新题" {
				t.Fatal(after.Due, last, after.Plan)
			}
			f.count(t, "SELECT count(*) FROM study_attempts WHERE result->>'Formal'='true'", 2)
			f.count(t, "SELECT wrong_count FROM mistakes WHERE item_key='place1'", 1)
		})
	}
}

func TestV2PlaybackBoundaries(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct {
		id, track, answer string
		ms                int
	}{
		{"west", "msg", "西口", 6445}, {"day0", "a", "東口", 6538}, {"hear", "test", "九点半 · 公交站", 6119}, {"place1", "all1", "书店", 11090},
	} {
		for _, tc := range []struct {
			name       string
			start, end int
			want       string
		}{
			{"zeroSlowThenFull", 0, 0, "独立"}, {"reversedSlowThenFull", 5, 2, "独立"}, {"tailOnly", 1, 0, "待核验"}, {"stopped", 0, 100, "待核验"},
		} {
			t.Run(item.id+"/"+tc.name, func(t *testing.T) {
				s := initial()
				s.roll("2026-12-19")
				q := c.Items[item.id]
				s.Page = item.id
				full := Play{Track: item.track, Rate: 1, End: item.ms, Complete: true}
				switch tc.name {
				case "tailOnly":
					full.Start = tc.start
				case "stopped":
					full.End = tc.end
					full.Complete = false
				default:
					s.play(c, Play{Track: item.track, Start: tc.start, End: tc.end, Rate: .8})
				}
				s.play(c, full)
				a := s.grade(c, Input{ID: item.id, Answer: item.answer}, s.Day)
				d := s.Due[q.Target]
				s.play(c, Play{Track: item.track, Rate: .8, End: item.ms, Complete: true})
				s.help(item.id, "看稿")
				if a.Result != tc.want || a.Formal != (tc.want == "独立" && !q.Quiz) || !reflect.DeepEqual(s.First[item.id], a) || s.Due[q.Target] != d || q.Quiz && d.Day != "" || a.Formal && (d.Stage != 1 || d.Day != "2026-12-22") {
					t.Fatal(a, d)
				}
			})
		}
	}
}

func TestV2EarlySlowAcrossTargets(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id, prior, track, answer string
		ms                       int
	}{
		{"altPlace", "west", "a", "东口", 6538},
		{"day1", "day0", "b", "改札口の前", 4657},
		{"voice1", "place1", "testL1", "面包店", 6895},
	} {
		t.Run(tc.id, func(t *testing.T) {
			s := initial()
			s.roll("2026-12-19")
			q := c.Items[tc.id]
			original := Schedule{ID: tc.prior, Day: "2026-12-26", Weak: tc.prior, Stage: 2}
			s.Due[q.Target] = original
			s.Page = q.ID
			s.play(c, Play{Track: tc.track, Rate: .8, End: tc.ms, Complete: true})
			a := s.grade(c, Input{ID: q.ID, Answer: tc.answer}, s.Day)
			if !a.Early || !a.New || a.Formal || a.Result != "辅助" || a.Due != original.Day || s.Due[q.Target] != original || s.LastPractice != s.Day {
				t.Fatalf("attempt=%+v schedule=%+v practice=%s", a, s.Due[q.Target], s.LastPractice)
			}
		})
	}
}
