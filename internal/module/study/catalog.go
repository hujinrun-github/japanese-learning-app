// Package study serves the versioned lessons shared by the studio and the daily plan.
package study

import (
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

//go:embed catalog.json
var source []byte

const revision = "coast-2"

type Catalog struct {
	Items     map[string]Question
	Books     []Book
	Words     []map[string]any
	Durations map[string]int
	Spans     map[string][]int
	Variants  map[string][]string
}
type Book struct {
	Title, Ch, Art, Level, Aim, Genre, Type, Desc, TitleL, Situation string
	Mins                                                             int
	Groups                                                           []int
	R, L                                                             [][]string
}
type Question struct {
	ID, Title, Target, Body, Q, Answer, Hint, Why, Fact, Family, Expose, Word, Track, Script, Scope, Source string
	N, F, NBook, Pos, Cost                                                                                  int
	Exposed, Self, Dict, Shadow, Quiz, Sound, Blind, Reading, Speak, Teach, Card, Observe                   bool
	Opts, Accept, Checks, Tiles, Parts                                                                      []string
}

func loadCatalog() (Catalog, error) {
	var c Catalog
	if err := json.Unmarshal(source, &c); err != nil {
		return c, fmt.Errorf("decode catalog: %w", err)
	}
	return c, validate(c)
}
func validate(c Catalog) error {
	if len(c.Books) != 2 || len(c.Words) != 3 || len(c.Spans) != 26 {
		return fmt.Errorf("incomplete lesson pack")
	}
	last := 0
	for n, b := range c.Books {
		if len(b.L) != 4 || len(b.R) != []int{10, 6}[n] {
			return fmt.Errorf("incomplete book %d", n)
		}
		for _, line := range b.L {
			if len(line) < 4 || line[0] == "" {
				return fmt.Errorf("missing annotated listening line in %d", n)
			}
		}
		for _, line := range b.R {
			if len(line) < 4 || line[0] == "" {
				return fmt.Errorf("missing annotated reading line in %d", n)
			}
		}
		for k, count := range []int{len(b.R), 4, 1} {
			for i := 0; i < count; i++ {
				key := fmt.Sprintf("%d%d", n*3+k, i)
				span := c.Spans[key]
				if len(span) != 2 || span[0] < last || span[1] < 1 || span[0]+span[1] > c.Durations["media"]+20 {
					return fmt.Errorf("invalid span %s", key)
				}
				last = span[0] + span[1]
			}
		}
	}
	for id, q := range c.Items {
		playable := q.Track == "" || c.Durations[q.Track] > 0
		switch {
		case q.Blind:
			playable = q.Track == fmt.Sprintf("all%d", q.NBook)
		case q.Dict || q.Shadow:
			playable = q.Track == fmt.Sprintf("l%d%d", q.NBook, q.Pos)
		case strings.HasPrefix(q.Track, "testL"):
			playable = q.Track == fmt.Sprintf("testL%d", q.NBook)
		}
		if !playable {
			return fmt.Errorf("missing recording %s", id)
		}
		if q.Target == "" || q.ID != id || q.Cost <= 0 || q.NBook < 0 || q.NBook >= len(c.Books) || q.Pos < 0 || (q.Blind || q.Dict || q.Shadow) && q.Pos >= len(c.Books[q.NBook].L) || q.Reading && q.Pos >= len(c.Books[q.NBook].R) || (!q.Observe && q.Answer == "") {
			return fmt.Errorf("invalid item %s", id)
		}
		if len(q.Opts) > 0 {
			seen := map[string]bool{}
			for _, a := range q.Opts {
				if a == "" || seen[a] {
					return fmt.Errorf("duplicate choice %s", id)
				}
				seen[a] = true
			}
			if !seen[q.Answer] {
				return fmt.Errorf("missing answer %s", id)
			}
		}
		if len(q.Accept) > 0 && !slices.Contains(q.Accept, q.Answer) {
			return fmt.Errorf("invalid accepted forms %s", id)
		}
	}
	for target, ids := range c.Variants {
		for _, id := range ids {
			if c.Items[id].Target != target {
				return fmt.Errorf("broken link %s: %s", target, id)
			}
		}
	}
	return nil
}

type Handler struct {
	db      *sql.DB
	loc     *time.Location
	now     func() time.Time
	catalog Catalog
}

func New(db *sql.DB, loc *time.Location) (*Handler, error) {
	return NewWithClock(db, loc, time.Now)
}
func NewWithClock(db *sql.DB, loc *time.Location, now func() time.Time) (*Handler, error) {
	c, err := loadCatalog()
	if err != nil {
		return nil, fmt.Errorf("preview lessons: %w", err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(source))
	var stored string
	err = db.QueryRow(`INSERT INTO study_catalog(revision,digest,payload) VALUES($1,$2,$3)
 ON CONFLICT(revision) DO UPDATE SET revision=excluded.revision RETURNING digest`, revision, digest, string(source)).Scan(&stored)
	if err != nil {
		return nil, fmt.Errorf("publish lessons: %w", err)
	}
	if stored != digest {
		return nil, fmt.Errorf("catalog changed without new revision")
	}
	if loc == nil {
		loc = time.UTC
	}
	return &Handler{db, loc, now, c}, nil
}
