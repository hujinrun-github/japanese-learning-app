package study

import (
	"fmt"
	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/testdb"
	"testing"
	"time"
)

func TestLibraryPractice(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	for _, q := range []string{
		"INSERT INTO users(email,password_hash) VALUES ('one@example.test','x'),('two@example.test','x')",
		"INSERT INTO words(kanji_form,reading,meaning,jlpt_level) VALUES ('水','みず','水，水分','N5')",
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Date(2026, 12, 19, 22, 0, 0, 0, time.UTC)
	h, err := NewWithClock(db, time.UTC, func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	v := 0
	for i, tc := range []struct {
		id, mode, text string
		ok             bool
	}{
		{"particle:1:place", "answer", "に", false},
		{"particle:1:time", "answer", "で", true},
		{"particle:2:place", "answer", "で", true},
		{"detail:1:0", "answer", "七時", false},
		{"word:9:3", "draft", "水", false},
		{"word:1:3", "draft", "み", true},
		{"word:1:3", "answer", "みす", true},
		{"word:1:3", "answer", "みず", false},
		{"word:1:3", "retry", "", true},
		{"word:1:3", "answer", "みず", true},
		{"word:1:7", "aid", "翻卡", true},
		{"word:1:5", "answer", "水", true},
		{"word:1:4", "answer", "水", false},
	} {
		cmd := Command{Op: "practice", ID: tc.id, Mode: tc.mode, Text: tc.text, Key: fmt.Sprintf("review-%d", i), Version: v}
		n, err := h.update(t.Context(), 1, cmd)
		if (err == nil) != tc.ok {
			t.Fatalf("%+v: %v", tc, err)
		}
		if tc.ok {
			v = n
			if k, e := h.update(t.Context(), 1, cmd); e != nil || k != n {
				t.Fatal("replay", e, k)
			}
		}
	}
	now = now.Add(24 * time.Hour)
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	s, _, err := h.load(t.Context(), tx, 1, false)
	if err != nil {
		t.Fatal(err)
	}
	if s.Practice["particle:1:time"].First.Correct || !s.Practice["particle:2:place"].First.Correct {
		t.Fatal("mixed grammar targets")
	}
	w := s.Practice["word:1:3"]
	if w.First.Answer != "みす" || !w.Last.Correct || w.Due != s.Day || s.Practice["word:1:5"].First.Result != "辅助" {
		t.Fatalf("%+v", s.Practice)
	}
	other, _, err := h.load(t.Context(), tx, 2, false)
	if err != nil || len(other.Practice) != 0 {
		t.Fatal("account isolation", err)
	}
}

func TestMaterialTrackPreflight(t *testing.T) {
	for _, tc := range []struct {
		item    string
		valid   string
		invalid []string
	}{
		{"place1", "all1", []string{"", "all0", "missing-blind"}},
		{"dict01", "l01", []string{"", "l00", "l11", "missing-line"}},
		{"voice1", "testL1", []string{"testL0", "testL9", "missing-variant"}},
	} {
		t.Run(tc.item, func(t *testing.T) {
			catalog, err := loadCatalog()
			if err != nil {
				t.Fatal(err)
			}
			q := catalog.Items[tc.item]
			for _, ref := range append(tc.invalid, tc.valid) {
				q.Track = ref
				catalog.Items[q.ID] = q
				if err := validate(catalog); (err == nil) != (ref == tc.valid) {
					t.Errorf("track %q validation error = %v", ref, err)
				}
			}
		})
	}
}
