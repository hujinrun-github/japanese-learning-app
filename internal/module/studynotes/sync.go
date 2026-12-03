package studynotes

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"golang.org/x/text/unicode/norm"
)

type Store struct{ db *sql.DB }

func NewStore(db *sql.DB) *Store { return &Store{db: db} }

type Issue struct {
	Path       string  `json:"path"`
	Reason     string  `json:"reason"`
	Candidates []int64 `json:"candidate_ids,omitempty"`
}

type Report struct {
	Scanned   int     `json:"scanned"`
	Added     int     `json:"added"`
	Updated   int     `json:"updated"`
	Unchanged int     `json:"unchanged"`
	Archived  int     `json:"archived"`
	Review    []Issue `json:"review"`
}

type entry struct {
	id                         int64
	title, reading, pos, level string
}

type binding struct {
	key, path, kind string
	id              int64
	active          bool
}

type catalog struct {
	words   map[string][]entry
	grammar map[string][]entry
}

func loadCatalog(ctx context.Context, tx *sql.Tx) (catalog, error) {
	result := catalog{words: map[string][]entry{}, grammar: map[string][]entry{}}
	rows, err := tx.QueryContext(ctx, `SELECT id,kanji_form,reading,part_of_speech FROM words ORDER BY id`)
	if err != nil {
		return result, fmt.Errorf("load Japanese study words: %w", err)
	}
	for rows.Next() {
		var word entry
		if err := rows.Scan(&word.id, &word.title, &word.reading, &word.pos); err != nil {
			rows.Close()
			return result, fmt.Errorf("scan Japanese study word: %w", err)
		}
		key := norm.NFKC.String(strings.TrimSpace(word.title))
		result.words[key] = append(result.words[key], word)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return result, fmt.Errorf("read Japanese study words: %w", err)
	}
	rows, err = tx.QueryContext(ctx, `SELECT id,name,jlpt_level FROM grammar_points ORDER BY id`)
	if err != nil {
		return result, fmt.Errorf("load Japanese study grammar: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var point entry
		if err := rows.Scan(&point.id, &point.title, &point.level); err != nil {
			return result, fmt.Errorf("scan Japanese study grammar: %w", err)
		}
		name := strings.TrimSpace(point.title)
		result.grammar[Fold(name)] = append(result.grammar[Fold(name)], point)
		for _, part := range strings.FieldsFunc(name, func(r rune) bool { return r == '/' || r == '／' }) {
			if key := Fold(part); key != Fold(name) {
				result.grammar[key] = append(result.grammar[key], point)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return result, fmt.Errorf("read Japanese study grammar: %w", err)
	}
	return result, nil
}

func posKind(pos string) string {
	pos = strings.NewReplacer("詞", "词", "動", "动", "形容动词", "な形容词").Replace(pos)
	switch {
	case strings.Contains(pos, "形容词") || strings.Contains(pos, "形容动词") || strings.Contains(pos, "イ形") || strings.Contains(pos, "ナ形"):
		return "形容词"
	case strings.Contains(pos, "动词") || strings.Contains(pos, "自動") || strings.Contains(pos, "自他动") ||
		strings.Contains(pos, "他动") || strings.Contains(pos, "自动"):
		return "动词"
	case strings.Contains(pos, "副词"):
		return "副词"
	case strings.Contains(pos, "名词"):
		return "名词"
	default:
		return ""
	}
}

func (c catalog) match(doc Document) []int64 {
	if doc.Kind == "word" {
		return c.matchWord(doc)
	}
	names := append([]string{doc.Title}, doc.Aliases...)
	// Prefer an already combined entry when it lists the complete same set of forms.
	if len(names) > 1 {
		family := grammarFamily(names)
		var complete []entry
		for _, candidate := range c.grammar[Fold(doc.Title)] {
			if grammarFamily(splitGrammarForms(candidate.title)) == family {
				complete = append(complete, candidate)
			}
		}
		if len(complete) > 0 {
			return grammarIDs(complete, doc.Level)
		}
	}
	var matches []entry
	for _, name := range names {
		matches = append(matches, c.grammar[Fold(name)]...)
	}
	if len(matches) == 0 {
		for _, name := range names {
			if core := grammarHeading(name); core != name {
				matches = append(matches, c.grammar[Fold(core)]...)
			}
		}
	}
	return grammarIDs(matches, doc.Level)
}

func splitGrammarForms(name string) []string {
	return strings.FieldsFunc(name, func(r rune) bool { return r == '/' || r == '／' })
}

func grammarFamily(names []string) string {
	keys := make([]string, 0, len(names))
	for _, name := range names {
		keys = append(keys, Fold(name))
	}
	slices.Sort(keys)
	return strings.Join(slices.Compact(keys), "|")
}

func grammarIDs(candidates []entry, level string) []int64 {
	var all, sameLevel []int64
	for _, candidate := range candidates {
		if !slices.Contains(all, candidate.id) {
			all = append(all, candidate.id)
			if level != "" && candidate.level == level {
				sameLevel = append(sameLevel, candidate.id)
			}
		}
	}
	if len(sameLevel) == 1 {
		return sameLevel
	}
	return all
}

func (c catalog) matchWord(doc Document) []int64 {
	var ids []int64
	for _, word := range c.words[norm.NFKC.String(doc.Title)] {
		if doc.Reading != "" && Fold(word.reading) != doc.Reading {
			continue
		}
		pos := posKind(word.pos)
		// An exact spelling and reading may carry both nominal and na-adjectival senses.
		naAdjective := doc.Reading != "" && doc.POS == "形容词" && pos == "名词" && strings.Contains(doc.Path, "/な形容词/")
		if pos != "" && pos != doc.POS && !naAdjective {
			continue
		}
		if doc.Reading == "" && pos != doc.POS {
			continue
		}
		ids = append(ids, word.id)
	}
	if len(ids) > 0 || doc.POS != "动词" || !strings.HasSuffix(doc.Title, "する") || !strings.HasSuffix(doc.Reading, "する") {
		return ids
	}
	for _, word := range c.words[strings.TrimSuffix(doc.Title, "する")] {
		if Fold(word.reading) == strings.TrimSuffix(doc.Reading, "する") &&
			(strings.Contains(word.pos, "サ変") || strings.Contains(word.pos, "サ变") ||
				(posKind(word.pos) == "名词" || posKind(word.pos) == "动词") && slices.Contains(doc.Traits, "不规则动词")) {
			ids = append(ids, word.id)
		}
	}
	return ids
}

func currentBindings(ctx context.Context, tx *sql.Tx) (map[string]binding, map[string]binding, error) {
	rows, err := tx.QueryContext(ctx, `SELECT source_key,source_path,
		CASE WHEN word_id IS NOT NULL THEN 'word' ELSE 'grammar' END,
		COALESCE(word_id,grammar_point_id), archived_at IS NULL FROM japanese_study_notes`)
	if err != nil {
		return nil, nil, fmt.Errorf("load study bindings: %w", err)
	}
	defer rows.Close()
	keys, paths := map[string]binding{}, map[string]binding{}
	for rows.Next() {
		var b binding
		if err := rows.Scan(&b.key, &b.path, &b.kind, &b.id, &b.active); err != nil {
			return nil, nil, fmt.Errorf("scan study binding: %w", err)
		}
		keys[b.key] = b
		if b.active {
			paths[b.path] = b
		}
	}
	if err := rows.Err(); err != nil {
		return nil, nil, fmt.Errorf("read study bindings: %w", err)
	}
	return keys, paths, nil
}

// Sync only writes supplemental content. Catalog entries, original examples and user records keep their IDs.
func (s *Store) SyncVault(ctx context.Context, root string, dryRun bool) (Report, error) {
	report := Report{Review: []Issue{}}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return report, fmt.Errorf("begin Japanese study sync: %w", err)
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('japanese-study-sync'))`); err != nil {
		return report, fmt.Errorf("lock Japanese study sync: %w", err)
	}
	docs, err := ReadVault(root)
	if err != nil {
		return report, err
	}
	pairs, err := ReadVerbPairs(root)
	if err != nil {
		return report, err
	}
	report.Scanned = len(docs)
	catalog, err := loadCatalog(ctx, tx)
	if err != nil {
		return report, err
	}
	keys, paths, err := currentBindings(ctx, tx)
	if err != nil {
		return report, err
	}
	seen := map[string]bool{}
	counts := map[string]int{}
	for _, doc := range docs {
		counts[doc.Key]++
	}
	for _, doc := range docs {
		seen[doc.Key] = true
		if previous, ok := paths[doc.Path]; ok {
			seen[previous.key] = true
		}
		if counts[doc.Key] > 1 {
			report.Review = append(report.Review, Issue{Path: doc.Path, Reason: "duplicate_source_identity"})
			continue
		}
		candidates := catalog.match(doc)
		if previous, ok := keys[doc.Key]; ok {
			// An established identity survives a path change and a future ambiguous catalog match.
			candidates = []int64{previous.id}
		} else if previous, ok := paths[doc.Path]; ok {
			if len(candidates) != 1 || candidates[0] != previous.id || previous.kind != doc.Kind {
				report.Review = append(report.Review, Issue{doc.Path, "changed_identity", candidates})
				continue
			}
			doc.Key = previous.key
		}
		if len(candidates) != 1 {
			reason := "no_existing_entry"
			if len(candidates) > 1 {
				reason = "ambiguous_catalog_match"
			}
			report.Review = append(report.Review, Issue{doc.Path, reason, candidates})
			continue
		}
		old := keys[doc.Key]
		changed, err := saveDocument(ctx, tx, doc, candidates[0])
		if err != nil {
			return report, err
		}
		switch {
		case !changed:
			report.Unchanged++
		case old.active && old.id == candidates[0]:
			report.Updated++
		default:
			report.Added++
		}
	}
	for key, old := range keys {
		if !old.active || seen[key] {
			continue
		}
		if _, err := tx.ExecContext(ctx, `UPDATE japanese_study_notes SET archived_at=now() WHERE source_key=$1`, key); err != nil {
			return report, fmt.Errorf("archive missing Japanese note: %w", err)
		}
		report.Archived++
	}
	if err := syncPairs(ctx, tx, catalog, pairs); err != nil {
		return report, err
	}
	if dryRun {
		return report, nil
	}
	payload, err := json.Marshal(report)
	if err != nil {
		return report, fmt.Errorf("encode Japanese sync report: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO japanese_study_sync_runs(report) VALUES($1::jsonb)`, string(payload)); err != nil {
		return report, fmt.Errorf("record Japanese sync report: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return report, fmt.Errorf("commit Japanese study sync: %w", err)
	}
	return report, nil
}

func saveDocument(ctx context.Context, tx *sql.Tx, doc Document, id int64) (bool, error) {
	payload, err := json.Marshal(doc)
	if err != nil {
		return false, fmt.Errorf("encode Japanese note %s: %w", doc.Path, err)
	}
	var wordID, grammarID *int64
	if doc.Kind == "word" {
		wordID = &id
	} else {
		grammarID = &id
	}
	var pieces = []string{doc.Title, doc.Reading}
	pieces = append(pieces, doc.Aliases...)
	pieces = append(pieces, doc.Traits...)
	for _, section := range doc.Sections {
		pieces = append(pieces, section.Title)
		pieces = append(pieces, section.Lines...)
		pieces = append(pieces, section.Headers...)
		for _, cells := range section.Rows {
			pieces = append(pieces, cells...)
		}
	}
	for _, example := range doc.Examples {
		pieces = append(pieces, example.Japanese, example.Chinese)
	}
	for i, piece := range pieces {
		pieces[i] = Fold(piece)
	}
	result, err := tx.ExecContext(ctx, `
		INSERT INTO japanese_study_notes(source_key,source_path,content_sha256,word_id,grammar_point_id,document,search_text)
		VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
		ON CONFLICT(source_key) DO UPDATE SET source_path=excluded.source_path,
		    content_sha256=excluded.content_sha256,document=excluded.document,search_text=excluded.search_text,
		    archived_at=NULL,updated_at=now()
		WHERE japanese_study_notes.content_sha256<>excluded.content_sha256
		   OR japanese_study_notes.source_path<>excluded.source_path OR japanese_study_notes.archived_at IS NOT NULL`,
		doc.Key, doc.Path, digest(string(payload)), wordID, grammarID, string(payload), strings.Join(pieces, "\n"))
	if err != nil {
		return false, fmt.Errorf("store Japanese note %s: %w", doc.Path, err)
	}
	n, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("count Japanese note changes: %w", err)
	}
	return n > 0, nil
}

func (s *Store) LastSync(ctx context.Context) (time.Time, Report, error) {
	var at time.Time
	var report Report
	var data []byte
	err := s.db.QueryRowContext(ctx, `SELECT synced_at,report FROM japanese_study_sync_runs ORDER BY id DESC LIMIT 1`).Scan(&at, &data)
	if err != nil {
		return at, report, fmt.Errorf("read Japanese sync status: %w", err)
	}
	if err := json.Unmarshal(data, &report); err != nil {
		return at, report, fmt.Errorf("decode Japanese sync status: %w", err)
	}
	return at, report, nil
}
