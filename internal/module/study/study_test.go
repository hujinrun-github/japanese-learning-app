package study

import (
	"fmt"
	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/favorite"
	"japanese-learning-app/internal/testdb"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestCatalog(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Books) != 2 || len(c.Spans) != 26 || c.Items["confirm"].Target != "place0" {
		t.Fatal("incomplete catalog")
	}
	for _, id := range []string{"place0", "voice1", "proof1"} {
		q := c.Items[id]
		q.Answer = "invalid"
		c.Items[id] = q
		if validate(c) == nil {
			t.Fatalf("invalid choice %s", id)
		}
		c, err = loadCatalog()
		if err != nil {
			t.Fatal(err)
		}
	}
	c.Variants["place0"] = []string{"missing"}
	if validate(c) == nil {
		t.Fatal("accepted unknown variant")
	}
	c.Variants["place0"] = []string{"place0", "confirm"}
	c.Spans["00"] = []int{999999, 100}
	if validate(c) == nil {
		t.Fatal("accepted invalid cut")
	}
}
func TestClock(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		slow        string
		place, time string
	}{
		{"", "独立", "独立"}, {"all0", "辅助", "辅助"}, {"l03", "独立", "辅助"}, {"l01", "辅助", "独立"},
	} {
		s := initial()
		day := "2026-12-19"
		if tc.slow != "" {
			s.play(c, Play{Track: tc.slow, Rate: 0.8, End: 12000})
		}
		s.play(c, Play{Track: "all0", Rate: 1, End: 30000, Complete: true})
		for _, id := range []string{"place0", "time0"} {
			a := s.grade(c, Input{ID: id, Answer: c.Items[id].Answer}, day)
			want := tc.place
			if id == "time0" {
				want = tc.time
			}
			if a.Result != want {
				t.Errorf("%s %s=%+v", tc.slow, id, a)
			}
		}
	}
}
func TestReminder(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name     string
		steps    []string
		priority bool
		due      string
	}{
		{"early", []string{"place0-", "place0", "confirm"}, false, "2026-12-20"},
		{"reverse", []string{"confirm", "place0-"}, true, "2026-12-22"},
		{"corrected", []string{"place0-", "confirm-", "confirm"}, true, "2026-12-20"},
		{"combined", []string{"place0-", "voice0"}, true, "2026-12-20"},
	} {
		s := initial()
		for _, step := range tc.steps {
			id := strings.TrimSuffix(step, "-")
			q := c.Items[id]
			ans := q.Answer
			if id != step {
				ans = q.Opts[0]
			}
			s.play(c, Play{Track: q.Track, Rate: 1, End: 30000, Complete: true})
			s.grade(c, Input{ID: id, Answer: ans}, "2026-12-19")
		}
		d := s.Due["place0"]
		if (d.Weak != "") != tc.priority || d.Day != tc.due {
			t.Errorf("%s %+v", tc.name, d)
		}
	}
}
func TestStorage(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	for i := 1; i <= 2; i++ {
		if _, err := db.Exec("INSERT INTO users(email,password_hash) VALUES ($1,'test')", fmt.Sprintf("%d@sample.test", i)); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Date(2026, 12, 19, 23, 59, 0, 0, time.UTC)
	h, err := New(db, time.UTC)
	if err != nil {
		t.Fatal(err)
	}
	h.now = func() time.Time { return now }
	if _, err := New(db, time.UTC); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := db.QueryRow("SELECT count(*) FROM study_catalog").Scan(&n); err != nil || n != 1 {
		t.Fatal(err, n)
	}
	var wg sync.WaitGroup
	var win Command
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			cmd := Command{Key: fmt.Sprint("request-", i), Op: "submit", Plays: []Play{{Track: "all0", Rate: 1, End: 15000, Complete: true}}, Inputs: []Input{{ID: "place0", Answer: []string{"车站门口", "海边公园"}[i]}}}
			if _, err := h.update(t.Context(), 1, cmd); err == nil {
				win = cmd
			}
		}(i)
	}
	wg.Wait()
	if win.Key == "" {
		t.Fatal("no winner")
	}
	now = now.Add(2 * time.Minute)
	for i := 0; i < 2; i++ {
		if _, err := h.update(t.Context(), 1, win); err != nil {
			t.Fatal(err)
		}
	}
	win.Op = "end"
	if _, err := h.update(t.Context(), 1, win); err == nil {
		t.Fatal("key reuse")
	}
	for _, sql := range []string{"SELECT count(*) FROM study_attempts WHERE user_id=1 AND day='2026-12-19'", "SELECT wrong_count FROM mistakes WHERE user_id=1", "SELECT count(*) FROM study_profiles WHERE user_id<>2"} {
		if err := db.QueryRow(sql).Scan(&n); err != nil || n != 1 {
			t.Fatal(sql, n, err)
		}
	}
}

func TestPlan(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		last  string
		mins  int
		quiet bool
		want  string
	}{
		{"", 8, false, "intro"}, {"2026-12-16", 8, false, "v32,day0,exist,reply"}, {"2026-12-15", 8, false, "v32,day0"}, {"2026-12-18", 3, false, "v32,day0"}, {"2026-12-18", 15, true, "v32,exist,reply"},
	} {
		s := initial()
		s.LastPractice = tc.last
		s.Prefs.Usual = tc.mins
		s.roll("2026-12-19")
		s.Prefs.Quiet = tc.quiet
		if tc.last != "" {
			for _, k := range []string{"v32", "commute", "exist", "reply"} {
				s.Due[k] = Schedule{ID: k, Day: s.Day}
			}
		}
		p := s.plan(c)
		if strings.Join(p.List, ",") != tc.want {
			t.Errorf("%+v got %+v", tc, p)
		}
	}
}

func TestSkillBoundaries(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ id, input, want string }{
		{"v32", "かいさつくち", "错误"}, {"v32", "kaisatsuguchi", "独立"}, {"v40", "ひがしぐち", "独立"}, {"v40", "higashiguchi", "独立"}, {"v52", "かいさつぐち", "错误"}, {"v52", "改札口", "独立"},
		{"action", "で", "独立"}, {"exist", "に", "独立"}, {"build", "十時に西口で会おう", "独立"}, {"build", "西口で十時に会おう", "独立"}, {"build", "西口に十時で会おう", "错误"},
		{"relay", "先去西口，再去东口。", "错误"}, {"relay", "不在西口，改到东口。", "独立"},
		{"dict01", "駅の前じゃなく、海の見える喫茶店で会おう。", "错误"}, {"dict01", "えきのまえじゃなくて、海のみえるきっさてんで会おう", "独立"},
		{"dict01", "駅の前じゃなくて、海の見える喫茶店に会おう。", "错误"},
		{"dict01", "液の前じゃなくて、海の見える喫茶店で会おう。", "错误"},
	} {
		s := initial()
		s.roll("2026-12-19")
		q := c.Items[tc.id]
		s.show(q)
		if q.Track != "" {
			s.play(c, Play{Track: q.Track, Rate: 1, End: 30000, Complete: true})
		}
		a := s.grade(c, Input{ID: tc.id, Answer: tc.input}, s.Day)
		if a.Result != tc.want {
			t.Errorf("%s %+v", tc.input, a)
		}
		if tc.id == "dict01" && strings.Contains(tc.input, "なく、") && (strings.Count(a.Correction, "缺") != 1 || !strings.Contains(a.Correction, "て")) {
			t.Errorf("alignment: %+v", a)
		}
	}
}
func TestCrossModule(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		source, target string
		blocked        bool
	}{
		{"reply", "west", true}, {"speak", "hour", true}, {"tell", "west", true}, {"relay", "day0", true}, {"observe", "west", false}, {"v01", "west", false}, {"text", "hear", true},
	} {
		s := initial()
		s.roll("2026-12-19")
		s.show(c.Items[tc.source])
		if s.exposed(c.Items[tc.target]) != tc.blocked {
			t.Errorf("%+v", tc)
		}
	}
	for _, tc := range []struct {
		mode string
		want string
	}{
		{"unplayed", "待核验"}, {"slow", "辅助"}, {"original", "独立"}, {"tiles", "辅助"}, {"script", "辅助"},
	} {
		s := initial()
		q := c.Items["dict01"]
		switch tc.mode {
		case "slow":
			s.play(c, Play{Track: q.Track, Rate: .8, End: 1000})
		case "tiles", "script":
			s.help(q.ID, tc.mode)
		}
		if tc.mode != "unplayed" {
			s.play(c, Play{Track: q.Track, Rate: 1, End: 4000, Complete: true})
		}
		a := s.grade(c, Input{ID: q.ID, Answer: q.Answer}, "2026-12-19")
		if a.Result != tc.want {
			t.Errorf("%s %+v", tc.mode, a)
		}
	}
}
func TestStages(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	s := initial()
	day := "2026-01-01"
	for n, id := range c.Variants["v32"] {
		s.roll(day)
		a := s.grade(c, Input{ID: id, Answer: "かいさつぐち"}, day)
		day = shift(day, []int{3, 7, 14, 30}[n])
		if a.Due != day || !a.Formal {
			t.Fatal(a)
		}
	}
	s.roll(day)
	if s.plan(c).Held["v32"] != "待新题" {
		t.Fatal("repeated variant")
	}
	a := s.grade(c, Input{ID: "v32", Answer: "かいさつぐち"}, day)
	if a.Formal || a.Due != day {
		t.Fatal(a)
	}
	// Introduce an unseen fixture after the four variants are exhausted.
	q := c.Items["v32"]
	q.ID = "future"
	c.Items[q.ID] = q
	a = s.grade(c, Input{ID: q.ID, Answer: "かいさつくち"}, day)
	if !a.Formal || a.Due != shift(day, 1) || s.Due[q.Target].Stage != 0 {
		t.Fatal(a)
	}
}
func TestPlayback(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"hear", "west", "hour", "place0", "place1", "time0", "time1", "day0", "day1", "day2", "altPlace", "altTime", "confirm", "voice0", "voice1", "extra"} {
		for _, tc := range []struct {
			slow, full bool
			want       string
		}{
			{true, true, "辅助"}, {false, true, "独立"}, {true, false, "辅助"}, {false, false, "待核验"},
		} {
			s := initial()
			s.roll("2026-12-19")
			q := c.Items[id]
			if id == "extra" {
				s.Due[q.Target] = Schedule{Day: "2026-12-26", Weak: "previous"}
			}
			if tc.slow {
				s.play(c, Play{Track: q.Track, End: 30000, Rate: .8, Complete: true})
			}
			if tc.full {
				s.play(c, Play{Track: q.Track, End: 30000, Rate: 1, Complete: true})
			}
			a := s.grade(c, Input{ID: id, Answer: q.Answer}, s.Day)
			s.play(c, Play{Track: q.Track, End: 30000, Rate: .8, Complete: true})
			if a.Result != tc.want || s.First[id].Result != tc.want {
				t.Errorf("%s %+v %+v", id, tc, a)
			}
			if id == "extra" && (a.Formal || a.Due != "2026-12-26" || tc.slow && s.Due[q.Target].Weak == "") {
				t.Fatal(a)
			}
			if q.Quiz && (a.Formal || a.Due != "") {
				t.Fatal(a)
			}
		}
	}
}
func TestSelfAndReading(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"reply", "tell", "speak"} {
		for _, assisted := range []bool{false, true} {
			s := initial()
			s.roll("2026-12-19")
			gap := 2
			if assisted {
				s.help(id, "示范")
				gap = 1
			}
			s.Originals[id] = "初稿"
			a := s.grade(c, Input{ID: id, Answer: "会用", Checks: []bool{true, true, true}, Final: "定稿"}, s.Day)
			if a.Due != shift(s.Day, gap) || a.Formal || a.Draft != "初稿" || a.Final != "定稿" {
				t.Fatal(a)
			}
		}
	}
	s := initial()
	s.roll("2026-12-19")
	if s.view(c).Items["proof1"].Pos != 0 {
		t.Fatal("leaked evidence")
	}
	a := s.grade(c, Input{ID: "gist1", Answer: "图案"}, s.Day)
	if a.Result != "独立" || s.view(c).Items["gist1"].Why != "" {
		t.Fatal("early feedback")
	}
	s.help("proof1", "定位")
	b := s.grade(c, Input{ID: "proof1", Answer: c.Items["proof1"].Answer}, s.Day)
	if b.Result != "辅助" || s.First["gist1"].Result != "独立" {
		t.Fatal(b)
	}
}

func TestRoundBoundaries(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	s := initial()
	s.roll("2026-12-19")
	act := func(m Command) error { m.Key = "command01"; return s.apply(t.Context(), nil, 1, c, m) }
	if act(Command{Op: "start", Mode: "module1", Queue: []string{"v10"}}) == nil {
		t.Fatal("a single word cannot complete the lesson")
	}
	if err := act(Command{Op: "start", Mode: "today", Queue: []string{"intro"}}); err != nil {
		t.Fatal(err)
	}
	if act(Command{Op: "start", Mode: "today", Queue: []string{"intro"}}) == nil {
		t.Fatal("overlapping formal runs")
	}
	if err := act(Command{Op: "start", Mode: "module2", Queue: []string{"observe", "action", "exist"}}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"observe", "action", "exist"} {
		if id != "observe" {
			s.grade(c, Input{ID: id, Answer: c.Items[id].Answer}, s.Day)
		}
		if err := act(Command{Op: "next"}); err != nil {
			t.Fatal(err)
		}
	}
	if s.Current != "intro" || !s.Finished["module2"] || s.Finished["module1"] {
		t.Fatal(s.Current, s.Finished)
	}
}

func TestHistoryIsolationAndArchive(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	h, err := New(db, time.UTC)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 19, 16, 30, 0, 0, time.UTC)
	h.now = func() time.Time { return now }
	for _, sql := range []string{
		"INSERT INTO users(email,password_hash) VALUES('one@test','test'),('two@test','test')",
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"Asia/Shanghai"}','sample')`,
		`INSERT INTO study_plan_task_completions(user_id,study_date,slot_id,task_id) VALUES(1,'2026-12-18','night','manual')`,
		`INSERT INTO writing_records(user_id,type,question,user_answer,practiced_at) VALUES(1,'sentence','練習','雨です。','2026-12-14T18:00:00Z')`,
	} {
		if _, err := db.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	load := func(uid int64) (State, Catalog) {
		tx, err := db.Begin()
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		s, c, err := h.load(t.Context(), tx, uid, false)
		if err != nil {
			t.Fatal(err)
		}
		return s, c
	}
	s, c := load(1)
	if s.Day != "2026-12-20" || len(s.Days) != 1 || s.LastPractice != "2026-12-15" || !s.plan(c).Return || s.Prefs.Minutes != 3 || len(s.plan(c).List) > 0 {
		t.Fatalf("return %+v", s)
	}
	for i, m := range []Command{
		{Op: "bookmark", Mark: Bookmark{Sentence: 8, Read: true}},
		{Op: "draft", Inputs: []Input{{ID: "v32", Answer: "かい"}}},
		{Op: "note", ID: "r08", Text: "个人提示"},
		{Op: "submit", Inputs: []Input{{ID: "v32", Answer: "かいさつくち"}}},
		{Op: "submit", Inputs: []Input{{ID: "gateRead0", Answer: "かいさつぐち"}}},
	} {
		m.Key = fmt.Sprintf("request-%d", i)
		m.Version = i
		if _, err := h.update(t.Context(), 1, m); err != nil {
			t.Fatal(err)
		}
	}
	s, c = load(1)
	if s.Due["v32"].Day != "2026-12-21" || s.Due["v32"].Weak != "" || !s.First["gateRead0"].Early || s.First["gateRead0"].Formal || len(s.Days) != 2 {
		t.Fatal(s.Due, s.Days)
	}
	other, _ := load(2)
	if len(other.Notes) != 0 || other.Version != 0 || len(other.First) > 0 || other.Books[0].Read || len(other.Days) > 0 {
		t.Fatal("cross-account leakage")
	}
	if _, err := h.update(t.Context(), 2, Command{Key: "request-1", Op: "next", Version: s.Version}); err == nil {
		t.Fatal("other account changed run")
	}
	if _, err := db.Exec(`INSERT INTO study_catalog(revision,digest,payload) SELECT 'archive','archive',jsonb_set(payload,'{books,0,title}','"旧快钟"') FROM study_catalog WHERE revision=$1`, revision); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE study_profiles SET revision='archive' WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	favs := postgres.NewFavoriteStore(db)
	target := favorite.Target{Kind: "reading_sentence", Key: "study-r08"}
	item, err := favs.Set(t.Context(), 1, target, true)
	if err != nil || item.Path != "/study?source=r08" || item.Title != "旧快钟" {
		t.Fatal(item, err)
	}
	if _, err := favs.Set(t.Context(), 1, target, false); err != nil {
		t.Fatal(err)
	}
	if list, err := favs.List(t.Context(), 1); err != nil || len(list) > 0 {
		t.Fatal(list, err)
	}
	old, cat := load(1)
	if cat.Books[0].Title != "旧快钟" || old.Books[0].Sentence != 8 || old.Notes["r08"] != "个人提示" {
		t.Fatal("lost archived position")
	}
}

func TestReturnAndNewLesson(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	s := initial()
	s.LastPractice = "2026-12-01"
	s.roll("2026-12-19")
	s.grade(c, Input{ID: "action", Answer: "で"}, s.Day)
	s.Prefs.Minutes = 15
	if len(s.plan(c).List) > 0 {
		t.Fatal("new lesson on return day")
	}
	s.roll("2026-12-20")
	a := s.grade(c, Input{ID: "intro", Answer: c.Items["intro"].Answer}, s.Day)
	if a.Due != "2026-12-21" || !a.Learned || a.Formal || s.next(c, "delay") != "" {
		t.Fatal(a)
	}
	s.roll(a.Due)
	if s.next(c, "delay") != "delay2" {
		t.Fatal("no next lesson")
	}
	b := s.grade(c, Input{ID: "delay2", Answer: c.Items["delay2"].Answer}, s.Day)
	if b.Due != "2026-12-24" || !b.Formal {
		t.Fatal(b)
	}
}
func TestPartialExposure(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	s := initial()
	s.Page = "day1"
	s.play(c, Play{Track: "b", Rate: 1, End: 1000})
	if !s.exposed(c.Items["confirm"]) {
		t.Fatal("same recording across modules")
	}
	s.play(c, Play{Track: "msg", Rate: 1, End: 1, Complete: true})
	if s.Heard["west"] {
		t.Fatal("one millisecond is not a complete message")
	}
	s.play(c, Play{Track: "all0", Start: 10000, End: 11000, Rate: .8})
	if len(s.Aids["place0"]) != 0 || len(s.Aids["time0"]) == 0 {
		t.Fatal("slow range ignored")
	}
}

func TestScopeAndExhaustion(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ one, two, next string }{
		{"place1", "time1", "voice1"}, {"gist0", "proof0", "story0"}, {"gist1", "proof1", "story1"},
	} {
		s := initial()
		s.roll("2026-12-19")
		for _, id := range []string{tc.one, tc.two} {
			q := c.Items[id]
			s.play(c, Play{Track: q.Track, End: 20000, Rate: 1, Complete: true})
			s.grade(c, Input{ID: id, Answer: "错答"}, s.Day)
		}
		q := c.Items[tc.next]
		s.play(c, Play{Track: q.Track, End: 20000, Rate: 1, Complete: true})
		a := s.grade(c, Input{ID: q.ID, Answer: q.Answer}, s.Day)
		if !a.Early || a.Formal || s.Due[tc.one].Weak != "" || s.Due[tc.two].Weak != tc.two {
			t.Fatal(tc, a, s.Due)
		}
		s.roll("2026-12-20")
		if s.plan(c).Held[tc.one] != "待新题" || s.Due[tc.one].Day != s.Day || s.Due[tc.one].Weak != "" {
			t.Fatal(s.plan(c))
		}
	}
}
func TestWordGridAndHelp(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	s := initial()
	s.roll("2026-12-19")
	for _, id := range []string{"v12", "v32"} {
		ans := c.Items[id].Answer
		if id == "v32" {
			ans = "かいさつくち"
		}
		s.grade(c, Input{ID: id, Answer: ans}, s.Day)
	}
	if len(s.Due) != 2 || s.Due["v12"].Stage != 1 || s.Due["v32"].Weak != "v32" {
		t.Fatal(s.Due)
	}
	for _, id := range []string{"v70", "v00"} {
		s := initial()
		s.roll("2026-12-19")
		s.show(c.Items[id])
		if id == "v70" {
			if err := s.apply(t.Context(), nil, 1, c, Command{Op: "help", ID: id, Text: "翻面"}); err != nil {
				t.Fatal(err)
			}
		}
		a := s.grade(c, Input{ID: "v50", Answer: "東口"}, s.Day)
		if a.Result != "辅助" || a.Due != "2026-12-20" {
			t.Fatal(a)
		}
	}
}

func TestPracticeDayAndManualCheckIn(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	for _, stmt := range []string{
		"INSERT INTO users(email,password_hash) VALUES('days@example.test','x')",
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"UTC"}','dates')`,
		"INSERT INTO study_plan_task_completions(user_id,study_date,slot_id,task_id) VALUES(1,'2026-12-21','night','manual')",
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	day := 19
	h, err := NewWithClock(db, time.UTC, func() time.Time { return time.Date(2026, 12, day, 12, 0, 0, 0, time.UTC) })
	if err != nil {
		t.Fatal(err)
	}
	for i, id := range []string{"v32", "gateRead0", "gateRead1"} {
		if i > 0 {
			day = 20
		}
		cmd := Command{Key: "attempt-" + id, Version: i, Op: "submit", Inputs: []Input{{ID: id, Answer: "かいさつぐち"}}}
		if _, err := h.update(t.Context(), 1, cmd); err != nil {
			t.Fatal(err)
		}
	}
	day = 21
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	s, _, err := h.load(t.Context(), tx, 1, false)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(s.Days, ",") != "2026-12-20,2026-12-19" || s.Due["v32"].Day != "2026-12-22" || s.First["gateRead0"].Formal || !s.First["gateRead1"].Early {
		t.Fatalf("days %v due %+v", s.Days, s.Due)
	}
}
func TestShortBudgetAndRest(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		day         string
		quiet, rest bool
		want        string
	}{
		{"2026-12-19", true, false, "v32"}, {"2026-12-19", false, true, ""}, {"2026-12-19", false, false, "v32,day0,exist,reply,intro"},
	} {
		s := initial()
		s.LastPractice = "2026-12-18"
		s.roll(tc.day)
		s.Prefs.Quiet = tc.quiet
		s.Prefs.Rest = tc.rest
		s.Prefs.Minutes = 15
		s.Due["v32"] = Schedule{Day: "2026-12-17", ID: "v32"}
		s.Due["commute"] = Schedule{Day: "2026-12-18", ID: "day0"}
		if !tc.quiet {
			s.Due["exist"] = Schedule{Day: tc.day, ID: "exist"}
			s.Due["reply"] = Schedule{Day: tc.day, ID: "reply"}
		}
		p := s.plan(c)
		if strings.Join(p.List, ",") != tc.want {
			t.Fatal(p)
		}
		if tc.quiet {
			if p.Held["commute"] == "" {
				t.Fatal(p)
			}
			s.grade(c, Input{ID: "v32", Answer: "かいさつぐち"}, s.Day)
			if len(s.plan(c).List) != 0 {
				t.Fatal("unwanted replacement")
			}
		}
		s.roll("2026-12-20")
		if s.Prefs.Minutes != 8 || s.Prefs.Quiet || s.Prefs.Rest {
			t.Fatal(s.Prefs)
		}
	}
}

func TestWordModes(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ id, answer, help, want string }{
		{"v00", "学过", "", "新授"},
		{"v10", "西侧的出口", "", "错误"},
		{"v21", "西口", "", "独立"},
		{"v22", "改札口", "看稿", "辅助"},
		{"v40", "ひがしくち", "", "错误"},
		{"v40", "higashiguchi", "", "独立"},
		{"v52", "改札口", "提示", "辅助"},
		{"v60", "西口", "", "错误"},
		{"v70", "需练", "翻面", "自评需练"},
		{"v70", "会用", "翻面", "自评会用"},
	} {
		s := initial()
		s.roll("2026-12-19")
		q := c.Items[tc.id]
		s.show(q)
		if tc.help != "" {
			if err := s.apply(t.Context(), nil, 1, c, Command{Op: "help", ID: tc.id, Text: tc.help}); err != nil {
				t.Fatal(err)
			}
		} else if q.Track != "" {
			s.play(c, Play{Track: q.Track, Rate: 1, Complete: true, End: 20000})
		}
		a := s.grade(c, Input{ID: tc.id, Answer: tc.answer}, s.Day)
		if a.Result != tc.want || len(s.Due) != 1 || a.Formal == q.Card {
			t.Fatal(tc, a, s.Due)
		}
		if tc.id == "v60" {
			if s.next(c, "v60") != "v60b" {
				t.Fatal("no alternative")
			}
			s.roll(a.Due)
			b := s.grade(c, Input{ID: "v60b", Answer: "東口"}, s.Day)
			if !b.Formal || b.Result != "独立" || s.Due[q.Target].Weak != "" || s.First[tc.id].Correct {
				t.Fatal(b)
			}
		}
		if tc.id == "v40" && !a.Correct && !strings.Contains(a.Correction, "く → ぐ") {
			t.Fatal(a)
		}
	}
}

func TestMaterialAnswers(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id, answer string
		sentence   int
	}{
		{"gist0", "店主想给客人留点时间再看看海。", 10}, {"proof0", "昔は、海を眺めているうちに、電車に乗り遅れるお客さんが多かったそうだ。", 5},
		{"gist1", "图案", 4}, {"proof1", "でも、由衣の傘には、白い花の絵があります。", 4},
		{"place0", "海景咖啡馆", 2}, {"time0", "三点半", 4},
		{"place1", "书店", 2}, {"time1", "明天早上", 4},
		{"voice0", "下午两点到图书馆门口", 1}, {"voice1", "面包店", 1},
		{"story0", "让走上坡的人歇一歇", 1}, {"story1", "白鸟", 1},
	} {
		s := initial()
		s.roll("2026-12-19")
		q := c.Items[tc.id]
		if q.Track != "" {
			s.play(c, Play{Track: q.Track, Rate: 1, Complete: true, End: 20000})
		}
		a := s.grade(c, Input{ID: q.ID, Answer: tc.answer}, s.Day)
		if a.Result != "独立" || q.Pos+1 != tc.sentence {
			t.Errorf("%s %d %+v", q.ID, q.Pos, a)
		}
	}
	for _, tc := range []struct {
		place, clock string
		weak         []int
	}{
		{"车站门口", "三点半", []int{2}}, {"海景咖啡馆", "三点三十七分", []int{4}}, {"车站门口", "三点三十七分", []int{2, 4}},
	} {
		s := initial()
		s.roll("2026-12-19")
		s.play(c, Play{Track: "all0", Rate: 1, Complete: true, End: 20000})
		var found []int
		for i, id := range []string{"place0", "time0"} {
			a := s.grade(c, Input{ID: id, Answer: []string{tc.place, tc.clock}[i]}, s.Day)
			if s.Due[id].Weak != "" {
				found = append(found, c.Items[a.ID].Pos+1)
			}
		}
		if fmt.Sprint(found) != fmt.Sprint(tc.weak) {
			t.Fatal(tc, found)
		}
	}
}

func TestExposureOrder(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		a, b    string
		blocked bool
	}{
		{"hear", "voice0", false}, {"voice0", "hear", false}, {"hear", "text", true}, {"text", "hear", true}, {"day1", "confirm", true}, {"confirm", "day1", true},
	} {
		s := initial()
		s.roll("2026-12-19")
		for _, id := range []string{tc.a, tc.b} {
			q := c.Items[id]
			s.Page = id
			s.show(q)
			if q.Track != "" {
				s.play(c, Play{Track: q.Track, Rate: 1, End: 30000, Complete: true})
			}
			a := s.grade(c, Input{ID: id, Answer: q.Answer}, s.Day)
			if a.New == (id == tc.b && tc.blocked) || !a.New && a.Formal {
				t.Fatal(tc, a)
			}
		}
	}
	for _, track := range []string{"msg", "all0"} {
		s := initial()
		s.roll("2026-12-19")
		ids := []string{"west", "hour"}
		if track == "all0" {
			ids = []string{"place0", "time0"}
		}
		s.play(c, Play{Track: track, Rate: 1, End: 30000, Complete: true})
		for i, id := range ids {
			if i == 1 {
				s.play(c, Play{Track: track, Rate: .8, Start: 5500, End: 20000})
			}
			a := s.grade(c, Input{ID: id, Answer: c.Items[id].Answer}, s.Day)
			if a.Result != []string{"独立", "辅助"}[i] {
				t.Fatal(track, a)
			}
		}
		for range 3 {
			a := s.grade(c, Input{ID: ids[1], Answer: c.Items[ids[1]].Answer}, s.Day)
			if a.Formal || a.Due != "2026-12-20" || s.First[ids[1]].Result != "辅助" || s.Due[ids[0]].Day != "2026-12-22" {
				t.Fatal(track, a)
			}
		}
	}
}

func TestHintScope(t *testing.T) {
	c, err := loadCatalog()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []Command{
		{Op: "compare", Inputs: []Input{{ID: "shadow01", Answer: "已口头回答"}}},
		{Op: "help", ID: "dict01", Text: "关键词"},
		{Op: "help", ID: "dict01", Text: "词块拼句"},
	} {
		s := initial()
		s.roll("2026-12-19")
		if err := s.apply(t.Context(), nil, 1, c, tc); err != nil {
			t.Fatal(err)
		}
		if len(s.Aids["place0"]) == 0 || len(s.Aids["time0"]) != 0 || len(s.Aids["dict01"]) == 0 {
			t.Fatal(tc, s.Aids)
		}
	}
	s := initial()
	s.Page = "dict01"
	s.play(c, Play{Track: "l01", Rate: .8, End: 1000})
	v := s.view(c)
	if v.Items["dict01"].Script != "" || len(v.Materials[0].L[1]) != 0 || len(v.Items["dict01"].Tiles) > 0 {
		t.Fatal("slow playback exposed an unrequested transcript")
	}
}
